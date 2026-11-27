#!/usr/bin/env node
// Inspectr end-to-end harness.
//
//   npm run test:e2e                       # build + run everything
//   E2E_ONLY=css-inspector,popup npm run test:e2e
//   E2E_OUT=/some/dir npm run test:e2e     # where screenshots + results.json go
//   E2E_BUILD_DIR=/some/dir npm run test:e2e
//       build the bundle into <dir>/dist, copy the runtime files next to it
//       and load the extension from <dir>, so parallel runs never overwrite
//       each other's dist/ (or the repo's)
//
// The extension under test is always such a private copy, built with the E2E
// flag (an open HUD shadow root that Playwright can drive; see
// scripts/build.mjs). Without E2E_BUILD_DIR it goes to a fresh temp folder.
// The repo's dist/ is rebuilt as the shipping (closed shadow root) bundle.
//
// Tests: tests/e2e/tests.mjs plus every tests/e2e/tests-*.mjs (each exports
// TESTS, an array of { name, run(t, env), timeout?, ignoreError?, ignoreLog? }).
//
// Loads the unpacked extension into headless Chromium (new headless supports
// extensions), serves tests/fixtures on a free local port, and drives every
// tool like a user. Exits non-zero when any test fails.
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { startServer } from "./server.mjs";
import { TestRecord, attachErrorCapture, waitForHud, ensureDir, sleep } from "./lib.mjs";
import { build, buildExtensionDir } from "../../scripts/build.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const BUILD_DIR = process.env.E2E_BUILD_DIR ? path.resolve(process.env.E2E_BUILD_DIR) : null;
const BUILD_DIR_ENV = process.env.E2E_BUILD_DIR ? path.resolve(process.env.E2E_BUILD_DIR) : null;
const OUT = path.resolve(process.env.E2E_OUT || (BUILD_DIR_ENV ? path.join(BUILD_DIR_ENV, "e2e-out") : path.join(os.tmpdir(), "inspectr-e2e")));
const ONLY = (process.env.E2E_ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
const HEADED = process.env.E2E_HEADED === "1"; // never used by CI; opt-in only

// tests.mjs first, then tests-*.mjs in name order. Test names must be unique.
async function loadTests() {
  const files = ["tests.mjs", ...fs.readdirSync(HERE).filter((f) => /^tests-[\w-]+\.mjs$/.test(f)).sort()];
  const all = [];
  const seen = new Map();
  for (const f of files) {
    const mod = await import(pathToFileURL(path.join(HERE, f)).href);
    if (!Array.isArray(mod.TESTS)) throw new Error(`${f} must export TESTS (an array)`);
    for (const tc of mod.TESTS) {
      if (seen.has(tc.name)) throw new Error(`duplicate test name "${tc.name}" in ${f} and ${seen.get(tc.name)}`);
      seen.set(tc.name, f);
      all.push({ ...tc, file: f });
    }
  }
  return all;
}

async function main() {
  ensureDir(OUT);
  // Build once per run: into the repo's dist/, or into a private copy of the
  // extension under E2E_BUILD_DIR.
  if (!BUILD_DIR) await build(); // keep the repo's shipping dist/ current
  const EXT = await buildExtensionDir(BUILD_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "inspectr-e2e-ext-")), { e2e: true });
  console.log(`extension: ${EXT}`);
  const TESTS = await loadTests();
  for (const f of fs.readdirSync(OUT)) if (f.endsWith(".png")) fs.rmSync(path.join(OUT, f));

  const srv = await startServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "inspectr-e2e-profile-"));
  const downloadsDir = path.join(OUT, "downloads");
  ensureDir(downloadsDir);

  const ctx = await chromium.launchPersistentContext(userDataDir, {
    headless: !HEADED,
    channel: "chromium",
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
    downloadsPath: downloadsDir,
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      "--no-first-run",
      "--no-default-browser-check",
    ],
  });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: srv.origin });

  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 15000 });
  const extId = new URL(sw.url()).host;

  // Close the initial blank tab so tab queries are unambiguous.
  for (const p of ctx.pages()) await p.close().catch(() => {});

  const env = {
    ctx, sw, extId, origin: srv.origin, outDir: OUT, repo: REPO, extDir: EXT, fixtures: path.join(REPO, "tests/fixtures"),
    url: (p) => `${srv.origin}/${p.replace(/^\//, "")}`,
    async resetStorage() { await sw.evaluate(() => new Promise((r) => chrome.storage.local.clear(r))); },
    async storage(keys = null) { return sw.evaluate((k) => new Promise((r) => chrome.storage.local.get(k, r)), keys); },
    async downloads() {
      return sw.evaluate(() => new Promise((r) => chrome.downloads.search({}, (items) => r(items.map((i) => ({ id: i.id, url: i.url.slice(0, 120), filename: i.filename, state: i.state, error: i.error, mime: i.mime }))))));
    },
    async eraseDownloads() { await sw.evaluate(() => new Promise((r) => chrome.downloads.erase({}, r))); },
    // Tab id of a Playwright page (the active tab wins when URLs repeat).
    async tabIdOf(page) {
      const id = await sw.evaluate((u) => new Promise((r) => chrome.tabs.query({}, (tabs) => {
        const same = tabs.filter((x) => x.url === u);
        const pick = same.find((x) => x.active) || same[same.length - 1];
        r(pick ? pick.id : null);
      })), page.url());
      if (id == null) throw new Error(`no tab found for ${page.url()}`);
      return id;
    },
    // Message the page's content script the way the popup does.
    async sendToPage(page, message) {
      const tabId = await env.tabIdOf(page);
      return sw.evaluate(([id, msg]) => new Promise((r) => chrome.tabs.sendMessage(id, msg, (res) => r(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : res))), [tabId, message]);
    },
    // Run a browser-level keyboard command (manifest "commands") through the
    // service worker's real handler, as Chrome would on the shortcut.
    async command(page, name) {
      const tabId = await env.tabIdOf(page);
      await sw.evaluate(([id, n]) => new Promise((r) => chrome.tabs.get(id, (tab) => r(handleCommand(n, tab)))), [tabId, name]);
      await sleep(350);
    },
    // The sidebar opens on demand: open it through the popup's message path.
    async openSidebar(page, timeout = 6000) {
      // The content script runs at document_idle; give it a moment to load.
      let res;
      for (let i = 0; i < 20; i++) {
        res = await env.sendToPage(page, { action: "show-sidebar" });
        if (!res || !res.error) break;
        await sleep(150);
      }
      if (!res || res.status !== "success") throw new Error(`show-sidebar failed on ${page.url()}: ${JSON.stringify(res)}`);
      const ok = await waitForHud(page, timeout);
      if (!ok) throw new Error(`HUD did not appear on ${page.url()}`);
    },
    async openPage(t, url, { hud = true, timeout = 6000 } = {}) {
      const page = await ctx.newPage();
      t.pages.push(page);
      await attachErrorCapture(ctx, page, t.errors, srv.origin);
      await page.goto(url, { waitUntil: "load" });
      if (hud) await env.openSidebar(page, timeout);
      return page;
    },
  };

  const results = [];
  const selected = TESTS.filter((tc) => !ONLY.length || ONLY.includes(tc.name));
  const unknown = ONLY.filter((n) => !TESTS.some((tc) => tc.name === n));
  if (unknown.length) console.warn(`E2E_ONLY names with no test: ${unknown.join(", ")}`);
  for (const tc of selected) {
    const t = new TestRecord(tc.name, OUT);
    await env.resetStorage();
    await env.eraseDownloads().catch(() => {});
    const started = Date.now();
    try {
      await Promise.race([
        tc.run(t, env),
        sleep(tc.timeout || 90000).then(() => { throw new Error(`test timed out after ${(tc.timeout || 90000) / 1000}s`); }),
      ]);
    } catch (e) {
      t.failures.push(`aborted: ${e.message.split("\n").slice(0, 2).join(" ")}`);
      const p = t.pages.find((pg) => !pg.isClosed());
      if (p) await t.shot(p, "on-abort");
    }
    // Runtime errors: uncaught exceptions / console.error from the extension or
    // the page are failures; browser log errors (CSP, network) are warnings
    // unless the test opted to judge them itself.
    for (const err of t.errors) {
      const line = `[${err.kind}/${err.world}] ${err.text} @ ${err.url}`;
      if (err.kind === "log") {
        if (!tc.ignoreLog || !tc.ignoreLog(err)) t.warnings.push(`console: ${line}`);
      } else if (!tc.ignoreError || !tc.ignoreError(err)) {
        t.failures.push(`runtime error: ${line}`);
      }
    }
    for (const p of t.pages) if (!p.isClosed()) await p.close().catch(() => {});
    for (const p of ctx.pages()) await p.close().catch(() => {});
    const r = {
      tool: tc.name,
      status: t.status(),
      seconds: Math.round((Date.now() - started) / 100) / 10,
      failures: t.failures,
      warnings: t.warnings,
      untestable: t.untestable,
      notes: t.notes,
      passedChecks: t.passed.length,
      screenshots: t.shots,
    };
    results.push(r);
    printResult(r);
  }

  await ctx.close();
  await srv.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });

  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
  const counts = results.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {});
  console.log("\n==== SUMMARY ====");
  for (const r of results) console.log(`${r.status.toUpperCase().padEnd(10)} ${r.tool}`);
  console.log(JSON.stringify(counts));
  console.log(`results: ${path.join(OUT, "results.json")}`);
  process.exitCode = results.some((r) => r.status === "fail") ? 1 : 0;
}

function printResult(r) {
  console.log(`\n[${r.status.toUpperCase()}] ${r.tool} (${r.seconds}s, ${r.passedChecks} checks passed)`);
  for (const f of r.failures) console.log(`   FAIL  ${f}`);
  for (const w of r.warnings) console.log(`   WARN  ${w}`);
  for (const u of r.untestable) console.log(`   N/A   ${u}`);
  for (const n of r.notes) console.log(`   note  ${n}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
