// Developer tools (group "dev"): API Tester, Cookie Editor, Storage Inspector,
// Layout Tools, Code Injection, JSON Formatter, Page Toggles. Each test drives
// the real UI the way a user would and checks what the user sees, what lands
// on the page, in storage, in downloads and on the clipboard, and that turning
// the tool off leaves the page as it was.
//
//   E2E_BUILD_DIR=<private dir> E2E_OUT=<dir> E2E_ONLY=api-tester,cookie-editor npm run test:e2e
import fs from "node:fs";
import http from "node:http";
import { toolSmoke, activate, hudState, sleep, HOST, clipboardText, assertClean, baselineOf } from "./lib.mjs";

const T = [];
const test = (name, run, extra = {}) => T.push({ name, run, ...extra });
export const TESTS = T;

const S = (sel) => `${HOST} ${sel}`;
const text = (page, sel) => page.locator(S(sel)).first().innerText({ timeout: 4000 }).catch(() => "");
const count = (page, sel) => page.locator(S(sel)).count();
const click = async (page, sel, wait = 250) => { await page.locator(S(sel)).first().click({ timeout: 4000 }); await sleep(wait); };
const fill = async (page, sel, value) => { await page.locator(S(sel)).first().fill(value, { timeout: 4000 }); await sleep(120); };
const shadowEval = (page, fn, arg) => page.evaluate(([src, a]) => {
  const root = document.getElementById("super-webdev-hud-host").shadowRoot;
  return new Function("root", "arg", `return (${src})(root, arg);`)(root, a);
}, [fn.toString(), arg]);
async function waitFor(fn, timeout = 5000, step = 100) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return v;
    await sleep(step);
  }
}
async function download(page, action) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 6000 }).catch(() => null), action()]);
  if (!dl) return null;
  const p = await dl.path();
  return { name: dl.suggestedFilename(), body: p ? fs.readFileSync(p, "utf8") : "" };
}
async function chooseFile(page, action, name, content) {
  const [chooser] = await Promise.all([page.waitForEvent("filechooser", { timeout: 5000 }), action()]);
  await chooser.setFiles({ name, mimeType: "application/json", buffer: Buffer.from(content) });
  await sleep(600);
}
// Drawer text never smaller than 12px.
async function minFontPx(page) {
  return shadowEval(page, (root) => {
    const slot = root.getElementById("drawer-content-slot");
    let min = 99;
    for (const n of slot.querySelectorAll("*")) {
      if (!n.offsetParent && n.tagName !== "OPTION") continue;
      if (!Array.from(n.childNodes).some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
      min = Math.min(min, parseFloat(getComputedStyle(n).fontSize));
    }
    return min;
  });
}

// ---------------------------------------------------------------------------
// API Tester: a local echo server stands in for an API.
// ---------------------------------------------------------------------------
function startEcho() {
  const hits = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      hits.push({ method: req.method, url: req.url });
      if (req.url.startsWith("/status/404")) { res.writeHead(404, { "content-type": "text/plain" }); res.end("nope"); return; }
      if (req.url.startsWith("/html")) { res.writeHead(200, { "content-type": "text/html" }); res.end("<h1 id=pwn onmouseover=alert(1)>hi</h1>"); return; }
      res.writeHead(200, { "content-type": "application/json", "x-echo": "yes" });
      res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body, nested: { list: [1, 2, { deep: "value" }] } }));
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ hits, origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) })));
}

test("api-tester", async (t, env) => {
  const echo = await startEcho();
  try {
    const page = await toolSmoke(t, env, "api-tester", { expectText: /Send/ });
    const base = await baselineOf(page);
    let hs = await activate(page, "api-tester");
    t.ok(hs.drawerTitle === "API Tester", "drawer opens titled API Tester");
    t.ok(/Enter a URL and press/.test(hs.drawerText), "empty state explains how to send a request");

    // URL with a query fills the Params tab.
    await fill(page, "#at-url", `${echo.origin}/items?limit=10&q=a%20b`);
    const params = await shadowEval(page, (root) => Array.from(root.querySelectorAll('#at-params [data-kv="k"]')).map((i) => i.value).filter(Boolean));
    t.ok(params.join() === "limit,q", `params tab mirrors the URL query (${params.join()})`);
    // Editing a param rewrites the URL.
    await page.locator(S('#at-params [data-kv="v"]')).first().fill("25");
    await sleep(150);
    const url1 = await page.locator(S("#at-url")).inputValue();
    t.ok(/limit=25/.test(url1) && /q=a%20b/.test(url1), `editing a param updates the URL (${url1})`);

    // Headers + JSON body, POST.
    await click(page, '#at-req-tabs [data-tab="headers"]');
    await page.locator(S('#at-headers [data-kv="k"]')).first().fill("X-Test");
    await page.locator(S('#at-headers [data-kv="v"]')).first().fill("hello");
    await page.locator(S("#at-method")).selectOption("POST");
    await click(page, '#at-req-tabs [data-tab="body"]');
    await click(page, '#at-body-type [data-tab="json"]');
    await fill(page, "#at-body", '{"a": 1,');
    t.ok(/Line 1, column/.test(await text(page, "#at-body-status")), "invalid JSON body shows line and column");
    await fill(page, "#at-body", '{"a": 1, "who": "<b>me</b>"}');
    t.ok((await text(page, "#at-body-status")) === "", "valid JSON body clears the error");
    await click(page, "#at-send");
    await waitFor(async () => (await count(page, "#at-status")) > 0, 8000);
    const status = await text(page, "#at-status");
    t.ok(/^200/.test(status), `POST shows status 200 (${status})`);
    t.ok(/\d+ ms/.test(await text(page, "#at-time")) && /B|KB/.test(await text(page, "#at-size")), "shows timing and size");
    const hit = echo.hits[echo.hits.length - 1];
    t.ok(hit && hit.method === "POST" && /limit=25/.test(hit.url), `the server received the POST with the query (${hit && hit.method} ${hit && hit.url})`);
    const treeText = await text(page, "#at-res-tree");
    t.ok(/"X-Test"|x-test/.test(treeText) && /hello/.test(treeText), "echoed custom header shows in the JSON tree");
    t.ok(/application\/json/.test(treeText), "JSON body sent with Content-Type: application/json");
    t.ok(/\\"who\\"|who/.test(treeText) && (await count(page, "#at-res-tree b")) === 0, "page-supplied strings render as text, not markup");
    await t.shot(page, "response");

    // Tree: clicking a key copies its JSONPath.
    await page.locator(S('#at-res-tree .jt-key[data-path="$.nested.list"]')).first().click();
    await sleep(250);
    t.ok((await clipboardText(page)) === "$.nested.list", "clicking a key copies its JSONPath");

    // Response headers tab.
    await click(page, '#at-res-tabs [data-tab="headers"]');
    t.ok(/x-echo\s+yes/.test(await text(page, "#at-res-headers")), "response headers are listed");

    // Copy as cURL / fetch.
    await click(page, "#at-copy-curl");
    const curl = await clipboardText(page);
    t.ok(/^curl -X POST '/.test(curl) && /-H 'X-Test: hello'/.test(curl) && /--data-raw '\{"a": 1, "who": "<b>me<\/b>"\}'/.test(curl), `Copy as cURL (${curl.split("\n")[0]})`);
    await click(page, "#at-copy-fetch");
    const fetchCode = await clipboardText(page);
    t.ok(/await fetch\(".*\/items\?limit=25/.test(fetchCode) && /"method": "POST"/.test(fetchCode) && /"X-Test": "hello"/.test(fetchCode), "Copy as fetch");

    // History in chrome.storage.local.
    let st = await env.storage("apiTesterHistory");
    t.ok(Array.isArray(st.apiTesterHistory) && st.apiTesterHistory.length === 1 && st.apiTesterHistory[0].req.method === "POST", "request saved in history");

    // 404 and a network error.
    await page.locator(S("#at-method")).selectOption("GET");
    await fill(page, "#at-url", `${echo.origin}/status/404`);
    await page.locator(S("#at-url")).press("Enter");
    await waitFor(async () => /404/.test(await text(page, "#at-status")), 6000);
    t.ok(/^404/.test(await text(page, "#at-status")), "404 status shown");
    t.ok((await text(page, "#at-res-raw")) === "nope", "plain-text body shown raw");
    await fill(page, "#at-url", "http://127.0.0.1:1/never");
    await page.locator(S("#at-url")).press("Control+Enter");
    await waitFor(async () => (await count(page, "#at-error")) > 0, 8000);
    t.ok(/Network error/.test(await text(page, "#at-error")), "network failure shows a clear error");
    await fill(page, "#at-url", "ftp://example.com/x");
    await click(page, "#at-send");
    t.ok(/Only http/.test(await text(page, "#at-error")), "non-http URLs are refused");
    // HTML responses show as text.
    await fill(page, "#at-url", `${echo.origin}/html`);
    await click(page, "#at-send");
    await waitFor(async () => (await count(page, "#at-res-raw")) > 0, 6000);
    t.ok(/<h1 id=pwn/.test(await text(page, "#at-res-raw")) && (await count(page, "#pwn")) === 0, "HTML response rendered as escaped text");

    st = await env.storage("apiTesterHistory");
    t.ok(st.apiTesterHistory.length === 4, `history keeps each request (${st.apiTesterHistory.length})`);

    // A script on the page cannot send requests through the tool.
    const before = echo.hits.length;
    await fill(page, "#at-url", `${echo.origin}/from-page-script`);
    await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.getElementById("at-send").click());
    await sleep(800);
    t.ok(echo.hits.length === before, "synthetic clicks from page scripts don't send requests");

    // Reload from history.
    await page.locator(S(".at-hist")).last().click();
    await sleep(300);
    t.ok((await page.locator(S("#at-method")).inputValue()) === "POST" && /limit=25/.test(await page.locator(S("#at-url")).inputValue()), "clicking a history entry loads that request");
    t.ok((await minFontPx(page)) >= 12, "drawer text is at least 12px");
    await t.shot(page, "history");

    await page.keyboard.press("Escape");
    await sleep(300);
    await assertClean(t, page, base, "after closing API Tester");
    // The draft survives closing the tool.
    hs = await activate(page, "api-tester");
    t.ok(/limit=25/.test(await page.locator(S("#at-url")).inputValue()), "the request draft is kept when the tool reopens");
    await page.keyboard.press("Escape");
  } finally {
    await echo.close();
  }
}, { timeout: 120000 });

// ---------------------------------------------------------------------------
// Cookie Editor
// ---------------------------------------------------------------------------
async function grantViaPermissionPage(t, env, page) {
  const newTab = env.ctx.waitForEvent("page", { timeout: 6000 }).catch(() => null);
  await click(page, "#perm-gate-allow", 300);
  const p = await newTab;
  if (!p) return false;
  t.pages.push(p);
  await p.waitForLoadState("load");
  await p.locator("#perm-allow").click();
  await sleep(1500);
  return true;
}

test("cookie-editor", async (t, env) => {
  await env.sw.evaluate(() => chrome.permissions.remove({ permissions: ["cookies"] }));
  try {
    const page = await env.openPage(t, env.url("index.html"));
    await page.evaluate(() => {
      document.cookie = "session=abc123; path=/";
      document.cookie = "prefs=%7B%22lang%22%3A%22en%22%7D; path=/";
      document.cookie = "xss=<b>bold</b>; path=/";
      document.cookie = "jwt=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSIsImV4cCI6NDEwMjQ0NDgwMH0.c2lnbmF0dXJl; path=/";
    });
    const base = await baselineOf(page);
    let hs = await activate(page, "cookie-editor");
    t.ok(hs.drawerTitle === "Cookie Editor" && /needs your OK/.test(hs.drawerText) && (await count(page, "#perm-gate-allow")) === 1, "without the permission, a clear Allow access panel is shown");
    await t.shot(page, "permission-gate");
    const granted = await grantViaPermissionPage(t, env, page);
    t.ok(granted, "Allow access opens the permission page");
    await page.bringToFront();
    await waitFor(async () => (await count(page, "#ce-list")) > 0, 6000);
    hs = await hudState(page);
    t.ok(hs.activeBtns.join() === "cookie-editor" && (await count(page, "#ce-list")) === 1, "after allowing, the tool restarts with the cookie list");

    const names = await page.locator(S(".ce-item")).evaluateAll((els) => els.map((e) => e.dataset.name));
    t.ok(["session", "prefs", "xss", "jwt"].every((n) => names.includes(n)), `lists the page's cookies (${names.join(",")})`);
    t.ok((await count(page, "#ce-list b")) === 0 && /<b>bold<\/b>/.test(await text(page, '.ce-item[data-name="xss"]')), "cookie values render as text");
    t.ok(/JWT/.test(await text(page, '.ce-item[data-name="jwt"]')), "JWT cookies are recognised");

    // HttpOnly cookies are masked until revealed.
    await env.sw.evaluate((u) => chrome.cookies.set({ url: u, name: "secret", value: "top-secret-value", httpOnly: true }), env.url("/"));
    await click(page, "#ce-refresh", 600);
    const secretRow = await text(page, '.ce-item[data-name="secret"]');
    t.ok(/HttpOnly/.test(secretRow) && !/top-secret-value/.test(await shadowEval(page, (root) => root.getElementById("ce-list").innerHTML)), "HttpOnly values are hidden by default");
    await page.locator(S("#ce-reveal")).check();
    await sleep(200);
    t.ok(/top-secret-value/.test(await text(page, '.ce-item[data-name="secret"]')), "Show HttpOnly values reveals them");

    // Search.
    await fill(page, "#ce-search", "sess");
    t.ok((await count(page, ".ce-item")) === 1, "search filters the list");
    await fill(page, "#ce-search", "");

    // Edit a value.
    await click(page, '.ce-item[data-name="session"] .dv-item-head');
    await fill(page, '.ce-item[data-name="session"] [data-f="value"]', "edited-42");
    await click(page, '.ce-item[data-name="session"] [data-act="save"]', 700);
    t.ok(/session=edited-42/.test(await page.evaluate(() => document.cookie)), "saving an edit updates the page's cookie");

    // Decoded JWT in the editor.
    await click(page, '.ce-item[data-name="jwt"] .dv-item-head');
    t.ok(/Decoded JWT/.test(await text(page, '.ce-item[data-name="jwt"]')) && /Ada/.test(await text(page, '.ce-item[data-name="jwt"]')), "JWT payload is decoded in the editor");
    await t.shot(page, "editor");

    // Add a cookie with attributes.
    await click(page, "#ce-add");
    await fill(page, '#ce-new [data-f="name"]', "added");
    await fill(page, '#ce-new [data-f="value"]', "v1");
    await page.locator(S('#ce-new [data-f="sameSite"]')).selectOption("strict");
    await click(page, '#ce-new [data-act="save"]', 800);
    t.ok(/(^|; )added=v1/.test(await page.evaluate(() => document.cookie)), "adding a cookie sets it on the page");
    const added = await env.sw.evaluate((u) => chrome.cookies.get({ url: u, name: "added" }), env.url("/"));
    t.ok(added && added.sameSite === "strict" && !added.session, `new cookie keeps SameSite=Strict and an expiry (${added && added.sameSite})`);

    // Secure on http is refused with a reason.
    await click(page, "#ce-add");
    await fill(page, '#ce-new [data-f="name"]', "bad");
    await page.locator(S('#ce-new [data-f="sameSite"]')).selectOption("no_restriction");
    await click(page, '#ce-new [data-act="save"]', 600);
    const err = await text(page, "#ce-new .dv-status");
    t.ok(/Secure|https|SameSite/i.test(err) || /(^|; )bad=/.test(await page.evaluate(() => document.cookie)), `SameSite=None on http explains or succeeds on localhost (${err.slice(0, 80)})`);
    await page.evaluate(() => { document.cookie = "bad=; max-age=0; path=/"; });

    // Export.
    const dl = await download(page, () => click(page, "#ce-export", 100));
    t.ok(dl && /^cookies-127\.0\.0\.1\.json$/.test(dl.name), `Export downloads cookies-<host>.json (${dl && dl.name})`);
    let exported = [];
    try { exported = JSON.parse(dl.body); } catch (e) {}
    t.ok(exported.some((c) => c.name === "added" && c.value === "v1"), "export contains the cookies");

    // Delete one, then delete all (two clicks), then import back.
    await click(page, "#ce-refresh", 500);
    await click(page, '.ce-item[data-name="prefs"] .dv-item-head');
    await click(page, '.ce-item[data-name="prefs"] [data-act="delete"]', 700);
    t.ok(!/prefs=/.test(await page.evaluate(() => document.cookie)), "Delete removes the cookie");
    await click(page, "#ce-delete-all", 150);
    t.ok(/Delete all \d+\?/.test(await text(page, "#ce-delete-all")), "Delete all asks for a second click");
    await click(page, "#ce-delete-all", 900);
    t.ok((await page.evaluate(() => document.cookie)) === "" && (await count(page, "#ce-empty")) === 1, "Delete all clears the site's cookies and shows the empty state");
    await chooseFile(page, () => click(page, "#ce-import", 0), "cookies.json", JSON.stringify(exported));
    await waitFor(async () => (await count(page, ".ce-item")) > 0, 4000);
    t.ok(/added=v1/.test(await page.evaluate(() => document.cookie)) && /session=edited-42/.test(await page.evaluate(() => document.cookie)), "Import restores cookies from the exported JSON");
    t.ok((await minFontPx(page)) >= 12, "drawer text is at least 12px");
    await t.shot(page, "after-import");

    await page.keyboard.press("Escape");
    await sleep(300);
    await assertClean(t, page, base, "after closing Cookie Editor");
  } finally {
    await env.sw.evaluate(async (u) => {
      if (chrome.cookies) for (const c of await chrome.cookies.getAll({ url: u })) await chrome.cookies.remove({ url: u, name: c.name });
      await chrome.permissions.remove({ permissions: ["cookies"] });
    }, env.url("/")).catch(() => {});
  }
}, { timeout: 120000 });

// ---------------------------------------------------------------------------
// Storage Inspector
// ---------------------------------------------------------------------------
test("storage-inspector", async (t, env) => {
  await toolSmoke(t, env, "storage-inspector", { expectText: /Local/ });
  const page = await env.openPage(t, env.url("dev/storage-inspector-page.html"));
  await page.waitForFunction(() => document.getElementById("ready").textContent === "ready", null, { timeout: 6000 });
  const base = await baselineOf(page);
  await activate(page, "storage-inspector");
  t.ok(/Local\s*3/.test(await text(page, "#si-tabs")) && /Session\s*2/.test(await text(page, "#si-tabs")), "tabs count localStorage and sessionStorage entries");
  const keys = await page.locator(S(".si-item")).evaluateAll((els) => els.map((e) => e.dataset.key));
  t.ok(keys.includes("theme") && keys.includes("user"), `lists localStorage keys (${keys.length})`);
  t.ok((await count(page, "#si-list img")) === 0 && (await page.evaluate(() => window.__pwned)) === undefined, "hostile keys and values render as text");
  t.ok(/\{…\}/.test(await text(page, '.si-item[data-key="user"]')), "JSON values are flagged");

  await fill(page, "#si-search", "ada");
  t.ok((await count(page, ".si-item")) === 1, "search matches values");
  await fill(page, "#si-search", "");

  // Edit JSON value (pretty printed in the editor, saved compact).
  await click(page, '.si-item[data-key="user"] .dv-item-head');
  const pretty = await page.locator(S("#si-edit-value")).inputValue();
  t.ok(/\n  "name": "Ada"/.test(pretty), "JSON values open pretty-printed");
  await page.locator(S("#si-edit-value")).fill(pretty.replace('"Ada"', '"Grace"'));
  await click(page, '.si-item[data-key="user"] [data-act="save"]', 300);
  const user = await page.evaluate(() => localStorage.getItem("user"));
  t.ok(user === '{"id":7,"name":"Grace","roles":["admin","dev"],"prefs":{"lang":"en"}}', `saved back to localStorage, compact (${user})`);
  await click(page, '.si-item[data-key="user"] [data-act="tree"]');
  t.ok(/Grace/.test(await text(page, '.si-item[data-key="user"] .jt')), "JSON value can be explored as a tree");
  await t.shot(page, "local");

  // Add and delete.
  await click(page, "#si-add");
  await fill(page, "#si-new-key", "fresh");
  await fill(page, "#si-new-value", "new value");
  await click(page, "#si-new-save", 300);
  t.ok((await page.evaluate(() => localStorage.getItem("fresh"))) === "new value", "+ Add creates an entry");
  await click(page, '.si-item[data-key="theme"] .dv-item-head');
  await click(page, '.si-item[data-key="theme"] [data-act="delete"]', 300);
  t.ok((await page.evaluate(() => localStorage.getItem("theme"))) === null && (await count(page, '.si-item[data-key="theme"]')) === 0, "Delete removes the entry");

  // Export.
  const dl = await download(page, () => click(page, "#si-export", 100));
  t.ok(dl && dl.name === "localStorage-127.0.0.1.json" && JSON.parse(dl.body).fresh === "new value", `Export downloads the entries as JSON (${dl && dl.name})`);

  // Changes the page makes show up.
  await page.evaluate(() => localStorage.setItem("from-page", "1"));
  await waitFor(async () => (await count(page, '.si-item[data-key="from-page"]')) === 1, 4000);
  t.ok((await count(page, '.si-item[data-key="from-page"]')) === 1, "entries written by the page appear automatically");

  // Session storage + clear with confirmation.
  await click(page, '#si-tabs [data-tab="session"]');
  const skeys = await page.locator(S(".si-item")).evaluateAll((els) => els.map((e) => e.dataset.key));
  t.ok(skeys.join() === "cart,step", `Session tab lists sessionStorage (${skeys.join()})`);
  await click(page, "#si-clear", 100);
  t.ok(/Clear 2\?/.test(await text(page, "#si-clear")), "Clear all asks for confirmation");
  await click(page, "#si-clear", 300);
  t.ok((await page.evaluate(() => sessionStorage.length)) === 0 && /empty/.test(await text(page, "#si-list")), "Clear all empties sessionStorage and shows the empty state");

  // IndexedDB.
  await click(page, '#si-tabs [data-tab="idb"]', 800);
  await waitFor(async () => (await count(page, ".si-store")) >= 2, 5000);
  t.ok(/60 records/.test(await text(page, '.si-store[data-store="products"]')) && /0 records/.test(await text(page, '.si-store[data-store="empty"]')), "IndexedDB stores listed with record counts");
  t.ok(/keyPath id/.test(await text(page, '.si-store[data-store="products"]')), "key path shown");
  await click(page, '.si-store[data-store="products"] .dv-item-head', 800);
  const recs = await text(page, '.si-store[data-store="products"]');
  t.ok(/First 50 of 60/.test(recs) && /by_name/.test(recs), "previewing a store shows the first 50 records and its indexes");
  t.ok((await count(page, '.si-store[data-store="products"] .jt script')) === 0 && /\$date/.test(await shadowEval(page, (root) => { const tree = root.querySelector('.si-store[data-store="products"] .jt'); for (let i = 0; i < 3; i++) { const b = tree.querySelector('.jt-tog[aria-expanded="false"]'); if (b) b.click(); } return tree.innerText; })), "records render as text, Dates readable");
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => `${d.name}@${d.version}`).join());
  t.ok(dbs === "shop@2", `inspecting never creates or upgrades databases (${dbs})`);
  t.ok((await minFontPx(page)) >= 12, "drawer text is at least 12px");
  await t.shot(page, "indexeddb");

  await page.keyboard.press("Escape");
  await sleep(300);
  await assertClean(t, page, base, "after closing Storage Inspector");
}, { timeout: 120000 });

// ---------------------------------------------------------------------------
// Layout Tools
// ---------------------------------------------------------------------------
test("layout-tools", async (t, env) => {
  await toolSmoke(t, env, "layout-tools", { expectText: /Box model on hover/ });
  const page = await env.openPage(t, env.url("dev/layout-tools-page.html"));
  const base = await baselineOf(page);
  const htmlBefore = await page.evaluate(() => document.body.innerHTML);
  await activate(page, "layout-tools");
  t.ok(/Flex\s*2/.test(await text(page, "#lt-tabs")) && /Grid\s*1/.test(await text(page, "#lt-tabs")), `lists flex and grid containers (${(await text(page, "#lt-tabs")).replace(/\s+/g, " ")})`);

  // Box model on hover.
  const box = await page.locator("#boxed").boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20, { steps: 3 });
  await sleep(250);
  const ring = await shadowEval(page, (root) => {
    const m = root.querySelector(".lt-margin"), p = root.querySelector(".lt-padding"), c = root.querySelector(".lt-content"), card = root.querySelector(".lt-card");
    return m && { margin: m.style.borderWidth, padding: p.style.borderWidth, content: [parseFloat(c.style.width), parseFloat(c.style.height)], card: card.innerText };
  });
  t.ok(ring && ring.margin === "20px 30px 10px 15px" && ring.padding === "12px 16px", `hover draws margin and padding rings (${ring && ring.margin} / ${ring && ring.padding})`);
  t.ok(ring && ring.content[0] === 200 && ring.content[1] === 50 && /content 200 × 50/.test(ring.card) && /margin\s+20 30 10 15/.test(ring.card), "box model label shows sizes");
  await t.shot(page, "box-model");

  // Flex overlays (keyboard F).
  await page.mouse.move(5, 700);
  await page.keyboard.press("f");
  await sleep(300);
  const flex = await shadowEval(page, (root) => ({ tags: Array.from(root.querySelectorAll(".lt-flex-tag")).map((n) => n.textContent), gaps: root.querySelectorAll(".lt-gap").length }));
  t.ok(flex.tags.includes("flex →") && flex.tags.includes("flex ↓"), `flex overlays label direction (${flex.tags.join(", ")})`);
  t.ok(flex.gaps >= 3, `flex gaps are drawn (${flex.gaps})`);
  t.ok((await page.locator(S("#lt-opt-flex")).getAttribute("aria-checked")) === "true", "F flips the Flex overlays switch");

  // Grid overlays.
  await click(page, "#lt-opt-grid");
  const grid = await shadowEval(page, (root) => ({
    tag: (root.querySelector(".lt-grid-tag") || {}).textContent,
    cols: Array.from(root.querySelectorAll(".lt-num-col")).map((n) => n.textContent),
    areas: Array.from(root.querySelectorAll(".lt-area")).map((n) => [n.textContent, Math.round(parseFloat(n.style.width))]),
  }));
  t.ok(grid.tag === "grid 3×2", `grid overlay labels tracks (${grid.tag})`);
  t.ok(grid.cols.join() === "1,2,3,4", `column line numbers (${grid.cols.join()})`);
  const areaNames = grid.areas.map((a) => a[0]).sort().join();
  t.ok(areaNames === "aside,header,main,nav" && grid.areas.find((a) => a[0] === "header")[1] === 600, `named areas drawn with the right span (${JSON.stringify(grid.areas)})`);
  const gl = await page.locator("#grid-layout").boundingBox();
  const firstLine = await shadowEval(page, (root) => parseFloat(root.querySelector(".lt-line").style.left));
  t.ok(Math.abs(firstLine + 0.5 - gl.x) < 1.5, `first grid line sits on the grid's edge (${firstLine} vs ${gl.x})`);
  await t.shot(page, "overlays");

  // Overlays follow scrolling.
  const before = await shadowEval(page, (root) => parseFloat(root.querySelector(".lt-grid-tag").style.top));
  await page.evaluate(() => window.scrollBy(0, 100));
  await sleep(400);
  const after = await shadowEval(page, (root) => parseFloat(root.querySelector(".lt-grid-tag").style.top));
  t.ok(Math.abs(before - after - 100) < 3, `overlays follow the page on scroll (${before} -> ${after})`);

  // Drawer details for the grid container.
  await click(page, '#lt-tabs [data-tab="grid"]');
  await click(page, ".lt-item .dv-item-head", 300);
  const details = await text(page, ".lt-item");
  t.ok(/grid-template-areas/.test(details) && /"header header header"/.test(details) && /150px 310px 100px/.test(details), "grid details show areas and resolved tracks");
  await click(page, '.lt-item button:has-text("Copy selector")');
  t.ok((await clipboardText(page)) === "#grid-layout", "Copy selector copies a unique selector");
  // Per-container overlay without the global switch.
  await click(page, "#lt-opt-grid");
  t.ok((await count(page, ".lt-grid-tag")) === 0, "Grid switch off hides grid overlays");
  await click(page, ".lt-item .lt-pin");
  t.ok((await count(page, ".lt-grid-tag")) === 1, "a single container's overlay can be shown on its own");
  t.ok((await minFontPx(page)) >= 12, "drawer text is at least 12px");

  await page.keyboard.press("Escape");
  await sleep(300);
  t.ok((await count(page, ".lt-layer, .lt-box-layer")) === 0, "overlay layers removed on close");
  t.ok((await page.evaluate(() => document.body.innerHTML)) === htmlBefore, "page DOM untouched");
  await assertClean(t, page, base, "after closing Layout Tools");
}, { timeout: 120000 });

// ---------------------------------------------------------------------------
// Code Injection
// ---------------------------------------------------------------------------
test("code-injection", async (t, env) => {
  await toolSmoke(t, env, "code-injection", { expectText: /No snippets for 127\.0\.0\.1 yet/ });
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  await activate(page, "code-injection");
  const outline = () => page.evaluate(() => getComputedStyle(document.body).outlineColor + " " + getComputedStyle(document.body).outlineWidth);

  // Live CSS preview, then Cancel restores.
  await click(page, "#ci-new-css");
  await fill(page, "#ci-code", "body { outline: 7px solid rgb(1, 2, 3) }");
  t.ok((await outline()) === "rgb(1, 2, 3) 7px", "CSS previews on the page as you type");
  await click(page, "#ci-cancel");
  t.ok((await outline()) !== "rgb(1, 2, 3) 7px" && (await page.locator("style[data-inspectr-snippet]").count()) === 0, "Cancel removes the preview");

  // Save a CSS snippet.
  await click(page, "#ci-new-css");
  await fill(page, "#ci-name", "Outline body");
  await fill(page, "#ci-code", "body { outline: 7px solid rgb(1, 2, 3) }");
  await page.locator(S("#ci-code")).press("Control+s");
  await sleep(400);
  t.ok((await count(page, ".ci-item")) === 1 && /Outline body/.test(await text(page, ".ci-item")), "saved snippet is listed");
  const st = await env.storage("codeInjection");
  const sn = st.codeInjection && st.codeInjection.snippets;
  t.ok(sn && sn.length === 1 && sn[0].scope === "127.0.0.1" && sn[0].enabled && sn[0].type === "css", "snippet stored in chrome.storage.local for this host");

  // HTML snippet: inserted inert.
  await click(page, "#ci-new-html");
  await fill(page, "#ci-name", "Banner");
  await fill(page, "#ci-code", '<div id="ci-banner" onclick="window.__clicked=1">Staging<img src="/img/logo.svg" onerror="window.__ran=1"><script>window.__ran=1<\/script><a id="ci-link" href="javascript:window.__ran=1">l</a></div>');
  await click(page, "#ci-save", 500);
  const html = await page.evaluate(() => {
    const b = document.getElementById("ci-banner");
    return b && { text: b.textContent, onclick: b.hasAttribute("onclick"), scripts: b.querySelectorAll("script").length, href: document.getElementById("ci-link").getAttribute("href"), imgOnerror: b.querySelector("img").hasAttribute("onerror"), ran: window.__ran };
  });
  t.ok(html && /Staging/.test(html.text), "HTML snippet is inserted into the page");
  t.ok(html && !html.onclick && !html.scripts && html.href === null && !html.imgOnerror && html.ran === undefined, "scripts, event handlers and javascript: links are stripped");
  await t.shot(page, "list");

  // Applied automatically on the next load, before the tool is opened.
  await page.reload({ waitUntil: "load" });
  await waitFor(() => page.evaluate(() => !!document.getElementById("ci-banner")), 4000);
  t.ok((await outline()) === "rgb(1, 2, 3) 7px" && (await page.evaluate(() => !!document.getElementById("ci-banner"))), "snippets apply automatically on page load");

  // Toggle off / on from the list.
  await env.openSidebar(page);
  await activate(page, "code-injection");
  await click(page, '.ci-item:has-text("Outline body") .ci-toggle', 400);
  t.ok((await outline()) !== "rgb(1, 2, 3) 7px", "switching a snippet off removes it from the page");
  await click(page, '.ci-item:has-text("Outline body") .ci-toggle', 400);
  t.ok((await outline()) === "rgb(1, 2, 3) 7px", "switching it back on re-applies it");

  // Another tab of the same site follows.
  const other = await env.openPage(t, env.url("other.html"), { hud: false });
  await waitFor(() => other.evaluate(() => getComputedStyle(document.body).outlineWidth === "7px"), 4000);
  t.ok((await other.evaluate(() => getComputedStyle(document.body).outlineWidth)) === "7px", "snippets apply on other pages of the same site");
  await other.close();

  // JS snippets: permission card.
  await click(page, "#ci-new-js");
  await waitFor(async () => (await count(page, "#ci-allow-js, #ci-open-ext, #ci-js-status .dv-badge.ok")) > 0, 4000);
  t.ok((await count(page, "#ci-allow-js")) === 1 && /need permission/.test(await text(page, "#ci-js-status")), "JS editor explains the user-scripts permission and offers Allow");
  await t.shot(page, "js-permission");
  await click(page, "#ci-cancel");

  // A script on the page cannot create snippets through the drawer.
  await click(page, "#ci-new-css");
  await fill(page, "#ci-code", "body { color: red }");
  await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.getElementById("ci-save").click());
  await sleep(300);
  t.ok(((await env.storage("codeInjection")).codeInjection.snippets.length === 2), "synthetic clicks from page scripts can't save snippets");
  await click(page, "#ci-cancel");

  // Other sites view + scope.
  await click(page, '#ci-views [data-tab="all"]');
  t.ok((await count(page, ".ci-item")) === 2, "All sites view lists every snippet");

  // Export.
  const dl = await download(page, () => click(page, "#ci-export", 100));
  t.ok(dl && dl.name === "inspectr-snippets.json" && JSON.parse(dl.body).snippets.length === 2, "Export saves every snippet as JSON");

  // Delete (two clicks) removes from the page.
  for (const name of ["Outline body", "Banner"]) {
    await click(page, `.ci-item:has-text("${name}") .ci-delete`, 100);
    await click(page, `.ci-item:has-text("${name}") .ci-delete`, 400);
  }
  t.ok((await count(page, ".ci-item")) === 0 && (await page.evaluate(() => !document.getElementById("ci-banner") && getComputedStyle(document.body).outlineWidth !== "7px")), "deleting snippets removes them from the page");

  // Import brings them back.
  await chooseFile(page, () => click(page, "#ci-import", 0), "snippets.json", dl.body);
  t.ok((await count(page, ".ci-item")) === 2 && (await outline()) === "rgb(1, 2, 3) 7px", "Import restores snippets and applies them");
  for (const name of ["Outline body", "Banner"]) {
    await click(page, `.ci-item:has-text("${name}") .ci-delete`, 100);
    await click(page, `.ci-item:has-text("${name}") .ci-delete`, 400);
  }
  t.ok((await minFontPx(page)) >= 12, "drawer text is at least 12px");

  await page.keyboard.press("Escape");
  await sleep(300);
  await assertClean(t, page, base, "after closing Code Injection");
}, { timeout: 120000 });

// ---------------------------------------------------------------------------
// JSON Formatter
// ---------------------------------------------------------------------------
test("json-formatter", async (t, env) => {
  const page = await toolSmoke(t, env, "json-formatter", { expectText: /Paste JSON above/ });
  const base = await baselineOf(page);
  await activate(page, "json-formatter");
  t.ok(await page.locator(S("#jf-use-page")).isDisabled(), "“Use this page” is off on a normal HTML page");

  await fill(page, "#jf-input", '{\n  "a": 1,\n  "b": [1, 2,]\n}');
  await sleep(350);
  const err = await text(page, "#jf-status");
  t.ok(/^Line 3, column 14/.test(err) && /\^/.test(err), `invalid JSON reports line and column with a caret (${err.split("\n")[0]})`);
  await click(page, "#jf-format");
  t.ok(/^Line 3/.test(await text(page, "#jf-status")), "Format refuses invalid JSON and keeps the error");

  await fill(page, "#jf-input", '{"z":1,"a":{"y":[1,2,{"k":"<img src=x onerror=alert(1)>"}],"x":null},"weird key":true}');
  await page.locator(S("#jf-input")).press("Control+Enter");
  await sleep(200);
  const formatted = await page.locator(S("#jf-input")).inputValue();
  t.ok(formatted.startsWith('{\n  "z": 1,\n  "a": {'), "Ctrl+Enter formats with 2 spaces");
  t.ok(/Valid JSON · object with 3 keys/.test(await text(page, "#jf-status")), "status summarises valid JSON");
  t.ok((await count(page, "#jf-tree img")) === 0, "string values render as text");
  await page.locator(S("#jf-sort")).check();
  await click(page, "#jf-format");
  t.ok((await page.locator(S("#jf-input")).inputValue()).startsWith('{\n  "a": {\n    "x": null'), "Sort keys orders keys recursively");
  await click(page, "#jf-minify");
  t.ok((await page.locator(S("#jf-input")).inputValue()) === '{"a":{"x":null,"y":[1,2,{"k":"<img src=x onerror=alert(1)>"}]},"weird key":true,"z":1}', "Minify");

  // Tree + JSONPath.
  await page.locator(S('#jf-tree .jt-key[data-path="$[\'weird key\']"]')).click();
  await sleep(200);
  t.ok((await clipboardText(page)) === "$['weird key']", "JSONPath for keys with spaces uses bracket notation");
  await click(page, "#jf-expand");
  await page.locator(S('#jf-tree .jt-key[data-path="$.a.y[2].k"]')).click();
  await sleep(200);
  t.ok((await clipboardText(page)) === "$.a.y[2].k", "nested JSONPath copied");
  await fill(page, "#jf-filter", "onerror");
  await sleep(300);
  t.ok((await count(page, "#jf-tree .jt-hit")) >= 1 && (await count(page, '#jf-tree [data-path="$.z"]')) === 0, "filter keeps only matching branches and highlights hits");
  await t.shot(page, "tree");

  // CSV / YAML.
  await page.locator(S("#jf-sort")).uncheck();
  await fill(page, "#jf-input", '[{"id":1,"name":"A, B","meta":{"x":1}},{"id":2,"name":"say \\"hi\\""}]');
  await sleep(350);
  await click(page, '[data-tab="csv"]');
  t.ok((await text(page, "#jf-csv")).replace(/\r\n/g, "\n") === 'id,name,meta.x\n1,"A, B",1\n2,"say ""hi""",', `CSV flattens and quotes (${JSON.stringify(await text(page, "#jf-csv"))})`);
  await click(page, '[data-tab="yaml"]');
  const yaml = await text(page, "#jf-yaml");
  t.ok(/^- id: 1\n  name: "A, B"\n  meta:\n    x: 1\n- id: 2/.test(yaml), `YAML output (${JSON.stringify(yaml.slice(0, 60))})`);
  const dl = await download(page, () => click(page, "#jf-save-yaml", 100));
  t.ok(dl && dl.name === "data.yaml" && dl.body === yaml, "YAML can be saved");
  await click(page, "#jf-copy-yaml");
  t.ok((await clipboardText(page)) === yaml, "YAML can be copied");
  t.ok((await minFontPx(page)) >= 12, "drawer text is at least 12px");
  await page.keyboard.press("Escape");
  await sleep(300);
  await assertClean(t, page, base, "after closing JSON Formatter");

  // A raw JSON page loads itself.
  const jp = await env.openPage(t, env.url("dev/json-formatter-data.json"));
  await activate(jp, "json-formatter");
  const loaded = await jp.locator(S("#jf-input")).inputValue();
  t.ok(/^\{\n  "name": "inspectr"/.test(loaded) && !(await jp.locator(S("#jf-use-page")).isDisabled()), "on a raw JSON page the tool loads and formats it");
  t.ok(/This page is JSON/.test((await hudState(jp)).drawerText) || (await hudState(jp)).drawerVisible, "drawer open on the JSON page");
  await t.shot(jp, "json-page");
  await jp.keyboard.press("Escape");
}, { timeout: 120000 });

// ---------------------------------------------------------------------------
// Page Toggles
// ---------------------------------------------------------------------------
async function pageSnapshot(page) {
  return page.evaluate(() => {
    const clone = document.documentElement.cloneNode(true);
    const host = clone.querySelector("#super-webdev-hud-host");
    if (host) host.remove();
    const cs = (id, props) => { const s = getComputedStyle(document.getElementById(id)); return props.map((p) => s[p]).join("|"); };
    return JSON.stringify({
      html: clone.outerHTML,
      sheets: Array.from(document.styleSheets).map((s) => s.disabled).join(),
      body: cs("styled", ["color", "fontWeight"]) + cs("hero", ["backgroundImage"]),
      imgs: ["img-alt", "img-noalt"].map((id) => cs(id, ["visibility", "outlineStyle"])).join(),
      hidden: ["hidden-class", "hidden-attr", "hidden-inline", "invisible"].map((id) => cs(id, ["display", "visibility"])).join(),
      motion: cs("spinner", ["animationDuration"]) + window.__anim.playState,
      fixed: cs("fixed-bar", ["visibility"]) + cs("sticky", ["visibility"]),
      font: getComputedStyle(document.body).fontFamily,
    });
  });
}

test("page-toggles", async (t, env) => {
  await toolSmoke(t, env, "page-toggles", { expectText: /Disable all CSS/ });
  const page = await env.openPage(t, env.url("dev/page-toggles-page.html"));
  await sleep(300);
  const base = await baselineOf(page);
  const snap0 = await pageSnapshot(page);
  await activate(page, "page-toggles");
  const ev = (fn) => page.evaluate(fn);

  await click(page, "#pt-fixed");
  t.ok((await ev(() => getComputedStyle(document.getElementById("fixed-bar")).visibility)) === "hidden" && (await ev(() => getComputedStyle(document.getElementById("sticky")).visibility)) === "hidden", "Hide fixed & sticky bars");
  t.ok(/fixed or sticky/.test(await text(page, '[data-note="fixed"]')), "hidden bar count shown");
  await click(page, "#pt-css");
  t.ok(!/Georgia/.test(await ev(() => getComputedStyle(document.body).fontFamily)) && (await ev(() => document.getElementById("styled").hasAttribute("style"))) === false, "Disable all CSS turns off sheets and inline styles");
  t.ok(/2 on/.test(await text(page, "#pt-count")), "counter shows active switches");
  await t.shot(page, "css-off");
  await click(page, "#pt-images");
  t.ok((await ev(() => getComputedStyle(document.getElementById("img-alt")).visibility)) === "hidden", "Disable images hides images");
  await click(page, "#pt-hidden");
  t.ok((await ev(() => ["hidden-class", "hidden-attr", "hidden-inline"].every((id) => getComputedStyle(document.getElementById(id)).display !== "none") && getComputedStyle(document.getElementById("invisible")).visibility === "visible")), "Show hidden elements reveals display:none, [hidden] and visibility:hidden");
  t.ok(/revealed/.test(await text(page, '[data-note="hidden"]')), "reveal count shown");
  await click(page, "#pt-alt");
  const alts = await shadowEval(page, (root) => Array.from(root.querySelectorAll(".dv-alt")).map((n) => n.textContent));
  t.ok(alts.includes("alt: A sunny beach") && alts.includes("Missing alt") && alts.includes('alt="" (decorative)'), `alt text labels (${alts.join(" | ")})`);
  await click(page, "#pt-outline");
  t.ok((await ev(() => getComputedStyle(document.getElementById("hero")).outlineStyle)) === "solid", "Outline all elements");
  await click(page, "#pt-motion");
  t.ok((await ev(() => window.__anim.playState)) === "paused" && parseFloat(await ev(() => getComputedStyle(document.getElementById("spinner")).animationDuration)) < 0.01, "Stop animations pauses CSS and script animations");
  t.ok(/7 on/.test(await text(page, "#pt-count")), "all seven switches on");
  await t.shot(page, "all-on");

  // Turn them off in a different order than they were turned on.
  for (const id of ["css", "fixed", "hidden", "images", "motion", "alt", "outline"]) await click(page, `#pt-${id}`, 120);
  const snap1 = await pageSnapshot(page);
  t.ok(snap1 === snap0, "switching everything off in any order restores the page exactly");
  if (snap1 !== snap0) {
    const a = JSON.parse(snap0), b = JSON.parse(snap1);
    for (const k of Object.keys(a)) if (a[k] !== b[k]) {
      let i = 0; while (a[k][i] === b[k][i]) i++;
      t.note(`diff in ${k}: before …${a[k].slice(Math.max(0, i - 80), i + 80)}… after …${b[k].slice(Math.max(0, i - 80), i + 80)}…`);
    }
  }
  t.ok((await count(page, ".dv-alt")) === 0, "alt labels removed");

  // Number keys on the page.
  await page.mouse.click(600, 300);
  await page.keyboard.press("1");
  await sleep(150);
  t.ok((await page.locator(S("#pt-css")).getAttribute("aria-checked")) === "true" && !/Georgia/.test(await ev(() => getComputedStyle(document.body).fontFamily)), "pressing 1 flips Disable all CSS");
  await page.keyboard.press("3");
  await page.keyboard.press("6");
  await sleep(150);
  await click(page, "#pt-reset");
  t.ok((await pageSnapshot(page)) === snap0 && /0 on/.test(await text(page, "#pt-count")), "Turn all off restores the page");

  // Closing the tool restores too.
  for (const id of ["hidden", "css", "images", "motion"]) await click(page, `#pt-${id}`, 100);
  t.ok((await minFontPx(page)) >= 12, "drawer text is at least 12px");
  await page.keyboard.press("Escape");
  await sleep(300);
  t.ok((await pageSnapshot(page)) === snap0, "closing the tool restores the page exactly");
  t.ok((await ev(() => window.__anim.playState)) === "running", "paused script animations resume");
  await assertClean(t, page, base, "after closing Page Toggles");
}, { timeout: 120000 });

// JavaScript snippets through chrome.userScripts: permission, Chrome's
// "Allow user scripts" switch, registration and running on the next load.
test("code-injection-js", async (t, env) => {
  const resetUs = () => env.sw.evaluate(async () => {
    try { if (chrome.userScripts) { const s = await chrome.userScripts.getScripts(); if (s.length) await chrome.userScripts.unregister({ ids: s.map((x) => x.id) }); } } catch (e) {}
    await chrome.permissions.remove({ permissions: ["userScripts"] });
  }).catch(() => {});
  await resetUs();
  try {
    const page = await env.openPage(t, env.url("index.html"));
    await activate(page, "code-injection");
    await waitFor(async () => (await count(page, "#ci-allow-js")) > 0, 4000);
    // Allow from the card (opens the permission page).
    const newTab = env.ctx.waitForEvent("page", { timeout: 6000 }).catch(() => null);
    await click(page, "#ci-allow-js", 300);
    const permPage = await newTab;
    t.ok(!!permPage && /permissions\.html\?perm=userScripts&tool=code-injection/.test(permPage.url()), "Allow user scripts opens the permission page");
    if (permPage) { t.pages.push(permPage); await permPage.waitForLoadState("load"); await permPage.locator("#perm-allow").click(); await sleep(1500); }
    await page.bringToFront();
    await waitFor(async () => (await count(page, "#ci-open-ext")) > 0, 5000);
    t.ok(/Allow user scripts/.test(await text(page, "#ci-js-status")) && (await count(page, "#ci-open-ext")) === 1, "after the permission, the card explains Chrome's “Allow user scripts” switch");
    await t.shot(page, "needs-toggle");
    // "Open extension details" opens chrome://extensions for Inspectr; flip the switch there.
    const extTab = env.ctx.waitForEvent("page", { timeout: 6000 }).catch(() => null);
    await click(page, "#ci-open-ext", 300);
    const ext = await extTab;
    await waitFor(async () => ext && /^chrome:\/\/extensions\/\?id=/.test(ext.url()), 4000);
    t.ok(!!ext && ext.url() === `chrome://extensions/?id=${env.extId}`, `Open extension details opens Inspectr's details page (${ext && ext.url()})`);
    if (ext) { t.pages.push(ext); await sleep(1200); await ext.locator("#allow-user-scripts").first().click(); await sleep(800); await ext.close(); }
    await page.bringToFront();
    await click(page, "#ci-recheck", 800);
    t.ok(/JS ready/.test(await text(page, "#ci-js-status")), "Check again shows JavaScript snippets are ready");

    // Write a JS snippet and save & reload.
    await click(page, "#ci-new-js");
    await fill(page, "#ci-name", "Mark body");
    await fill(page, "#ci-code", "document.body.dataset.injected = 'yes-' + location.pathname;");
    const reloaded = page.waitForEvent("load", { timeout: 8000 }).catch(() => null);
    await click(page, "#ci-save-reload", 200);
    await reloaded;
    await waitFor(() => page.evaluate(() => document.body.dataset.injected), 5000);
    t.ok((await page.evaluate(() => document.body.dataset.injected)) === "yes-/index.html", "the JS snippet runs on the next page load");
    const regs = await env.sw.evaluate(async () => (await chrome.userScripts.getScripts()).map((s) => `${s.id}|${s.matches.join()}|${s.world}`));
    t.ok(regs.length === 1 && /^inspectr-ci-.*\|\*:\/\/127\.0\.0\.1\/\*\|USER_SCRIPT$/.test(regs[0]), `registered with chrome.userScripts for this host only (${regs.join()})`);

    // Switching it off unregisters it.
    await env.openSidebar(page);
    await activate(page, "code-injection");
    await click(page, '.ci-item:has-text("Mark body") .ci-toggle', 800);
    const after = await env.sw.evaluate(async () => (await chrome.userScripts.getScripts()).length);
    t.ok(after === 0, "switching the snippet off unregisters it");
    await page.reload({ waitUntil: "load" });
    await sleep(500);
    t.ok(!(await page.evaluate(() => document.body.dataset.injected)), "and it no longer runs");
  } finally {
    await resetUs();
  }
}, { timeout: 120000 });
