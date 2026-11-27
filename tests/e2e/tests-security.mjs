// Security properties of the shipping build that the rest of the suite cannot
// see, because the harness drives an E2E build whose HUD shadow root is open
// (Playwright cannot pierce a closed one):
//   - the shipping bundle attaches a CLOSED shadow root, so page scripts can
//     neither read the HUD (tabs, cookies, API responses, notes) nor click it;
//   - the HUD still works for real input in that mode (clicks, the tool menu,
//     typing in a HUD field does not fire page-level tool shortcuts);
//   - every chrome.storage key the code writes is disclosed in the privacy
//     policy (PRIVACY.md and privacy-policy.html).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { buildExtensionDir } from "../../scripts/build.mjs";
import { HOST, sleep } from "./lib.mjs";

const T = [];
const test = (name, run, extra = {}) => T.push({ name, run, ...extra });
export const TESTS = T;

// Finds `selector` inside the HUD's (closed) shadow root through CDP, which
// pierces closed roots, scrolls it into view and returns its centre.
async function hudBox(cdp, selector) {
  const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  const find = (n) => {
    const a = n.attributes || [];
    for (let i = 0; i < a.length; i += 2) if (a[i] === "id" && a[i + 1] === HOST.slice(1)) return n;
    for (const c of [...(n.children || []), ...(n.shadowRoots || [])]) {
      const f = find(c);
      if (f) return f;
    }
    return null;
  };
  const host = find(root);
  const sr = host && host.shadowRoots && host.shadowRoots[0];
  if (!sr) return { mode: null };
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: sr.nodeId, selector });
  if (!nodeId) return { mode: sr.shadowRootType, found: false };
  await cdp.send("DOM.scrollIntoViewIfNeeded", { nodeId }).catch(() => {});
  const { model } = await cdp.send("DOM.getBoxModel", { nodeId });
  const q = model.border;
  return { mode: sr.shadowRootType, found: true, x: (q[0] + q[2] + q[4] + q[6]) / 4, y: (q[1] + q[3] + q[5] + q[7]) / 4, w: model.width, h: model.height };
}

test("shipping-closed-shadow", async (t, env) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inspectr-ship-"));
  const ext = await buildExtensionDir(dir); // exactly what npm run build / package ship
  const bundle = fs.readFileSync(path.join(ext, "dist/content.js"), "utf8");
  t.ok(!bundle.includes("__INSPECTR_E2E__"), "the E2E flag is compiled out of the shipping bundle");
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "inspectr-ship-profile-"));
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    channel: "chromium",
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-first-run", "--no-default-browser-check"],
  });
  try {
    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 15000 });
    // onInstalled injects into open tabs and then opens the welcome tab; wait
    // for it so our test tab is not caught mid-load by that injection.
    for (let i = 0; i < 50 && !ctx.pages().some((p) => /welcome\.html/.test(p.url())); i++) await sleep(100);
    for (const p of ctx.pages()) await p.close().catch(() => {});
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));
    await page.goto(env.url("dev/page-toggles-page.html"), { waitUntil: "load" });
    const tabId = await sw.evaluate((u) => new Promise((r) => chrome.tabs.query({}, (tabs) => r((tabs.find((x) => x.url === u) || {}).id))), page.url());
    const send = (msg) => sw.evaluate(([id, m]) => new Promise((r) => chrome.tabs.sendMessage(id, m, (res) => r(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : res))), [tabId, msg]);
    let res;
    for (let i = 0; i < 20; i++) {
      res = await send({ action: "show-sidebar" });
      if (res && !res.error) break;
      await sleep(150);
    }
    t.ok(res && res.status === "success", `the shipping build opens its sidebar (${JSON.stringify(res)})`);
    await sleep(500);
    const cdp = await ctx.newCDPSession(page);

    // What a page script can see.
    const seen = await page.evaluate((h) => {
      const host = document.querySelector(h);
      const deep = [];
      const walk = (root) => root.querySelectorAll("*").forEach((n) => { deep.push(n); if (n.shadowRoot) walk(n.shadowRoot); });
      walk(document);
      return { host: !!host, rootHidden: !!host && host.shadowRoot === null, buttons: deep.filter((n) => n.classList && n.classList.contains("sidebar-btn")).length };
    }, HOST);
    t.ok(seen.host && seen.rootHidden, "page scripts see the host element but its shadowRoot is null");
    t.ok(seen.buttons === 0, `page scripts cannot find any HUD control (${seen.buttons} found)`);
    const panel = await hudBox(cdp, ".sidebar-panel");
    t.ok(panel.mode === "closed", `the HUD's shadow root is closed (${panel.mode})`);
    t.ok(panel.found && panel.w > 20 && panel.h > 100, "the sidebar renders in the closed root");
    await t.shot(page, "sidebar");

    // Real clicks work inside the closed root.
    res = await send({ action: "toggleTool", tool: "page-toggles" });
    await sleep(600);
    const fontBefore = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    const css = await hudBox(cdp, "#pt-css");
    t.ok(css.found, "Page Toggles opened in the drawer");
    if (css.found) {
      await page.mouse.click(css.x, css.y);
      await sleep(300);
      const fontAfter = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
      t.ok(/Georgia/.test(fontBefore) && !/Georgia/.test(fontAfter), `a real click on "Disable all CSS" works (${fontBefore} -> ${fontAfter})`);
      await page.mouse.click(css.x, css.y);
      await sleep(300);
    }

    // A synthetic click from the page cannot reach a HUD control.
    await page.evaluate((h) => {
      const host = document.querySelector(h);
      host.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, clientX: 1250, clientY: 100 }));
    }, HOST);
    await sleep(200);
    t.ok(/Georgia/.test(await page.evaluate(() => getComputedStyle(document.body).fontFamily)), "page CSS is back on and untouched by synthetic events");

    // Typing in a HUD field must not fire the tool's page shortcuts ("2"
    // disables images), even though, with a closed root, a page-level
    // listener only sees our host element as the event's origin.
    const imgHidden = () => page.evaluate(() => getComputedStyle(document.getElementById("img-alt")).visibility === "hidden");
    await send({ action: "open-command-palette" });
    await sleep(300);
    await page.keyboard.type("2");
    await sleep(200);
    t.ok(!(await imgHidden()), "typing 2 into the command palette does not trigger the Page Toggles shortcut");
    await page.keyboard.press("Escape");
    await sleep(200);
    await page.mouse.click(300, 500);
    await page.keyboard.press("2");
    await sleep(200);
    t.ok(await imgHidden(), "the shortcut itself still works from the page (control)");
    await page.keyboard.press("2");
    await sleep(150);

    // The tool menu: a click inside it must not count as "outside".
    await send({ action: "toggleTool", tool: "page-toggles" }); // off
    await sleep(300);
    const btn = await hudBox(cdp, "#sbtn-delete-element");
    t.ok(btn.found, "Delete Element button found in the sidebar");
    if (btn.found) {
      await page.mouse.click(btn.x, btn.y, { button: "right" });
      await sleep(200);
      const hide = await hudBox(cdp, '.sidebar-menu-item[data-cmd="hide"]');
      t.ok(hide.found, "right-click opens the tool menu in the closed root");
      if (hide.found) {
        await page.mouse.click(hide.x, hide.y);
        await sleep(300);
        const layout = await sw.evaluate(() => new Promise((r) => chrome.storage.local.get("toolLayout", r)));
        t.ok(layout.toolLayout && layout.toolLayout.hidden && layout.toolLayout.hidden.includes("delete-element"), "choosing Hide in the menu works (the click was not taken as an outside press)");
      }
    }
    t.ok(pageErrors.length === 0, `no page errors (${pageErrors.join(" | ")})`);
  } finally {
    await ctx.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, { timeout: 120000 });

// Every chrome.storage.local key the extension writes must be named in both
// privacy documents.
test("privacy-storage-keys", async (t, env) => {
  const files = [];
  const walk = (d) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.(m?js)$/.test(f.name)) files.push(p);
    }
  };
  for (const d of ["src", "background"]) walk(path.join(env.repo, d));
  for (const f of ["background.js", "popup.js", "permissions.js", "welcome.js"]) if (fs.existsSync(path.join(env.repo, f))) files.push(path.join(env.repo, f));
  const keys = new Set();
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(/\b[A-Z_]*KEY[A-Z_]*\s*=\s*"([A-Za-z][\w-]*)"/g)) keys.add(m[1]);
    for (const m of src.matchAll(/storage\.local\.set\(\{\s*([A-Za-z]\w*)\s*:/g)) keys.add(m[1]);
    for (const m of src.matchAll(/storage\.local\.get\(\[([^\]]*)\]/g)) for (const k of m[1].matchAll(/"([A-Za-z]\w*)"/g)) keys.add(k[1]);
  }
  const settings = fs.readFileSync(path.join(env.repo, "src/settings-store.js"), "utf8");
  const block = /DEFAULT_SETTINGS\s*=\s*\{([\s\S]*?)\};/.exec(settings);
  if (block) for (const m of block[1].matchAll(/^\s*([A-Za-z]\w*)\s*:/gm)) keys.add(m[1]);
  t.ok(keys.size >= 30, `found the storage keys in the code (${keys.size})`);
  for (const doc of ["PRIVACY.md", "privacy-policy.html"]) {
    const text = fs.readFileSync(path.join(env.repo, doc), "utf8");
    const missing = [...keys].filter((k) => !text.includes(k));
    t.ok(missing.length === 0, `${doc} names every storage key${missing.length ? ` (missing: ${missing.join(", ")})` : ""}`);
  }
});
