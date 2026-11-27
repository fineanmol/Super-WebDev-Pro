// Foundation: tool registry, registry-driven sidebar/popup/palette, sidebar
// customization (favorites, hide, reorder, groups, reset), optional
// permissions page and the background router.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { HOST, sleep, hudState, clickHud, activate, popupTools, LISTED_TOOL_IDS, ALL_TOOL_IDS } from "./lib.mjs";
import {
  TOOL_CATALOG, CATEGORIES, DEFAULT_FAVORITES, OPTIONAL_PERMISSIONS, PERMISSION_INFO, computeLayout, searchTools,
} from "../../src/core/tool-catalog.js";
import { RUNTIME_FILES } from "../../scripts/build.mjs";

const T = [];
const test = (name, run, extra = {}) => T.push({ name, run, ...extra });
export const TESTS = T;

const inHud = (sel) => `${HOST} ${sel}`;

const NEW_TOOLS = [
  ["api-tester", "API Tester", "Developer", "dev"], ["cookie-editor", "Cookie Editor", "Developer", "dev"],
  ["storage-inspector", "Storage Inspector", "Developer", "dev"], ["layout-tools", "Layout Tools", "Developer", "dev"],
  ["code-injection", "Code Injection", "Developer", "dev"], ["json-formatter", "JSON Formatter", "Developer", "dev"],
  ["page-toggles", "Page Toggles", "Developer", "dev"], ["dark-mode", "Dark Mode", "Design", "design"],
  ["pattern-background", "Pattern Background", "Design", "design"], ["design-prompt", "Design Prompt", "Design", "design"],
  ["google-fonts", "Google Fonts", "Typography", "design"], ["grid-overlay", "Grid Overlay", "Design", "design"],
  ["vision-simulator", "Vision Simulator", "Design", "design"], ["social-preview", "Social Preview", "SEO", "seo"],
  ["broken-links", "Broken Link Checker", "SEO", "seo"], ["redirect-path", "Redirect Path", "SEO", "seo"],
  ["page-speed", "Page Speed", "Performance", "seo"], ["email-finder", "Email Finder", "SEO", "seo"],
  ["table-capture", "Table Capture", "Data", "data"], ["web-scraper", "Web Scraper", "Data", "data"],
  ["page-to-markdown", "Page to Markdown", "Content", "data"], ["reader-mode", "Reader Mode", "Content", "data"],
  ["save-pdf", "Save as PDF", "Content", "data"], ["picture-in-picture", "Picture-in-Picture", "Media", "data"],
  ["qr-code", "QR Code", "Utility", "util"], ["encoder-decoder", "Encoder / Decoder", "Utility", "util"],
  ["regex-tester", "Regex Tester", "Utility", "util"], ["form-filler", "Form Filler", "Utility", "util"],
  ["utm-builder", "UTM Builder", "Utility", "util"], ["todo-tasks", "Todo Tasks", "Productivity", "util"],
  ["sticky-notes", "Sticky Notes", "Productivity", "util"], ["tab-manager", "Tab Manager", "Productivity", "util"],
  ["multi-url", "Open Multiple URLs", "Productivity", "util"], ["clear-data", "Clear Browsing Data", "Utility", "util"],
];

const sidebarOrder = (page) => page.evaluate(() => {
  const root = document.getElementById("super-webdev-hud-host").shadowRoot;
  return Array.from(root.querySelectorAll(".sidebar-pinned .sidebar-btn")).map((b) => ({ id: b.dataset.tool, section: b.dataset.section, shown: !b.classList.contains("collapsed-item") }));
});
const menuState = (page) => page.evaluate(() => {
  const root = document.getElementById("super-webdev-hud-host").shadowRoot;
  const m = root.querySelector(".sidebar-menu");
  return m ? { open: true, items: Array.from(m.querySelectorAll(".sidebar-menu-item")).map((b) => b.textContent.trim()), focused: root.activeElement && root.activeElement.classList.contains("sidebar-menu-item") } : { open: false, items: [] };
});
const layoutOf = async (env) => (await env.storage("toolLayout")).toolLayout || null;

// ---------------------------------------------------------------------------
test("registry", async (t, env) => {
  // Catalog shape.
  const ids = TOOL_CATALOG.map((x) => x.id);
  t.ok(new Set(ids).size === ids.length, "tool ids are unique");
  t.ok(ids.length === 53 && LISTED_TOOL_IDS.length === 52, `52 listed tools + Settings (${LISTED_TOOL_IDS.length} + ${ids.length - LISTED_TOOL_IDS.length})`);
  t.ok(CATEGORIES.map((c) => c.id).join() === "Inspect,Design,Typography,Layout,Capture,Developer,SEO,Performance,Content,Data,Media,Utility,Productivity", "categories in the agreed order");
  const badCat = TOOL_CATALOG.filter((x) => !CATEGORIES.some((c) => c.id === x.category)).map((x) => x.id);
  t.ok(badCat.length === 0, `every tool has a known category${badCat.length ? " (" + badCat.join(",") + ")" : ""}`);
  const wrong = NEW_TOOLS.filter(([id, name, cat, group]) => { const m = TOOL_CATALOG.find((x) => x.id === id); return !m || m.name !== name || m.category !== cat || m.group !== group; }).map((x) => x[0]);
  t.ok(wrong.length === 0, `all 34 new tools registered with name, category and group${wrong.length ? " (wrong: " + wrong.join(",") + ")" : ""}`);
  const icons = TOOL_CATALOG.map((x) => x.icon);
  t.ok(new Set(icons).size === icons.length, "every tool has its own icon");
  t.ok(TOOL_CATALOG.every((x) => /^<svg [^>]*viewBox="0 0 24 24"[^>]*stroke="currentColor"/.test(x.icon) && x.description && typeof x.keywords === "string"), "every entry has a 24x24 stroke SVG icon, keywords and a description");
  const badPerm = TOOL_CATALOG.filter((x) => !Array.isArray(x.permissions) || x.permissions.some((p) => !OPTIONAL_PERMISSIONS.includes(p) || !PERMISSION_INFO[p])).map((x) => x.id);
  t.ok(badPerm.length === 0, `tool permissions are all optional permissions with an explanation${badPerm.length ? " (" + badPerm.join(",") + ")" : ""}`);
  t.ok(DEFAULT_FAVORITES.every((id) => LISTED_TOOL_IDS.includes(id)), "default favorites are real tools");

  // Every tool has a feature module and a setup in the registry.
  const reg = fs.readFileSync(path.join(env.repo, "src/core/tool-registry.js"), "utf8");
  const pascal = (id) => id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
  const missing = [];
  for (const [id] of NEW_TOOLS) {
    const file = path.join(env.repo, `src/features/${id}.js`);
    if (!fs.existsSync(file)) { missing.push(`${id}: no src/features/${id}.js`); continue; }
    if (!new RegExp(`export\\s+(async\\s+)?function\\s+setup${pascal(id)}\\b`).test(fs.readFileSync(file, "utf8"))) missing.push(`${id}: no setup${pascal(id)} export`);
  }
  for (const id of ids) if (!new RegExp(`"${id}":\\s*setup[A-Za-z0-9]+,`).test(reg)) missing.push(`${id}: not mapped in SETUPS`);
  t.ok(missing.length === 0, `every tool has a module and a registry setup${missing.length ? " (" + missing.join("; ") + ")" : ""}`);

  // Manifest, service worker and packaging.
  const m = await env.sw.evaluate(() => chrome.runtime.getManifest());
  t.ok(JSON.stringify(m.optional_permissions) === JSON.stringify(["cookies", "tabs", "browsingData", "userScripts"]), `optional_permissions are exactly cookies, tabs, browsingData, userScripts (${JSON.stringify(m.optional_permissions)})`);
  t.ok(JSON.stringify(m.permissions) === JSON.stringify(["scripting", "storage", "downloads", "declarativeNetRequestWithHostAccess"]), "install-time permissions unchanged");
  t.ok(m.background && m.background.type === "module", "service worker is an ES module");
  t.ok(await env.sw.evaluate(() => typeof handleCommand === "function"), "handleCommand is reachable on the worker's global scope");
  for (const g of ["dev", "design", "seo", "data", "util"]) {
    const file = path.join(env.repo, `background/handlers/${g}.js`);
    const mod = fs.existsSync(file) ? await import(pathToFileURL(file).href) : null;
    t.ok(mod && mod.handlers && typeof mod.handlers === "object", `background/handlers/${g}.js exports a handlers object`);
  }
  for (const f of ["permissions.html", "permissions.js", "background", "background.js", "popup.html", "popup.js"]) {
    t.ok(RUNTIME_FILES.includes(f), `npm run package ships ${f}`);
  }
  t.ok(fs.existsSync(path.join(env.extDir, "dist/catalog.js")), "the build emits dist/catalog.js for the popup");

  // The live sidebar and popup offer every listed tool, in the same order.
  const page = await env.openPage(t, env.url("index.html"));
  const side = await sidebarOrder(page);
  const missingBtns = LISTED_TOOL_IDS.filter((id) => !side.some((s) => s.id === id));
  t.ok(missingBtns.length === 0, `sidebar has a #sbtn-<id> button for all 52 tools${missingBtns.length ? " (missing " + missingBtns.join(",") + ")" : ""}`);
  const expected = computeLayout(null);
  t.ok(side.map((s) => s.id).join() === [...expected.favorites, ...expected.groups.flatMap((g) => g.ids)].join(), "sidebar order is Favorites, then categories in order");
  const pop = await popupTools(env, t);
  t.ok(pop.map((x) => x.id).join() === side.map((s) => s.id).join(), "popup lists the same tools in the same order");
  const heads = await page.locator(inHud(".sidebar-cat")).evaluateAll((els) => els.map((e) => ({ cat: e.dataset.category, label: e.textContent.trim(), aria: e.getAttribute("aria-label"), expanded: e.getAttribute("aria-expanded") })));
  t.ok(heads.length >= 9 && heads.every((h) => h.expanded === "false" && /\(\d+ tools?\)/.test(h.aria)), `category groups start closed and are labelled (${heads.map((h) => h.label).join(" ")})`);
  await t.shot(page, "sidebar-default");
});

// ---------------------------------------------------------------------------
test("sidebar-customize", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  // Open / close a category group.
  await clickHud(page, '.sidebar-cat[data-category="Developer"]');
  let side = await sidebarOrder(page);
  t.ok(side.filter((s) => s.section === "Developer").every((s) => s.shown), "clicking the DEV header opens the Developer group");
  t.ok((await layoutOf(env))?.expanded?.includes("Developer"), "open group is saved in toolLayout");
  await t.shot(page, "dev-open");

  // Right-click menu: add to Favorites.
  await page.locator(inHud("#sbtn-api-tester")).click({ button: "right" });
  await sleep(200);
  let menu = await menuState(page);
  t.ok(menu.open && menu.items.includes("Add to Favorites") && menu.items.includes("Hide from sidebar") && menu.items.includes("Customize sidebar…"), `right-click opens the tool menu (${menu.items.join(" | ")})`);
  t.ok(menu.focused, "the menu takes keyboard focus");
  await t.shot(page, "context-menu");
  t.ok((await hudState(page)).activeBtns.length === 0, "right-click does not start the tool");
  await page.locator(inHud('.sidebar-menu-item[data-cmd="pin"]')).click();
  await sleep(300);
  side = await sidebarOrder(page);
  const favs = side.filter((s) => s.section === "favorites").map((s) => s.id);
  t.ok(favs[favs.length - 1] === "api-tester", "Add to Favorites pins the tool at the end of Favorites");
  t.ok((await layoutOf(env)).favorites.includes("api-tester"), "favorite saved in toolLayout");
  t.ok(!(await menuState(page)).open, "the menu closes after a choice");

  // Move up from the menu.
  await page.locator(inHud("#sbtn-api-tester")).click({ button: "right" });
  await sleep(150);
  await page.locator(inHud('.sidebar-menu-item[data-cmd="up"]')).click();
  await sleep(300);
  side = await sidebarOrder(page);
  const f2 = side.filter((s) => s.section === "favorites").map((s) => s.id);
  t.ok(f2.indexOf("api-tester") === f2.indexOf("responsive-viewer") - 1, "Move up moves it one place up");

  // Escape closes the menu without turning anything off.
  await page.locator(inHud("#sbtn-css-inspector")).click({ button: "right" });
  await sleep(150);
  await page.keyboard.press("Escape");
  await sleep(150);
  t.ok(!(await menuState(page)).open, "Escape closes the menu");

  // Long-press opens the menu and does not start the tool.
  const box = await page.locator(inHud("#sbtn-color-picker")).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await sleep(800);
  menu = await menuState(page);
  await page.mouse.up();
  await sleep(200);
  t.ok(menu.open && menu.items.includes("Remove from Favorites"), "long-press opens the menu (Remove from Favorites for a favorite)");
  t.ok((await hudState(page)).activeBtns.length === 0, "releasing a long-press does not start the tool");
  await page.keyboard.press("Escape");
  await sleep(150);

  // Hide a tool: gone from the sidebar and popup, still in the palette.
  await page.locator(inHud("#sbtn-delete-element")).click({ button: "right" });
  await sleep(150);
  await page.locator(inHud('.sidebar-menu-item[data-cmd="hide"]')).click();
  await sleep(300);
  t.ok((await page.locator(inHud("#sbtn-delete-element")).count()) === 0, "Hide removes the button from the sidebar");
  t.ok((await layoutOf(env)).hidden.includes("delete-element"), "hidden tool saved in toolLayout");
  t.ok(!(await popupTools(env, t)).some((x) => x.id === "delete-element"), "hidden tool is left out of the popup");
  await page.mouse.click(5, 5);
  await page.keyboard.press("Control+Shift+P");
  await sleep(200);
  await page.keyboard.type("delete");
  await sleep(150);
  t.ok((await page.locator(inHud(".cmd-item")).evaluateAll((els) => els.map((e) => e.dataset.id))).includes("delete-element"), "hidden tool is still in the command palette");
  await page.keyboard.press("Escape");
  await sleep(150);

  // Drag to reorder: Text Editor onto the top half of CSS Inspector.
  await page.locator(inHud("#sbtn-live-text-editor")).dragTo(page.locator(inHud("#sbtn-css-inspector")), { targetPosition: { x: 20, y: 4 } });
  await sleep(300);
  side = await sidebarOrder(page);
  t.ok(side[0].id === "live-text-editor" && side[1].id === "css-inspector", `drag and drop reorders favorites (${side.slice(0, 3).map((s) => s.id).join(",")})`);
  t.ok((await layoutOf(env)).favorites.slice(0, 2).join() === "live-text-editor,css-inspector", "new order saved in toolLayout");
  // Drag a favorite onto its own category header: unpins it into that group.
  await page.locator(inHud("#sbtn-api-tester")).dragTo(page.locator(inHud('.sidebar-cat[data-category="Developer"]')));
  await sleep(300);
  side = await sidebarOrder(page);
  t.ok(side.find((s) => s.id === "api-tester").section === "Developer", "dragging a favorite onto its group header unpins it");

  // Popup and other tabs follow; the layout survives a reload.
  const popOrder = (await popupTools(env, t)).map((x) => x.id);
  t.ok(popOrder.join() === side.map((s) => s.id).join(), "popup shows the customized order");
  await page.reload({ waitUntil: "load" });
  await env.openSidebar(page);
  const again = await sidebarOrder(page);
  t.ok(again.map((s) => s.id).join() === side.map((s) => s.id).join(), "layout persists across reloads");

  // An active tool in a closed group opens that group and stays visible.
  await clickHud(page, '.sidebar-cat[data-category="Developer"]');
  t.ok(!(await layoutOf(env)).expanded.includes("Developer"), "clicking an open header closes the group");
  await page.mouse.click(5, 5);
  await page.keyboard.press("Control+Shift+P");
  await sleep(200);
  await page.keyboard.type("JSON Formatter");
  await page.keyboard.press("Enter");
  await sleep(400);
  const vis = await page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const b = root.getElementById("sbtn-json-formatter");
    const r = b.getBoundingClientRect();
    const list = root.querySelector(".sidebar-pinned").getBoundingClientRect();
    return { shown: !b.classList.contains("collapsed-item"), active: b.classList.contains("active-tool"), inside: r.height > 0 && r.top >= list.top - 1 && r.bottom <= list.bottom + 1 };
  });
  t.ok(vis.shown && vis.active && vis.inside, `a tool started from the palette shows its (closed) group and scrolls into view (${JSON.stringify(vis)})`);
  await page.keyboard.press("Escape");
  await sleep(200);

  // Settings > Sidebar: show the hidden tool again, star a tool, reset.
  await activate(page, "settings");
  await page.locator(inHud('.settings-nav-btn[data-tab="sidebar"]')).click();
  await sleep(250);
  t.ok(/Favorites/.test(await page.locator(inHud("#settings-content-pane")).innerText()), "Settings has a Sidebar pane listing Favorites and groups");
  await t.shot(page, "settings-sidebar");
  await page.locator(inHud('.layout-row[data-tool="delete-element"] input[data-act="show"]')).check();
  await sleep(300);
  t.ok(!(await layoutOf(env)).hidden.includes("delete-element"), "Show checkbox brings a hidden tool back");
  await page.locator(inHud('.layout-row[data-tool="qr-code"] .layout-pin')).click();
  await sleep(300);
  t.ok((await layoutOf(env)).favorites.includes("qr-code"), "star in Settings pins a tool");
  t.ok((await page.locator(inHud('.layout-row[data-tool="qr-code"] .layout-pin')).getAttribute("aria-pressed")) === "true", "star shows the pinned state");
  await page.locator(inHud('.layout-section[data-section="favorites"] .layout-row[data-tool="qr-code"] .layout-btn[data-act="up"]')).click();
  await sleep(300);
  const favNow = (await layoutOf(env)).favorites;
  t.ok(favNow.indexOf("qr-code") === favNow.length - 2, "up arrow in Settings reorders");
  await page.locator(inHud('input[data-act="expand"][data-category="Utility"]')).check();
  await sleep(300);
  t.ok((await layoutOf(env)).expanded.includes("Utility"), "'Open in sidebar' opens a group");
  await page.locator(inHud("#layout-reset")).click();
  await sleep(400);
  t.ok((await layoutOf(env)) === null, "Reset to default clears the saved layout");
  await clickHud(page, "#settings-close-btn");
  side = await sidebarOrder(page);
  const def = computeLayout(null);
  t.ok(side.map((s) => s.id).join() === [...def.favorites, ...def.groups.flatMap((g) => g.ids)].join(), "sidebar is back to the default layout");

  // Menu > Customize sidebar opens Settings on the Sidebar tab.
  await page.locator(inHud("#sbtn-page-ruler")).click({ button: "right" });
  await sleep(150);
  await page.locator(inHud('.sidebar-menu-item[data-cmd="customize"]')).click();
  await sleep(400);
  const hs = await hudState(page);
  const activeTab = await page.locator(inHud(".settings-nav-btn.active")).getAttribute("data-tab");
  t.ok(hs.settingsVisible && activeTab === "sidebar", `"Customize sidebar…" opens Settings > Sidebar (${activeTab})`);
}, { timeout: 120000 });

// ---------------------------------------------------------------------------
test("tool-search", async (t, env) => {
  // Keywords drive the palette and popup search.
  const top = (q) => (searchTools(q)[0] || {}).id;
  t.ok(top("cookies") === "cookie-editor" && top("base64") === "encoder-decoder" && top("csv") === "table-capture" && top("ruler") === "page-ruler", "keyword search finds the right tool first");
  t.ok(searchTools("ruler").length === 1, "'ruler' matches only the Page Ruler");
  const page = await env.openPage(t, env.url("index.html"));
  await page.mouse.click(5, 5);
  await page.keyboard.press("Control+Shift+P");
  await sleep(200);
  const all = await page.locator(inHud(".cmd-item")).evaluateAll((els) => els.map((e) => e.dataset.id));
  t.ok(ALL_TOOL_IDS.every((id) => all.includes(id)), `palette lists all ${ALL_TOOL_IDS.length} tools (${all.length})`);
  const iconCount = await page.locator(inHud(".cmd-item .cmd-label svg")).count();
  t.ok(iconCount === all.length, "every palette entry shows its registry icon");
  await page.keyboard.type("base64");
  await sleep(150);
  const ids = await page.locator(inHud(".cmd-item")).evaluateAll((els) => els.map((e) => e.dataset.id));
  t.ok(ids[0] === "encoder-decoder", `palette keyword search ("base64" -> ${ids.join(",")})`);
  await t.shot(page, "palette-keyword");
  await page.keyboard.press("Enter");
  await sleep(400);
  t.ok((await hudState(page)).drawerTitle === "Encoder / Decoder", "Enter runs the keyword match");

  // Popup search box.
  const p = await env.ctx.newPage();
  t.pages.push(p);
  p.on("pageerror", (e) => t.errors.push({ kind: "exception", world: "popup", url: p.url(), text: e.message }));
  await p.goto(`chrome-extension://${env.extId}/popup.html`);
  await p.waitForSelector(".feature-button");
  t.ok(await p.evaluate(() => document.activeElement && document.activeElement.id === "tool-search"), "popup search box is focused on open");
  await p.locator("#tool-search").fill("cookie");
  await sleep(100);
  const hits = await p.locator(".feature-button").evaluateAll((els) => els.map((e) => e.id));
  t.ok(hits[0] === "cookie-editor" && hits.length < 5 && !hits.includes("css-inspector"), `popup search filters by keyword (${hits.join(",")})`);
  await p.locator("#tool-search").fill("zzzz");
  t.ok(/No tools match/.test(await p.locator("#content-tools").innerText()), "popup search shows a no-match message");
  await p.locator("#tool-search").fill("");
  t.ok((await p.locator(".feature-button").count()) === 52, "clearing the search shows every tool again");
  await p.setViewportSize({ width: 380, height: 300 });
  const h = await p.evaluate(() => document.documentElement.scrollHeight);
  t.ok(h <= 600, `popup with 52 tools fits Chrome's 600px limit (${h}px)`);
  await t.shot(p, "popup");
});

// ---------------------------------------------------------------------------
test("permissions-and-router", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const tabId = await env.tabIdOf(page);
  // The permissions page explains and offers the request.
  const p = await env.ctx.newPage();
  t.pages.push(p);
  p.on("pageerror", (e) => t.errors.push({ kind: "exception", world: "permissions", url: p.url(), text: e.message }));
  await p.goto(`chrome-extension://${env.extId}/permissions.html?perm=cookies&tool=cookie-editor&tab=${tabId}`);
  await sleep(300);
  const txt = await p.locator("body").innerText();
  t.ok(/Cookie Editor needs your OK/.test(txt) && /Cookies/.test(txt) && /only when you open the tool/.test(txt), "permissions page names the tool, the permission and why");
  t.ok(await p.locator("#perm-allow").isVisible() && /Allow/.test(await p.locator("#perm-allow").innerText()), "permissions page has an Allow button");
  await t.shot(p, "permissions-page");

  // Router, called from an extension tab (sender.tab is set).
  const call = (msg) => p.evaluate((m) => new Promise((r) => chrome.runtime.sendMessage(m, (res) => r(chrome.runtime.lastError ? { lastError: chrome.runtime.lastError.message } : res))), msg);
  let res = await call({ action: "ping", payload: {} });
  t.ok(res && res.ok === true && res.result && res.result.pong === true, `core route ping (${JSON.stringify(res)})`);
  res = await call({ action: "hasPermission", payload: { permissions: ["cookies"] } });
  t.ok(res && res.ok === true && res.result === false, `hasPermission reports cookies not granted (${JSON.stringify(res)})`);
  res = await call({ action: "hasPermission", payload: { permissions: ["history"] } });
  t.ok(res && res.ok === false && /Unknown permission/.test(res.error), "hasPermission refuses permissions outside optional_permissions");
  res = await call({ action: "dev:doesNotExist", payload: {} });
  t.ok(res && res.ok === false && /Unknown action/.test(res.error), "unknown group action answers with an error");
  res = await call({ action: "nope:x", payload: {} });
  t.ok(res && res.ok === false, "unknown group answers with an error");
  const sneaky = await call({ action: "dev:constructor", payload: {} });
  t.ok(sneaky && sneaky.ok === false, "prototype names are not routable");

  // openPermissionPage opens the page next to the tab, with the right query.
  const opened = env.ctx.waitForEvent("page", { timeout: 5000 });
  res = await call({ action: "openPermissionPage", payload: { permissions: ["tabs"], tool: "tab-manager" } });
  const np = await opened.catch(() => null);
  if (np) t.pages.push(np);
  t.ok(res && res.ok && np && /permissions\.html\?perm=tabs&tool=tab-manager&tab=\d+/.test(np.url()), `openPermissionPage opens permissions.html (${np && np.url()})`);
  if (np) {
    await np.waitForLoadState("load");
    t.ok(/Tab Manager needs your OK/.test(await np.locator("body").innerText()), "opened page explains the Tab Manager request");
  }
  res = await call({ action: "openPermissionPage", payload: { permissions: ["history"], tool: "x" } });
  t.ok(res && res.ok === false, "openPermissionPage refuses unknown permissions");

  // A page message (not our extension) cannot reach the router.
  const fromPage = await page.evaluate(() => typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage);
  t.ok(fromPage, "web pages have no route to the service worker");

  // Bad links are handled.
  await p.goto(`chrome-extension://${env.extId}/permissions.html?perm=history&tool=%3Cimg%3E`);
  await sleep(200);
  t.ok(/Nothing to allow/.test(await p.locator("body").innerText()) && !(await p.locator("#perm-allow").isVisible()), "unknown permission in the link: nothing to allow");

  // "permission-granted" from the permissions page restarts the active tool.
  await activate(page, "cookie-editor");
  const r2 = await env.sendToPage(page, { action: "permission-granted", tool: "cookie-editor" });
  await sleep(300);
  const hs = await hudState(page);
  t.ok(r2 && r2.status === "success" && hs.activeBtns.join() === "cookie-editor" && hs.drawerTitle === "Cookie Editor", "permission-granted restarts the active tool");
  t.note("granting a permission needs Chrome's native permission prompt, which headless Chromium cannot accept");
});
