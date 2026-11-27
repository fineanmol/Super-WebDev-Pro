// Shared helpers for the Inspectr end-to-end harness.
// Everything here drives the extension the way a user would: real mouse
// moves/clicks on page elements, clicks on buttons inside the HUD shadow root,
// keyboard shortcuts. Assertions read what the user would see.
import fs from "node:fs";
import path from "node:path";
import { TOOL_CATALOG, LISTED_TOOLS, getToolMeta } from "../../src/core/tool-catalog.js";

export const HOST = "#super-webdev-hud-host";

// Every tool in the registry (tool-catalog.js), and the ones a group owns.
export const ALL_TOOL_IDS = TOOL_CATALOG.map((t) => t.id);
export const LISTED_TOOL_IDS = LISTED_TOOLS.map((t) => t.id);
export const toolsOfGroup = (group) => TOOL_CATALOG.filter((t) => t.group === group).map((t) => t.id);
export { getToolMeta };

export const TOOL_IDS = [
  "css-inspector", "live-text-editor", "export-element", "image-replacer",
  "color-picker", "color-palette", "fonts-changer", "list-fonts",
  "page-ruler", "page-outliner", "move-element", "delete-element",
  "extract-images", "take-screenshot", "tech-stack", "seo-meta",
  "a11y-audit", "responsive-viewer", "settings",
];

// Sidebar button id for each tool (settings uses a different id).
export const btnId = (tool) => (tool === "settings" ? "sbtn-settings-drawer" : `sbtn-${tool}`);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Test record: hard checks (fail), soft checks (warn -> "partial"), notes.
// ---------------------------------------------------------------------------
export class TestRecord {
  constructor(name, outDir) {
    this.name = name;
    this.outDir = outDir;
    this.failures = [];
    this.warnings = [];
    this.notes = [];
    this.passed = [];
    this.untestable = [];
    this.pages = [];
    this.errors = []; // runtime errors collected from pages
    this.shots = [];
  }
  ok(cond, msg) {
    if (cond) this.passed.push(msg);
    else this.failures.push(msg);
    return !!cond;
  }
  warn(cond, msg) {
    if (cond) this.passed.push(msg);
    else this.warnings.push(msg);
    return !!cond;
  }
  note(msg) { this.notes.push(msg); }
  cannot(msg) { this.untestable.push(msg); }
  async shot(page, label) {
    if (!page || page.isClosed()) return;
    const file = path.join(this.outDir, `${this.name}--${label}.png`.replace(/[^a-z0-9.\-_]+/gi, "_"));
    try {
      await page.screenshot({ path: file });
      this.shots.push(file);
    } catch (e) {
      this.notes.push(`screenshot ${label} failed: ${e.message.split("\n")[0]}`);
    }
  }
  status() {
    if (this.failures.length) return "fail";
    if (this.warnings.length || this.untestable.length) {
      return this.passed.length || this.warnings.length ? "partial" : "untestable";
    }
    return "pass";
  }
}

// ---------------------------------------------------------------------------
// Runtime error capture over CDP. Playwright's "pageerror" only sees the main
// world; the content script runs in an isolated world, so we listen to every
// execution context of the tab directly.
// ---------------------------------------------------------------------------
export async function attachErrorCapture(ctx, page, sink, origin) {
  const cdp = await ctx.newCDPSession(page);
  const contexts = new Map();
  cdp.on("Runtime.executionContextCreated", (e) => contexts.set(e.context.id, e.context));
  const world = (id) => {
    const c = contexts.get(id);
    if (!c) return "unknown";
    if (c.origin && c.origin.startsWith("chrome-extension://")) return "extension";
    if (c.auxData && c.auxData.type === "isolated") return "extension";
    return "page";
  };
  cdp.on("Runtime.exceptionThrown", (e) => {
    const d = e.exceptionDetails;
    const text = ((d.exception && d.exception.description) || d.text || "").split("\n").slice(0, 3).join(" | ");
    sink.push({ kind: "exception", world: world(d.executionContextId), url: page.url(), text });
  });
  cdp.on("Runtime.consoleAPICalled", (e) => {
    if (e.type !== "error" && e.type !== "assert") return;
    const text = e.args.map((a) => a.value ?? a.description ?? "").join(" ");
    sink.push({ kind: "console.error", world: world(e.executionContextId), url: page.url(), text });
  });
  cdp.on("Log.entryAdded", (e) => {
    if (e.entry.level !== "error") return;
    const external = e.entry.url && origin && !e.entry.url.startsWith(origin);
    // Exceptions thrown inside chrome.* callbacks surface only as
    // "Error handling response: ..." log entries; treat them as extension errors.
    const extThrow = /chrome-extension:\/\//.test(e.entry.text) && /Error|TypeError|ReferenceError/.test(e.entry.text);
    const text = e.entry.text.split("\n").slice(0, 3).join(" | ") + (e.entry.url ? ` (${e.entry.url})` : "");
    sink.push({ kind: extThrow ? "exception" : "log", world: extThrow ? "extension" : "browser", url: page.url(), text, external });
  });
  await cdp.send("Runtime.enable");
  await cdp.send("Log.enable");
  page.__cdp = cdp;
  return cdp;
}

// Count event listeners on document and window (all worlds) to catch leaks.
export async function listenerSnapshot(page) {
  const cdp = page.__cdp;
  const counts = {};
  for (const expr of ["document", "window"]) {
    const { result } = await cdp.send("Runtime.evaluate", { expression: expr });
    const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId: result.objectId });
    for (const l of listeners) {
      const key = `${expr}:${l.type}${l.useCapture ? "(capture)" : ""}`;
      counts[key] = (counts[key] || 0) + 1;
    }
  }
  return counts;
}

export function diffListeners(base, now) {
  const extra = [];
  for (const [k, v] of Object.entries(now)) {
    const b = base[k] || 0;
    if (v > b) extra.push(`${k} +${v - b}`);
  }
  return extra;
}

// ---------------------------------------------------------------------------
// HUD state as the user sees it (read from the open shadow root).
// ---------------------------------------------------------------------------
export async function hudState(page) {
  return page.evaluate(() => {
    const host = document.getElementById("super-webdev-hud-host");
    const root = host && host.shadowRoot;
    if (!root) return { present: false };
    const vis = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
    };
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
    const sidebar = root.querySelector(".sidebar-panel");
    const drawer = root.querySelector(".drawer-panel");
    const hl = root.querySelector(".highlight-overlay");
    const label = root.querySelector(".highlight-label");
    const tip = root.querySelector(".inspector-tooltip-card");
    const canvas = root.querySelector("canvas.ruler-canvas");
    const toast = root.querySelector(".hud-toast");
    const reopen = root.querySelector(".reopen-tab");
    const settings = root.getElementById("settings-modal-overlay");
    const rv = root.getElementById("responsive-viewer-overlay");
    const titleEl = drawer && (drawer.querySelector("#drawer-title-slot") || drawer.querySelector(".drawer-title"));
    return {
      present: true,
      sidebarVisible: vis(sidebar) && !sidebar.classList.contains("sidebar-hidden"),
      sidebarClasses: sidebar ? sidebar.className : "",
      sidebarRect: rect(sidebar),
      // Map button ids back to tool ids (settings' button is #sbtn-settings-drawer).
      activeBtns: Array.from(root.querySelectorAll(".sidebar-btn.active-tool")).map((b) => (b.id === "sbtn-settings-drawer" ? "settings" : b.id.replace(/^sbtn-/, ""))),
      drawerVisible: !!drawer && drawer.classList.contains("visible") && vis(drawer),
      drawerClasses: drawer ? drawer.className : "",
      drawerTitle: titleEl ? titleEl.textContent.trim() : "",
      drawerText: drawer ? drawer.innerText : "",
      drawerRect: rect(drawer),
      highlightVisible: vis(hl),
      highlightRect: rect(hl),
      labelVisible: vis(label),
      labelText: label ? label.textContent : "",
      tooltipVisible: vis(tip),
      tooltipText: tip ? tip.innerText : "",
      canvasVisible: vis(canvas),
      cmdBackdrops: root.querySelectorAll(".cmd-backdrop").length,
      settingsVisible: vis(settings),
      rvVisible: vis(rv),
      toastVisible: toast ? toast.classList.contains("visible") : false,
      toastText: toast ? toast.innerText.trim() : "",
      reopenVisible: vis(reopen),
    };
  });
}

export async function pageState(page) {
  return page.evaluate(() => ({
    url: location.href,
    bodyEditable: document.body ? document.body.contentEditable : null,
    bodyFont: document.body ? getComputedStyle(document.body).fontFamily : null,
    bodyInlineFont: document.body ? document.body.style.fontFamily : null,
    headStyles: document.head ? document.head.querySelectorAll("style").length : 0,
    headLinks: document.head ? document.head.querySelectorAll("link").length : 0,
    bodyDisplay: document.body ? getComputedStyle(document.body).display : null,
    htmlDisplay: getComputedStyle(document.documentElement).display,
    hostPresent: !!document.getElementById("super-webdev-hud-host"),
    fixture: window.__fixture ? { ...window.__fixture } : null,
  }));
}

export async function waitForHud(page, timeout = 6000) {
  try {
    await page.waitForFunction(() => {
      const h = document.getElementById("super-webdev-hud-host");
      return !!(h && h.shadowRoot && h.shadowRoot.querySelector(".sidebar-panel"));
    }, null, { timeout });
    await sleep(250);
    return true;
  } catch {
    return false;
  }
}

// Element center in viewport coordinates.
export async function centerOf(page, selector, offset = null) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`no bounding box for ${selector}`);
  if (offset) return { x: box.x + offset.x, y: box.y + offset.y, box };
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

// User-style hover/click on a page element via the real mouse.
export async function hover(page, selector, offset) {
  const c = await centerOf(page, selector, offset);
  await page.mouse.move(c.x - 5, c.y - 5);
  await page.mouse.move(c.x, c.y, { steps: 3 });
  await sleep(120);
  return c;
}
export async function clickAt(page, selector, offset) {
  const c = await hover(page, selector, offset);
  await page.mouse.click(c.x, c.y);
  await sleep(200);
  return c;
}

export async function clickHud(page, innerSelector, opts = {}) {
  await page.locator(`${HOST} ${innerSelector}`).first().click({ timeout: 4000, ...opts });
  await sleep(opts.wait ?? 350);
}

// Tools outside Favorites sit in collapsible category groups: open the group
// (by clicking its header, as a user would) before clicking the tool.
export async function revealTool(page, tool) {
  const category = await page.evaluate((id) => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const b = root.getElementById(id);
    return b && b.classList.contains("collapsed-item") ? b.dataset.section : null;
  }, btnId(tool));
  if (category) await clickHud(page, `.sidebar-cat[data-category="${category}"]`, { wait: 250 });
}

export async function activate(page, tool) {
  await revealTool(page, tool);
  await clickHud(page, `#${btnId(tool)}`, { wait: 450 });
  return hudState(page);
}

// The popup's tool buttons in display order ({ id, name }). The popup renders
// from the tool catalog and the saved layout, so read the live page.
export async function popupTools(env, t = null) {
  const p = await env.ctx.newPage();
  if (t) {
    t.pages.push(p);
    p.on("pageerror", (e) => t.errors.push({ kind: "exception", world: "popup", url: p.url(), text: e.message }));
  }
  await p.goto(`chrome-extension://${env.extId}/popup.html`);
  await p.waitForSelector(".feature-button", { timeout: 4000 });
  await sleep(200);
  const tools = await p.locator(".feature-button").evaluateAll((els) => els.map((e) => ({ id: e.id, name: (e.querySelector(".name") || e).textContent.trim() })));
  await p.close();
  return tools;
}

// Run a tool from the command palette (Ctrl+Shift+P, type its name, Enter).
export async function activateViaPalette(page, tool) {
  const name = getToolMeta(tool).name;
  await page.mouse.click(5, 5);
  await page.keyboard.press("Control+Shift+P");
  await sleep(250);
  await page.locator(`${HOST} #cmd-search-input`).fill(name);
  await sleep(150);
  const first = await page.locator(`${HOST} .cmd-item`).first().getAttribute("data-id");
  await page.locator(`${HOST} #cmd-search-input`).press("Enter");
  await sleep(450);
  return { first, hs: await hudState(page) };
}

// Smoke test for a registry tool: it opens from its sidebar button and from
// the command palette, the drawer shows its name, the button lights up, the
// toast names it, and Escape turns it off. expectText checks the drawer body.
export async function toolSmoke(t, env, tool, { expectText = null, page = null } = {}) {
  const name = getToolMeta(tool).name;
  page = page || await env.openPage(t, env.url("index.html"));
  let hs = await activate(page, tool);
  t.ok(hs.drawerVisible && hs.drawerTitle === name, `${tool}: sidebar button opens a drawer titled "${name}" (got "${hs.drawerTitle}")`);
  t.ok(hs.activeBtns.join() === tool, `${tool}: its sidebar button is marked active (${hs.activeBtns.join() || "none"})`);
  t.ok(hs.toastText === `${name} on`, `${tool}: toast "${name} on" ("${hs.toastText}")`);
  if (expectText) t.ok(expectText.test(hs.drawerText), `${tool}: drawer shows ${expectText}`);
  await t.shot(page, "drawer");
  await page.keyboard.press("Escape");
  await sleep(250);
  hs = await hudState(page);
  t.ok(hs.activeBtns.length === 0 && !hs.drawerVisible, `${tool}: Escape turns it off`);
  const viaPalette = await activateViaPalette(page, tool);
  t.ok(viaPalette.first === tool, `${tool}: palette search for "${name}" lists it first (got ${viaPalette.first})`);
  t.ok(viaPalette.hs.drawerVisible && viaPalette.hs.drawerTitle === name && viaPalette.hs.activeBtns.join() === tool, `${tool}: opens from the command palette`);
  await page.keyboard.press("Escape");
  await sleep(200);
  return page;
}

export async function closeDrawerX(page) {
  // The drawer close button; tools like the CSS inspector rebuild the header,
  // so look it up fresh each time.
  await clickHud(page, ".drawer-panel #drawer-close-btn");
}

export async function clipboardText(page) {
  try {
    return await page.evaluate(() => navigator.clipboard.readText());
  } catch (e) {
    return `<<clipboard read failed: ${e.message.split("\n")[0]}>>`;
  }
}

export function rgbDistance(a, b) {
  return Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}

// Leftover-state check after a tool is turned off.
export async function assertClean(t, page, baseline, label) {
  const hs = await hudState(page);
  const ps = await pageState(page);
  t.ok(hs.present, `${label}: HUD still present`);
  if (!hs.present) return;
  t.ok(hs.activeBtns.length === 0, `${label}: no sidebar tool still marked active (got ${JSON.stringify(hs.activeBtns)})`);
  t.ok(!hs.drawerVisible, `${label}: drawer closed`);
  t.ok(!hs.highlightVisible && !hs.labelVisible, `${label}: no highlight box/label left on the page`);
  t.ok(!hs.tooltipVisible, `${label}: no inspector tooltip left on the page`);
  t.ok(!hs.canvasVisible, `${label}: ruler canvas hidden`);
  t.ok(hs.cmdBackdrops === 0, `${label}: no command palette left open`);
  t.ok(!hs.settingsVisible && !hs.rvVisible, `${label}: no full-screen overlay left open`);
  t.ok(ps.bodyEditable !== "true", `${label}: page no longer contentEditable`);
  if (baseline) {
    t.ok(ps.headStyles === baseline.page.headStyles, `${label}: no injected <style> left in <head> (${baseline.page.headStyles} -> ${ps.headStyles})`);
    t.ok(ps.bodyFont === baseline.page.bodyFont, `${label}: body font restored (${ps.bodyFont})`);
    const extra = diffListeners(baseline.listeners, await listenerSnapshot(page));
    t.ok(extra.length === 0, `${label}: no leaked document/window listeners${extra.length ? " (leaked: " + extra.join(", ") + ")" : ""}`);
  }
}

export async function baselineOf(page) {
  return { page: await pageState(page), listeners: await listenerSnapshot(page) };
}

export function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); }
