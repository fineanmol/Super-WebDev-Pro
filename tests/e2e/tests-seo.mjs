// SEO and performance tools (group "seo"): Social Preview, Broken Link
// Checker, Redirect Path, Page Speed, Email Finder. Each test drives the real
// UI in the HUD and checks what a user would see.
//
//   E2E_BUILD_DIR=<private dir> E2E_OUT=<dir> E2E_ONLY=social-preview,broken-links npm run test:e2e
//
// These tools need status codes and redirects, which the shared static
// fixture server does not produce, so tests start their own small server
// (seoServer below) that serves tests/fixtures plus a few dynamic routes.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {
  HOST, toolSmoke, activate, hudState, clickHud, baselineOf, assertClean, clipboardText, sleep,
} from "./lib.mjs";

const T = [];
const test = (name, run, extra = {}) => T.push({ name, run, ...extra });
export const TESTS = T;

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

// ---------------------------------------------------------------------------
// Private fixture server: http://127.0.0.1:<port> (primary) and
// http://localhost:<port> (a second "site" for external links).
// ---------------------------------------------------------------------------
async function seoServer(env) {
  const log = [];
  const pending = new Set();
  let origin = "", alt = "";
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    log.push({ method: req.method, path: p + url.search });
    const send = (status, headers = {}, body = "") => { res.writeHead(status, { "Cache-Control": "no-store", ...headers }); res.end(req.method === "HEAD" ? "" : body); };
    const html = (body) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${p}</title></head><body>${body}</body></html>`;
    let m;
    if ((m = /^\/status\/(\d{3})$/.exec(p))) return send(+m[1], { "Content-Type": "text/html" }, html(`<p>status ${m[1]}</p>`));
    if (p === "/redir-ok") return send(301, { Location: "/status/200" });
    if (p === "/head405") return req.method === "HEAD" ? send(405) : send(200, { "Content-Type": "text/html" }, html("<p>GET works</p>"));
    if (p === "/slow") { pending.add(res); return; } // never answers
    // Redirect chain: 301 -> 302 -> meta refresh -> 200.
    if (p === "/r/start") return send(301, { Location: "/r/step2" });
    if (p === "/r/step2") return send(302, { Location: `${origin}/r/meta` });
    if (p === "/r/meta") return send(200, { "Content-Type": "text/html" }, `<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0; url=/r/js"></head><body>Moved</body></html>`);
    if (p === "/r/js") return send(200, { "Content-Type": "text/html" }, `<!DOCTYPE html><html><head><script>window.location.replace("/seo/redirect-path-page.html")</script></head><body>Moving</body></html>`);
    if (p === "/r/to404") return send(308, { Location: "/status/404" });
    if (p === "/loop/a") return send(307, { Location: "/loop/b" });
    if (p === "/loop/b") return send(301, { Location: "/loop/a" });
    if (p === "/r/landing") return send(302, { Location: "/seo/redirect-path-page.html" });
    // Static fixtures; /seo/*.html get their origins filled in.
    const rel = p === "/" ? "index.html" : decodeURIComponent(p).replace(/^\/+/, "");
    const file = path.resolve(env.fixtures, rel);
    if (!file.startsWith(env.fixtures + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, { "Content-Type": "text/plain" }, "not found");
    let body = fs.readFileSync(file);
    if (/\.html$/.test(file)) body = body.toString("utf8").replaceAll("{{ORIGIN}}", origin).replaceAll("{{ALT}}", alt);
    return send(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }, body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  origin = `http://127.0.0.1:${port}`;
  alt = `http://localhost:${port}`;
  await env.ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  return {
    origin, alt, log,
    url: (p) => `${origin}/${p.replace(/^\//, "")}`,
    // Chrome keeps connections alive: drop them so close() cannot wait on the
    // pages the harness closes only after the test returns.
    close: () => {
      for (const r of pending) { try { r.destroy(); } catch (e) {} }
      const closed = new Promise((r) => server.close(r));
      server.closeAllConnections();
      return Promise.race([closed, sleep(1500)]);
    },
  };
}

async function withServer(env, fn) {
  const srv = await seoServer(env);
  try { return await fn(srv); } finally { await srv.close(); }
}

// Text / attributes inside the drawer.
const drawerEval = (page, fn, arg) => page.evaluate(([src, a]) => {
  const root = document.getElementById("super-webdev-hud-host").shadowRoot;
  const slot = root.getElementById("drawer-content-slot");
  // eslint-disable-next-line no-new-func
  return (0, eval)(`(${src})`)(slot, root, a);
}, [fn.toString(), arg]);

async function waitDrawer(page, predicate, arg, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await drawerEval(page, predicate, arg).catch(() => false)) return true;
    await sleep(150);
  }
  return false;
}

async function downloadVia(page, selector) {
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 6000 }).catch(() => null),
    clickHud(page, selector, { wait: 300 }),
  ]);
  if (!dl) return null;
  const file = await dl.path().catch(() => null);
  return { name: dl.suggestedFilename(), text: file ? fs.readFileSync(file, "utf8") : "" };
}

// Smallest computed font size of visible text in the drawer (>= 12px rule).
const minFontSize = (page) => drawerEval(page, (slot) => {
  let min = 99;
  const walk = document.createTreeWalker(slot, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.data.trim() || !n.parentElement || n.parentElement.closest("style")) continue;
    const r = n.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    min = Math.min(min, parseFloat(getComputedStyle(n.parentElement).fontSize));
  }
  return min;
});

const outlineCount = (page) => page.evaluate(() => {
  const root = document.getElementById("super-webdev-hud-host").shadowRoot;
  const layer = root.getElementById("sdp-multi-outline-layer");
  return layer ? layer.querySelectorAll(".sdp-outline-box").length : 0;
});

const ignoreFixtureNoise = (e) => /\/status\/|\/slow|\/head405|favicon|ERR_|404|500/i.test(e.text);

// ---------------------------------------------------------------------------
test("social-preview", async (t, env) => {
  await toolSmoke(t, env, "social-preview", { expectText: /Checks/ });

  await withServer(env, async (srv) => {
    const page = await env.openPage(t, srv.url("seo/social-preview-full.html"));
    const base = await baselineOf(page);
    let hs = await activate(page, "social-preview");
    t.ok(hs.drawerVisible && hs.drawerTitle === "Social Preview", "opens a drawer titled Social Preview");

    // Google tab first: real <title> and meta description.
    t.ok(/Northwind Trails – Hiking maps/.test(hs.drawerText), "Google preview shows the page <title>");
    t.ok(/Plan weekend hikes with offline maps/.test(hs.drawerText), "Google preview shows the meta description");

    // The image is checked in the background: 1200x630 PNG.
    const sized = await waitDrawer(page, (slot) => /1200×630px/.test(slot.innerText));
    t.ok(sized, "image check reports the real image size (1200×630px)");
    hs = await hudState(page);
    t.ok(/Ready to share|to check/.test(hs.drawerText) && !/to fix/.test(hs.drawerText), `a complete tag set has nothing to fix (${(hs.drawerText.match(/\d+ to (fix|check)|Ready to share/) || [""])[0]})`);

    // Keyboard: ArrowRight on the tab list moves to X (large card).
    await page.locator(`${HOST} #sp-tabs [data-tab="google"]`).focus();
    await page.keyboard.press("ArrowRight");
    await sleep(300);
    const x = await drawerEval(page, (slot) => ({
      selected: slot.querySelector('#sp-tabs [aria-selected="true"]').dataset.tab,
      focused: slot.getRootNode().activeElement && slot.getRootNode().activeElement.dataset.tab,
      text: slot.querySelector("#sp-preview").innerText,
      img: (() => { const i = slot.querySelector("#sp-preview img.sp-img"); return i ? { w: i.naturalWidth, src: i.getAttribute("src") } : null; })(),
    }));
    t.ok(x.selected === "x" && x.focused === "x", `ArrowRight selects and focuses the X tab (${x.selected}/${x.focused})`);
    // Image may still be loading.
    await waitDrawer(page, (slot) => { const i = slot.querySelector("#sp-preview img.sp-img"); return i && i.complete && i.naturalWidth > 0; }, null, 5000);
    const imgW = await drawerEval(page, (slot) => { const i = slot.querySelector("#sp-preview img.sp-img"); return i ? i.naturalWidth : 0; });
    t.ok(imgW === 1200, `X large card renders the og:image (naturalWidth ${imgW})`);
    t.ok(/From 127\.0\.0\.1/.test(x.text), "X large card shows the domain line");

    // Page-derived markup is shown as text and never runs.
    const xss = await page.evaluate(() => window.__spXss);
    const injected = await drawerEval(page, (slot) => !!slot.querySelector('img[src="x"]'));
    t.ok(xss === undefined && !injected, "an og:title containing markup is escaped (no injected <img>, no script ran)");
    t.ok(/Trails <img src=x onerror=/.test(x.text), "the escaped og:title text is visible as typed");

    // Number keys jump to a network: 6 = Discord (accent from theme-color).
    await page.locator(`${HOST} #sp-tabs [aria-selected="true"]`).focus();
    await page.keyboard.press("6");
    await sleep(250);
    const discord = await drawerEval(page, (slot) => ({ tab: slot.querySelector('#sp-tabs [aria-selected="true"]').dataset.tab, text: slot.querySelector("#sp-preview").innerText, src: slot.querySelector("#sp-preview").innerText }));
    t.ok(discord.tab === "discord" && /theme-color/.test(discord.text), "key 6 opens the Discord preview, accented by theme-color");
    await t.shot(page, "discord");

    // Every network renders.
    for (const net of ["facebook", "linkedin", "slack"]) {
      await clickHud(page, `#sp-tabs [data-tab="${net}"]`, { wait: 200 });
      const txt = await drawerEval(page, (slot) => slot.querySelector("#sp-preview").innerText);
      t.ok(/you will love/.test(txt), `${net} preview shows the og:title`);
    }

    // Theme toggle.
    await clickHud(page, "#sp-theme", { wait: 200 });
    const dark = await drawerEval(page, (slot) => slot.querySelector("#sp-preview").className);
    t.ok(/sp-dark/.test(dark), "Dark previews switches the preview theme");

    // Draft: try another title without touching the page.
    await clickHud(page, "#sp-draft summary", { wait: 150 });
    await page.locator(`${HOST} #sp-d-title`).fill("A better headline for sharing");
    await sleep(400);
    const draft = await drawerEval(page, (slot) => slot.querySelector("#sp-preview").innerText + "\n" + slot.querySelector("#sp-checks").innerText);
    t.ok(/A better headline for sharing/.test(draft) && /draft/.test(draft), "draft title shows in the preview, flagged as a draft");
    t.ok((await page.title()).startsWith("Northwind Trails"), "the page's own title is unchanged by a draft");
    await t.shot(page, "draft");

    // Escape in a filled draft field clears it and keeps the tool on.
    await page.locator(`${HOST} #sp-d-title`).press("Escape");
    await sleep(350);
    hs = await hudState(page);
    t.ok(hs.drawerVisible && (await page.locator(`${HOST} #sp-d-title`).inputValue()) === "", "Escape in a filled field clears it without closing the tool");

    // Copy meta tags.
    await clickHud(page, "#sp-copy", { wait: 300 });
    const clip = await clipboardText(page);
    t.ok(/<meta property="og:title" content="Trails &lt;img src=x onerror=&quot;window.__spXss=1&quot;&gt; you will love">/.test(clip), "Copy meta tags puts an escaped og:title on the clipboard");
    t.ok(/twitter:card" content="summary_large_image"/.test(clip) && /og:image" content="http:\/\/127\.0\.0\.1:\d+\/seo\/social-preview-1200x630\.png"/.test(clip), "copied tags include twitter:card and the absolute og:image");

    const fs12 = await minFontSize(page);
    t.ok(fs12 >= 12, `drawer text is at least 12px (smallest ${fs12}px)`);

    await page.keyboard.press("Escape");
    await sleep(300);
    await assertClean(t, page, base, "after Social Preview");
  });

  await withServer(env, async (srv) => {
    // No tags at all: clear problems, and fallbacks to <title>.
    const page = await env.openPage(t, srv.url("seo/social-preview-empty.html"));
    const hs = await activate(page, "social-preview");
    t.ok(/to fix/.test(hs.drawerText), "a page without tags gets a 'to fix' score");
    t.ok(/No og:image or twitter:image/.test(hs.drawerText), "missing share image is flagged");
    t.ok(/<title> is \d+ characters; it will be cut off/.test(hs.drawerText), "an over-long <title> is flagged");
    t.ok(/og:title is missing/.test(hs.drawerText), "missing og:title is flagged");
    await t.shot(page, "empty");
    await page.keyboard.press("Escape");

    // Relative, small image.
    const p2 = await env.openPage(t, srv.url("seo/social-preview-small.html"));
    await activate(p2, "social-preview");
    const ok = await waitDrawer(p2, (slot) => /150×150px; below the 200×200px minimum/.test(slot.innerText));
    const txt = (await hudState(p2)).drawerText;
    t.ok(ok, "a 150×150 image is flagged as too small");
    t.ok(/is relative; use an absolute https:\/\/ URL/.test(txt), "a relative og:image URL is flagged");
    await p2.keyboard.press("Escape");
  });
}, { timeout: 90000, ignoreLog: ignoreFixtureNoise });

// ---------------------------------------------------------------------------
test("broken-links", async (t, env) => {
  await toolSmoke(t, env, "broken-links", { expectText: /Check/ });

  await withServer(env, async (srv) => {
    const page = await env.openPage(t, srv.url("seo/broken-links-page.html"));
    const base = await baselineOf(page);
    const hs = await activate(page, "broken-links");
    t.ok(hs.drawerVisible && hs.drawerTitle === "Broken Link Checker", "opens a drawer titled Broken Link Checker");

    // It starts checking right away and shows live progress.
    const sawProgress = await waitDrawer(page, (slot) => /Checking… \d+ of \d+/.test(slot.innerText), null, 4000);
    t.ok(sawProgress, "shows live progress while checking");
    const summary = await drawerEval(page, (slot) => slot.querySelector("#bl-summary").textContent);
    t.ok(/^10 unique links \(11 on the page\)/.test(summary) && /2 mailto\/tel\/script links skipped/.test(summary), `dedupes links and skips mailto/javascript (${summary})`);

    // /slow never answers: wait for its timeout (HEAD then GET, 10 s each).
    const done = await waitDrawer(page, (slot) => /^Done:/.test(slot.querySelector("#bl-progress-text").textContent), null, 30000);
    t.ok(done, "finishes and reports a summary");
    await t.shot(page, "done");

    const rows = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".bl-item")).map((r) => ({ cls: r.dataset.cls, status: r.querySelector(".bl-status").textContent, url: r.querySelector(".seo-mono").textContent, text: r.innerText })));
    const find = (re) => rows.find((r) => re.test(r.text));
    t.ok(find(/\/status\/404(?!\?)/)?.status === "404", "404 link is reported as 404");
    t.ok(find(/\/status\/500/)?.status === "500" && find(/\/status\/500/)?.cls === "server", "500 link is a 5xx");
    t.ok(find(/\/redir-ok/)?.cls === "redirect" && /→ http:\/\/127\.0\.0\.1:\d+\/status\/200/.test(find(/\/redir-ok/)?.text || ""), "a redirecting link is a 3xx and shows where it goes");
    const head = find(/\/head405/);
    t.ok(head?.cls === "ok" && /HEAD 405 → GET/.test(head.text), "a server that refuses HEAD is re-checked with GET and passes");
    t.ok(srv.log.some((l) => l.method === "HEAD" && l.path === "/head405") && srv.log.some((l) => l.method === "GET" && l.path === "/head405"), "HEAD then GET reached the server for /head405");
    const slow = find(/\/slow/);
    t.ok(slow?.cls === "error" && /Timed out/.test(slow.text), `an unresponsive link times out (${slow && slow.text.replace(/\s+/g, " ").slice(0, 80)})`);
    t.ok(find(/#does-not-exist/)?.cls === "anchor", "an in-page #anchor without a target is flagged");
    t.ok(find(/#top-heading/)?.cls === "ok", "an in-page #anchor with a target passes");
    const okRow = rows.find((r) => /^http:\/\/127\.0\.0\.1:\d+\/status\/200$/.test(r.url));
    t.ok(okRow && /×2/.test(okRow.text), "the same URL linked twice is checked once (×2)");
    const heads = srv.log.filter((l) => l.path === "/status/200" && l.method === "HEAD").length;
    // Same-site link, the external copy and the redirect target of /redir-ok.
    t.ok(heads === 3, `one HEAD per unique URL: same-site /status/200, the external copy, and /redir-ok's target (${heads}; log: ${JSON.stringify(srv.log.filter((l) => /status\/200/.test(l.path)))})`);

    // Escaped link text and URL.
    t.ok(await page.evaluate(() => window.__blXss) === undefined && !(await drawerEval(page, (slot) => !!slot.querySelector('img[src="x"]'))), "link text with markup is escaped");

    // Chips: Broken = 404, 404 (xss link), 500, slow. A missing #anchor is a
    // warning with its own chip (sites often resolve hashes in script), not a
    // dead link.
    const chips = await drawerEval(page, (slot) => Object.fromEntries(Array.from(slot.querySelectorAll("#bl-filters .seo-chip")).map((c) => [c.dataset.f, +c.querySelector("b").textContent])));
    t.ok(chips.broken === 4 && chips.client === 2 && chips.server === 1 && chips.error === 1 && chips.anchor === 1, `broken counts are right (${JSON.stringify(chips)})`);
    const doneText = await drawerEval(page, (slot) => slot.querySelector("#bl-progress-text").textContent);
    t.ok(/^Done: 4 broken,/.test(doneText) && /1 #anchor not found/.test(doneText), `summary counts the missing anchor apart from broken links (${doneText})`);

    // Broken links are outlined on the page.
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(250);
    const outlines = await outlineCount(page);
    t.ok(outlines >= 4, `broken links are outlined on the page (${outlines})`);
    await clickHud(page, "#bl-hl", { wait: 250 });
    t.ok(await outlineCount(page) === 0, "unticking the outline option removes the outlines");
    await clickHud(page, "#bl-hl", { wait: 250 });

    // Filter chips + search.
    await clickHud(page, '#bl-filters [data-f="broken"]', { wait: 200 });
    let listed = await drawerEval(page, (slot) => slot.querySelectorAll(".bl-item").length);
    t.ok(listed === 4, `Broken filter lists 4 rows (${listed})`);
    const brokenCls = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".bl-item")).map((r) => r.dataset.cls));
    t.ok(!brokenCls.includes("anchor"), `Broken filter does not list missing anchors (${brokenCls.join(",")})`);
    await clickHud(page, '#bl-filters [data-f="anchor"]', { wait: 200 });
    const anchorRows = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".bl-item")).map((r) => r.innerText));
    t.ok(anchorRows.length === 1 && /#does-not-exist/.test(anchorRows[0]) && /missing #/.test(anchorRows[0]), `Anchors filter lists the missing anchor (${anchorRows.length})`);
    await clickHud(page, '#bl-filters [data-f="broken"]', { wait: 200 });
    // "status/500", not "500": the random server port can contain "500".
    await page.locator(`${HOST} #bl-search`).fill("status/500");
    await sleep(200);
    listed = await drawerEval(page, (slot) => slot.querySelectorAll(".bl-item").length);
    t.ok(listed === 1, "search narrows the list");
    await page.locator(`${HOST} #bl-search`).press("Escape");
    await sleep(200);
    t.ok((await hudState(page)).drawerVisible, "Escape in the search box clears it, the tool stays open");

    // Keyboard: Enter on a row finds the link on the page.
    await page.locator(`${HOST} .bl-item[data-cls="server"]`).focus();
    await page.keyboard.press("Enter");
    await sleep(400);
    const hl = await hudState(page);
    const target = await page.locator("#l-500").boundingBox();
    t.ok(hl.highlightVisible && hl.highlightRect && Math.abs(hl.highlightRect.y - target.y) < 4, "Enter on a result highlights that link on the page");

    // Scope: External shows only the other-origin link.
    await clickHud(page, '#bl-filters [data-f="all"]', { wait: 150 });
    await page.locator(`${HOST} #bl-scope`).selectOption("external");
    await sleep(250);
    const ext = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".bl-item")).map((r) => r.innerText));
    t.ok(ext.length === 1 && /localhost:\d+\/status\/200/.test(ext[0]), "External scope lists only the other site's link");
    await page.locator(`${HOST} #bl-scope`).selectOption("all");
    await sleep(200);

    // Copy and CSV.
    await clickHud(page, "#bl-copy", { wait: 300 });
    const clip = await clipboardText(page);
    t.ok(/^404\thttp:\/\/127\.0\.0\.1:\d+\/status\/404$/m.test(clip) && /missing anchor/.test(clip), "Copy broken copies status and URL per line");
    t.ok(/Copied 4 broken links and 1 missing anchor/.test((await hudState(page)).toastText), "the copy toast counts broken links and missing anchors apart");
    const csv = await downloadVia(page, "#bl-csv");
    t.ok(csv && /^links-127\.0\.0\.1\.csv$/.test(csv.name), `Export CSV downloads a file (${csv && csv.name})`);
    t.ok(csv && /^"url","status","result"/.test(csv.text) && /"http:\/\/127\.0\.0\.1:\d+\/status\/500","500","5xx"/.test(csv.text), "CSV has a header and one row per link");
    t.ok(csv && /"'=?|"<img src=x onerror=window.__blXss=1>"/.test(csv.text), "CSV keeps link text as text");

    const fs12 = await minFontSize(page);
    t.ok(fs12 >= 12, `drawer text is at least 12px (smallest ${fs12}px)`);

    await page.keyboard.press("Escape");
    await sleep(300);
    await assertClean(t, page, base, "after Broken Link Checker");
    t.ok(await outlineCount(page) === 0, "no outlines left on the page");
  });

  await withServer(env, async (srv) => {
    // GitHub-style page: a "user-content-" prefixed heading resolves, a
    // script-handled tab hash is a warning, and neither counts as broken.
    const page = await env.openPage(t, srv.url("seo/broken-links-anchors.html"));
    await activate(page, "broken-links");
    const done = await waitDrawer(page, (slot) => /^Done:/.test(slot.querySelector("#bl-progress-text").textContent), null, 15000);
    t.ok(done, "anchors page: the check finishes");
    const rows = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".bl-item")).map((r) => ({ cls: r.dataset.cls, text: r.innerText })));
    t.ok(rows.find((r) => /#install/.test(r.text))?.cls === "ok", "#install resolves to the user-content-install heading");
    t.ok(rows.find((r) => /#readme-ov-file/.test(r.text))?.cls === "anchor", "#readme-ov-file without a target is flagged as an anchor warning");
    const chips = await drawerEval(page, (slot) => Object.fromEntries(Array.from(slot.querySelectorAll("#bl-filters .seo-chip")).map((c) => [c.dataset.f, +c.querySelector("b").textContent])));
    t.ok(chips.broken === 0 && chips.anchor === 1 && chips.ok === 2, `a missing anchor is not counted as broken (${JSON.stringify(chips)})`);
    await page.keyboard.press("Escape");
    await sleep(300);
  });

  await withServer(env, async (srv) => {
    // A page with nothing to check.
    const page = await env.openPage(t, srv.url("empty.html"));
    const hs = await activate(page, "broken-links");
    t.ok(/no http\(s\) links to check/.test(hs.drawerText), "empty state on a page without links");
    await page.keyboard.press("Escape");
  });
}, { timeout: 90000, ignoreLog: ignoreFixtureNoise });

// ---------------------------------------------------------------------------
test("redirect-path", async (t, env) => {
  await toolSmoke(t, env, "redirect-path", { expectText: /Trace a URL/ });

  await withServer(env, async (srv) => {
    // Reach the page through a same-origin 302.
    const page = await env.openPage(t, srv.url("r/landing"));
    t.ok(/redirect-path-page\.html$/.test(page.url()), "fixture redirected to the landing page");
    const base = await baselineOf(page);
    let hs = await activate(page, "redirect-path");
    t.ok(hs.drawerVisible && hs.drawerTitle === "Redirect Path", "opens a drawer titled Redirect Path");
    t.ok(/1 same-origin redirect/.test(hs.drawerText), "This page load reports the redirect that led here");

    // It traces the current URL straight away: no redirects.
    const first = await waitDrawer(page, (slot) => /No redirects: this URL answers directly/.test(slot.innerText));
    t.ok(first, "the current page is traced on open and answers directly");

    // Full chain: 301 -> 302 -> meta refresh -> JS -> 200.
    await page.locator(`${HOST} #rp-url`).fill(srv.url("r/start"));
    await page.locator(`${HOST} #rp-url`).press("Enter");
    const traced = await waitDrawer(page, (slot) => slot.querySelectorAll(".rp-hop").length >= 5);
    t.ok(traced, "Enter traces the typed URL");
    const hops = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".rp-hop")).map((h) => ({ kind: h.dataset.kind, text: h.innerText })));
    t.ok(hops.map((h) => h.kind).join() === "301,302,meta,js,final", `hop kinds are 301, 302, meta, js, final (${hops.map((h) => h.kind).join()})`);
    t.ok(/301 Moved Permanently/.test(hops[0]?.text) && /→ http:\/\/127\.0\.0\.1:\d+\/r\/step2/.test(hops[0]?.text), "hop 1 shows 301 and its Location");
    t.ok(/302 Found/.test(hops[1]?.text), "hop 2 shows 302");
    t.ok(/Meta refresh/.test(hops[2]?.text) && /after 0 s/.test(hops[2]?.text), "hop 3 is a meta refresh with its delay");
    t.ok(/JavaScript redirect/.test(hops[3]?.text) && /redirect-path-page\.html/.test(hops[3]?.text), "hop 4 is a JS redirect");
    t.ok(/^5\s/.test(hops[4]?.text) && /200/.test(hops[4]?.text), "final hop is 200");
    hs = await hudState(page);
    t.ok(/4 redirects/.test(hs.drawerText) && /save 3 round trips/.test(hs.drawerText), "the chain summary counts redirects and suggests linking to the final URL");
    await t.shot(page, "chain");

    // Session rules used for tracing are gone afterwards.
    const rules = await env.sw.evaluate(() => chrome.declarativeNetRequest.getSessionRules().then((r) => r.filter((x) => x.id >= 2100000001).length));
    t.ok(rules === 0, "no tracing rules are left in the browser");

    // Copy chain / final URL.
    await clickHud(page, "#rp-copy", { wait: 300 });
    let clip = await clipboardText(page);
    t.ok(/^1\. \[301 Moved Permanently\] http:\/\/127\.0\.0\.1:\d+\/r\/start\n {3}-> http:\/\/127\.0\.0\.1:\d+\/r\/step2/.test(clip) && /5\. \[200 OK\]/.test(clip), "Copy chain copies every hop");
    await clickHud(page, "#rp-copy-final", { wait: 300 });
    clip = await clipboardText(page);
    t.ok(/\/seo\/redirect-path-page\.html$/.test(clip), "Copy final URL copies the last hop");

    // Without client-side redirects the chain stops at the meta refresh.
    await clickHud(page, "#rp-client", { wait: 100 });
    await clickHud(page, "#rp-go", { wait: 100 });
    await waitDrawer(page, (slot) => slot.querySelectorAll(".rp-hop").length === 3);
    hs = await hudState(page);
    t.ok(/not followed/.test(hs.drawerText) && (await drawerEval(page, (slot) => slot.querySelectorAll(".rp-hop").length)) === 3, "with meta/JS following off, the chain stops at the meta refresh");
    await clickHud(page, "#rp-client", { wait: 100 });

    // Loop.
    await page.locator(`${HOST} #rp-url`).fill(srv.url("loop/a"));
    await clickHud(page, "#rp-go", { wait: 100 });
    t.ok(await waitDrawer(page, (slot) => /Redirect loop/.test(slot.innerText)), "a redirect loop is detected");
    const loopKinds = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".rp-hop")).map((h) => h.dataset.kind).join());
    t.ok(loopKinds === "307,301", `loop chain shows 307 then 301 (${loopKinds})`);

    // Ends in 404.
    await page.locator(`${HOST} #rp-url`).fill(srv.url("r/to404"));
    await clickHud(page, "#rp-go", { wait: 100 });
    t.ok(await waitDrawer(page, (slot) => /ends in HTTP 404/.test(slot.innerText)), "a chain that ends in 404 is flagged");
    t.ok(/308 Permanent Redirect/.test((await hudState(page)).drawerText), "308 is labelled");

    // Bad input.
    await page.locator(`${HOST} #rp-url`).fill("ftp://example.com/file");
    await clickHud(page, "#rp-go", { wait: 200 });
    t.ok(/Enter a full http\(s\) URL/.test((await hudState(page)).drawerText), "a non-http URL gets a clear message");

    // Variants and history.
    const chips = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".rp-variant")).map((b) => b.textContent));
    t.ok(chips.includes("https://"), `variant chips offer the other scheme (${chips.join(", ")})`);
    t.ok(/Traced this session/.test((await hudState(page)).drawerText), "earlier traces are listed");

    const fs12 = await minFontSize(page);
    t.ok(fs12 >= 12, `drawer text is at least 12px (smallest ${fs12}px)`);

    await page.keyboard.press("Escape");
    await sleep(300);
    await assertClean(t, page, base, "after Redirect Path");
  });
}, { timeout: 90000, ignoreLog: ignoreFixtureNoise });

// ---------------------------------------------------------------------------
test("page-speed", async (t, env) => {
  await toolSmoke(t, env, "page-speed", { expectText: /Largest Contentful Paint/ });

  await withServer(env, async (srv) => {
    const page = await env.openPage(t, srv.url("seo/page-speed-page.html"));
    await sleep(800); // let the late banner shift the page
    const base = await baselineOf(page);
    let hs = await activate(page, "page-speed");
    t.ok(hs.drawerVisible && hs.drawerTitle === "Page Speed", "opens a drawer titled Page Speed");

    const metrics = await drawerEval(page, (slot) => Object.fromEntries(Array.from(slot.querySelectorAll(".ps-metric")).map((m) => [m.dataset.metric, { rating: m.dataset.rating, value: m.querySelector(".ps-value").textContent }])));
    t.ok(metrics.lcp && /\d+ ms|\d\.\d+ s/.test(metrics.lcp.value) && metrics.lcp.rating !== "none", `LCP is measured and rated (${JSON.stringify(metrics.lcp)})`);
    t.ok(metrics.fcp && metrics.fcp.rating !== "none", "FCP is measured");
    t.ok(metrics.ttfb && metrics.ttfb.rating === "good", `TTFB on a local server is good (${metrics.ttfb && metrics.ttfb.value})`);
    t.ok(metrics.cls && parseFloat(metrics.cls.value) > 0, `CLS picks up the late banner (${metrics.cls && metrics.cls.value})`);
    t.ok(metrics.tbt && metrics.tbt.rating !== "none", `long tasks feed Total Blocking Time (${metrics.tbt && metrics.tbt.value})`);
    t.ok(metrics.inp && metrics.inp.rating === "none", "INP waits for an interaction");
    hs = await hudState(page);
    t.ok(/hero/.test(hs.drawerText), "the LCP element is named (#hero)");
    t.ok(/Requests/.test(hs.drawerText) && /CSS ×1/.test(hs.drawerText) && /Document ×1/.test(hs.drawerText), "requests are grouped by type");
    const domCount = await drawerEval(page, (slot) => slot.querySelector("#ps-dom-count").textContent);
    t.ok(/^\d+ elements$/.test(domCount) && parseInt(domCount, 10) < 40, `DOM size excludes the HUD (${domCount})`);
    await t.shot(page, "vitals");

    // Shifting elements are listed and can be outlined.
    const shiftRows = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".ps-shift")).map((r) => r.innerText));
    t.ok(shiftRows.some((r) => /hero|body-text|slow-btn/.test(r)), `shifting elements are listed (${shiftRows.length})`);
    await clickHud(page, "#ps-outline", { wait: 300 });
    t.ok(await outlineCount(page) > 0, "Outline shifting elements draws outlines on the page");

    // Click the LCP element row: it is highlighted on the page.
    await clickHud(page, "#ps-lcp-el", { wait: 400 });
    hs = await hudState(page);
    const hero = await page.locator("#hero").boundingBox();
    t.ok(hs.highlightVisible && Math.abs(hs.highlightRect.w - hero.width) <= 4 && Math.abs(hs.highlightRect.y - hero.y) <= 4, `clicking the LCP element highlights it on the page (${JSON.stringify(hs.highlightRect)} vs ${JSON.stringify(hero)})`);

    // A slow click on the page produces INP.
    await page.locator("#slow-btn").click();
    const gotInp = await waitDrawer(page, (slot) => slot.querySelector('.ps-metric[data-metric="inp"]').dataset.rating !== "none", null, 6000);
    const inp = await drawerEval(page, (slot) => { const m = slot.querySelector('.ps-metric[data-metric="inp"]'); return { rating: m.dataset.rating, value: m.querySelector(".ps-value").textContent }; });
    t.ok(gotInp && parseInt(inp.value, 10) >= 100, `INP is measured from a slow click (${inp.value}, ${inp.rating})`);

    await clickHud(page, "#ps-copy", { wait: 300 });
    const clip = await clipboardText(page);
    t.ok(/^Page Speed report: http/.test(clip) && /LCP: .+\((Good|Needs improvement|Poor)\)/.test(clip) && /INP: \d+ ms/.test(clip), "Copy report copies a text report with ratings");

    const fs12 = await minFontSize(page);
    t.ok(fs12 >= 12, `drawer text is at least 12px (smallest ${fs12}px)`);

    await page.keyboard.press("Escape");
    await sleep(300);
    await assertClean(t, page, base, "after Page Speed");
    t.ok(await outlineCount(page) === 0, "no outlines left on the page");
  });
}, { timeout: 90000, ignoreLog: ignoreFixtureNoise });

// ---------------------------------------------------------------------------
test("email-finder", async (t, env) => {
  await toolSmoke(t, env, "email-finder", { expectText: /Emails/ });

  await withServer(env, async (srv) => {
    const page = await env.openPage(t, srv.url("seo/email-finder-contacts.html"));
    const base = await baselineOf(page);
    let hs = await activate(page, "email-finder");
    t.ok(hs.drawerVisible && hs.drawerTitle === "Email Finder", "opens a drawer titled Email Finder");

    const values = () => drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".ef-item .ef-value")).map((v) => v.textContent));
    const emails = await values();
    const expected = ["Hello@northwind.example", "sales@northwind.example", "support@northwind.example", "careers@northwind.example", "billing@northwind.co.uk", "legal@northwind.example", "press@northwind.example", "you@example.com"];
    for (const x of expected) t.ok(emails.includes(x), `finds ${x}`);
    t.ok(emails.length === expected.length, `no false positives (${emails.join(", ")})`);
    t.ok(!emails.some((x) => /2x\.png|river|cafe/.test(x)), "image names and prose are not taken for emails");
    hs = await hudState(page);
    t.ok(/written as “careers \[at\] northwind \[dot\] example”/.test(hs.drawerText), "obfuscated addresses show how they were written");
    t.ok(/Cloudflare-protected/.test(hs.drawerText) && /structured data/.test(hs.drawerText), "sources include Cloudflare-protected and structured data");
    t.ok(/placeholder/.test(hs.drawerText), "example addresses are marked as placeholders");
    const support = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".ef-item")).find((r) => /^support@/.test(r.querySelector(".ef-value").textContent)).innerText);
    t.ok(/×2/.test(support), "a repeated address is listed once with its count");
    await t.shot(page, "emails");

    // Click a result: its element is highlighted on the page.
    await page.locator(`${HOST} .ef-item[aria-label="support@northwind.example"]`).click();
    await sleep(400);
    hs = await hudState(page);
    const p = await page.locator("#p-text").boundingBox();
    t.ok(hs.highlightVisible && Math.abs(hs.highlightRect.y - p.y) < 4, "clicking a result highlights where it appears");

    // Phones (keyboard: ArrowRight from the Emails tab).
    await page.locator(`${HOST} #ef-tabs [data-tab="email"]`).focus();
    await page.keyboard.press("ArrowRight");
    await sleep(250);
    const phones = await values();
    t.ok(phones.includes("+49 30 1234 5678") && phones.includes("(415) 555-0123") && phones.includes("+442071234567") && phones.includes("+1-415-555-0199") && phones.includes("415.555.0145"), `finds phone numbers (${phones.join(" | ")})`);
    t.ok(!phones.some((x) => /2024|1\.2\.3|12345678$|1,299|978/.test(x)), "dates, versions, order numbers, prices and ISBNs are ignored");

    // Social.
    await page.keyboard.press("ArrowRight");
    await sleep(250);
    const socials = await values();
    hs = await hudState(page);
    t.ok(socials.includes("https://github.com/northwind") && socials.includes("https://x.com/northwind") && socials.includes("https://www.linkedin.com/company/northwind") && socials.includes("https://www.youtube.com/@northwind"), `finds social profiles (${socials.join(" | ")})`);
    t.ok(socials.includes("https://www.instagram.com/northwindtrails") && socials.includes("https://bsky.app/profile/northwind.example"), "reads sameAs profiles from structured data");
    t.ok(!socials.some((x) => /intent|sharer/.test(x)), "share buttons are not listed as profiles");
    t.ok(!socials.some((x) => /github\.com\/(?:marketplace|trending|enterprise)/.test(x)), `GitHub product pages are not listed as profiles (${socials.filter((x) => /github/.test(x)).join(" | ")})`);

    // Filter.
    await clickHud(page, '#ef-tabs [data-tab="email"]', { wait: 150 });
    await page.locator(`${HOST} #ef-search`).fill("northwind.co.uk");
    await sleep(200);
    t.ok((await values()).join() === "billing@northwind.co.uk", "the filter narrows results");
    await clickHud(page, "#ef-copy", { wait: 300 });
    t.ok((await clipboardText(page)) === "billing@northwind.co.uk", "Copy list copies the filtered values");
    await page.locator(`${HOST} #ef-search`).fill("zzz");
    await sleep(150);
    t.ok(/Nothing matches “zzz”/.test((await hudState(page)).drawerText), "no-match state");
    await page.locator(`${HOST} #ef-search`).press("Escape");
    await sleep(200);
    t.ok((await hudState(page)).drawerVisible && (await values()).length === expected.length, "Escape clears the filter, tool stays open");

    await clickHud(page, "#ef-copy-all", { wait: 300 });
    const all = await clipboardText(page);
    t.ok(/^Emails\n/.test(all) && /\nPhones\n/.test(all) && /\nSocial\nBluesky: https:\/\/bsky\.app/.test(all), "Copy all copies emails, phones and profiles");

    const csv = await downloadVia(page, "#ef-csv");
    t.ok(csv && csv.name === "contacts-127.0.0.1.csv", `Export CSV downloads (${csv && csv.name})`);
    t.ok(csv && /^"type","value","network","sources","occurrences","page"/.test(csv.text) && /"email","support@northwind\.example","","page text","2"/.test(csv.text) && /"social","https:\/\/github\.com\/northwind","GitHub"/.test(csv.text), "CSV has one row per contact");

    const fs12 = await minFontSize(page);
    t.ok(fs12 >= 12, `drawer text is at least 12px (smallest ${fs12}px)`);

    await page.keyboard.press("Escape");
    await sleep(300);
    await assertClean(t, page, base, "after Email Finder");
  });

  // On a social network's own site its links are navigation, not the page
  // owner's profiles (github.com/platform, /team…). Served from a stub so the
  // test stays offline.
  const GH = "https://github.com/inspectr-e2e/contacts";
  await env.ctx.route(GH, (r) => r.fulfill({ status: 200, contentType: "text/html", body: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>stub</title></head><body>
    <nav><a href="/platform">Platform</a> <a href="https://github.com/team">Team</a> <a href="/microsoft">microsoft</a> <a href="/microsoft/playwright">playwright</a> <a href="https://github.com/marketplace">Marketplace</a></nav>
    <p>Maintainer: <a href="https://x.com/northwind">@northwind on X</a>, mail <a href="mailto:dev@northwind.example">dev@northwind.example</a></p>
  </body></html>` }));
  try {
    const page = await env.openPage(t, GH);
    await activate(page, "email-finder");
    await clickHud(page, '#ef-tabs [data-tab="social"]', { wait: 250 });
    const socials = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".ef-item .ef-value")).map((v) => v.textContent));
    t.ok(socials.length === 1 && socials[0] === "https://x.com/northwind", `on github.com, GitHub's own links are not listed as profiles (${socials.join(" | ")})`);
    await clickHud(page, '#ef-tabs [data-tab="email"]', { wait: 250 });
    const mails = await drawerEval(page, (slot) => Array.from(slot.querySelectorAll(".ef-item .ef-value")).map((v) => v.textContent));
    t.ok(mails.includes("dev@northwind.example"), `emails are still found on the network's own site (${mails.join(" | ")})`);
    await page.keyboard.press("Escape");
    await sleep(200);
  } finally {
    await env.ctx.unroute(GH);
  }

  await withServer(env, async (srv) => {
    const page = await env.openPage(t, srv.url("empty.html"));
    const hs = await activate(page, "email-finder");
    t.ok(/No email addresses found on this page/.test(hs.drawerText), "empty state when nothing is found");
    await page.keyboard.press("Escape");
  });
}, { timeout: 90000, ignoreLog: ignoreFixtureNoise });
