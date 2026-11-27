// User-perspective tests, one per tool plus cross-cutting behaviour.
// ok()   = hard expectation (a user would call it broken)  -> fail
// warn() = soft expectation (works, but rough / below competitors) -> partial
import fs from "node:fs";
import path from "node:path";
import {
  HOST, TOOL_IDS, btnId, sleep, hudState, pageState, activate, clickHud, closeDrawerX,
  hover, clickAt, centerOf, clipboardText, assertClean, baselineOf, rgbDistance, popupTools,
  LISTED_TOOL_IDS, getToolMeta,
} from "./lib.mjs";

const T = [];
const test = (name, run, extra = {}) => T.push({ name, run, ...extra });
export const TESTS = T;

const inHud = (sel) => `${HOST} ${sel}`;
const propRow = (name) => inHud(`.inspector-prop-row:has(.prop-label-name[title="${name}"])`);
const computed = (page, sel, prop) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s))[p], [sel, prop]);
const isHidden = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !e || getComputedStyle(e).display === "none"; }, sel);

// Presses a shortcut and reports whether the extension swallowed it
// (preventDefault) before the page's own handlers could use it.
async function shortcutHijacked(page, combo) {
  await page.evaluate(() => {
    window.__sdpKeyProbe = [];
    if (!window.__sdpKeyProbeOn) {
      window.__sdpKeyProbeOn = true;
      window.addEventListener("keydown", (e) => window.__sdpKeyProbe.push({ key: e.key, prevented: e.defaultPrevented }));
    }
  });
  await page.keyboard.press(combo);
  await sleep(250);
  const seen = await page.evaluate(() => window.__sdpKeyProbe.filter((k) => k.key.length === 1));
  return { reached: seen.length > 0, prevented: seen.some((k) => k.prevented) };
}

async function escapeExits(t, page, tool) {
  await page.keyboard.press("Escape");
  await sleep(250);
  let hs = await hudState(page);
  if (hs.activeBtns.includes(tool)) {
    await page.keyboard.press("Escape");
    await sleep(250);
    hs = await hudState(page);
  }
  t.warn(!hs.activeBtns.includes(tool), `${tool}: Escape exits the tool (VisBug/CSS Peeper-style); still active after 2x Escape`);
  return hs;
}

// ---------------------------------------------------------------------------
test("hud-boot", async (t, env) => {
  // The sidebar does not auto-open: nothing is added to the page until asked.
  const page = await env.openPage(t, env.url("index.html"), { hud: false });
  await sleep(800);
  t.ok(!(await pageState(page)).hostPresent, "sidebar does not appear on its own (autoShowSidebar defaults to off)");
  await page.mouse.click(600, 760);
  for (const combo of ["Control+Shift+E", "Control+Shift+P"]) {
    const k = await shortcutHijacked(page, combo);
    t.ok(k.reached && !k.prevented, `${combo} reaches the page untouched while Inspectr is closed (vscode.dev/github.dev keep their shortcuts)`);
  }
  t.ok(!(await pageState(page)).hostPresent, "page-level shortcuts do not mount the sidebar");
  // Every browser command gets its suggested key (Chrome silently drops
  // reserved ones, e.g. Alt+Shift+P).
  const cmds = await env.sw.evaluate(() => chrome.commands.getAll());
  for (const name of ["toggle-sidebar", "open-command-palette"]) {
    const c = cmds.find((x) => x.name === name);
    t.ok(c && c.shortcut, `manifest command ${name} has a keyboard shortcut (${c && c.shortcut})`);
  }
  // Opening goes through the browser command (toggle-sidebar).
  await env.command(page, "toggle-sidebar");
  const hs = await hudState(page);
  t.ok(hs.present, "HUD host injected into the page by the toolbar command");
  t.ok(hs.sidebarVisible, "toolbar command opens the sidebar visible");
  t.ok(hs.sidebarRect && hs.sidebarRect.x + hs.sidebarRect.w <= 1280 && hs.sidebarRect.x >= 0, `sidebar inside the viewport (${JSON.stringify(hs.sidebarRect)})`);
  const missing = await page.evaluate((ids) => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    return ids.filter((id) => !root.getElementById(id));
  }, [...TOOL_IDS.map(btnId), "sbtn-dashboard", "sbtn-cmd-palette", "sbtn-settings-position", "sbtn-power", "sbtn-collapse"]);
  t.ok(missing.length === 0, `all sidebar buttons exist${missing.length ? " (missing " + missing.join(",") + ")" : ""}`);
  // The page itself is untouched: no layout shift / horizontal scrollbar.
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  t.ok(sw <= 1280, `HUD does not add horizontal scroll (scrollWidth ${sw})`);
  await t.shot(page, "loaded");
  await clickHud(page, "#sbtn-dashboard");
  const hs2 = await hudState(page);
  t.ok(hs2.drawerVisible && /Dashboard/i.test(hs2.drawerTitle), `dashboard button opens the welcome drawer (title "${hs2.drawerTitle}")`);
  await t.shot(page, "dashboard");
  await closeDrawerX(page);
  const hs3 = await hudState(page);
  t.ok(!hs3.drawerVisible, "dashboard drawer closes with x");
});

// ---------------------------------------------------------------------------
test("sidebar-and-toasts", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  // Sidebar groups follow the popup's grouping and order (both render from
  // the tool registry and the saved layout, so compare the live popup).
  const popupOrder = (await popupTools(env, t)).map((x) => x.id);
  const sidebar = await page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const btns = Array.from(root.querySelectorAll(".sidebar-pinned .sidebar-btn"));
    return { order: btns.map((b) => b.id.replace(/^sbtn-/, "")), icons: btns.map((b) => b.querySelector("svg").innerHTML.replace(/\s+/g, "")) };
  });
  t.ok(sidebar.order.join() === popupOrder.join(), `sidebar order matches the popup (${sidebar.order.join(",")})`);
  const dupes = sidebar.order.filter((id, i) => sidebar.icons.indexOf(sidebar.icons[i]) !== i);
  t.ok(dupes.length === 0, `every tool has its own icon${dupes.length ? " (duplicates: " + dupes.join(",") + ")" : ""}`);
  const iconOf = (id) => sidebar.icons[sidebar.order.indexOf(id)] || "";
  t.ok(!/rect.*circle.*polyline/.test(iconOf("export-element")), "Export Element does not use an image icon");
  t.ok(/d="m2221-1h3l9-9"/.test(iconOf("color-picker")), "Color Picker uses an eyedropper icon");

  // Toasts read like product copy: tool name + state, no upper-cased ids.
  await activate(page, "css-inspector");
  let hs = await hudState(page);
  t.ok(hs.toastText === "CSS Inspector on", `toast names the tool ("${hs.toastText}")`);
  await page.keyboard.press("Escape");
  await sleep(250);
  hs = await hudState(page);
  t.ok(hs.toastText === "CSS Inspector off", `toast on exit ("${hs.toastText}")`);
  await activate(page, "settings");
  hs = await hudState(page);
  t.ok(!/Enabled:|Disabled:|SETTINGS|Action Completed/.test(hs.toastText), `no debug-style toast for Settings ("${hs.toastText}")`);
  await page.keyboard.press("Escape");
  await sleep(250);
  await activate(page, "tech-stack");
  hs = await hudState(page);
  t.ok(hs.toastText === "Tech Stack on" && hs.drawerVisible, `Tech Stack opens with a named toast ("${hs.toastText}")`);
  await page.keyboard.press("Escape");
  await sleep(250);

  // The active tool is never left half-hidden in the scrolling list.
  const scrolled = await page.evaluate(async () => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const list = root.querySelector(".sidebar-pinned");
    return list.scrollHeight > list.clientHeight;
  });
  if (scrolled) {
    await page.keyboard.press("Control+Shift+P");
    await sleep(200);
    await page.keyboard.type("Accessibility");
    await page.keyboard.press("Enter");
    await sleep(500);
    const vis = await page.evaluate(() => {
      const root = document.getElementById("super-webdev-hud-host").shadowRoot;
      const list = root.querySelector(".sidebar-pinned").getBoundingClientRect();
      const b = root.getElementById("sbtn-a11y-audit").getBoundingClientRect();
      return { inside: b.top >= list.top - 1 && b.bottom <= list.bottom + 1, b: [Math.round(b.top), Math.round(b.bottom)], list: [Math.round(list.top), Math.round(list.bottom)] };
    });
    t.ok(vis.inside, `active tool button scrolls fully into view (button ${vis.b.join("-")}, list ${vis.list.join("-")})`);
    await page.keyboard.press("Escape");
    await sleep(250);
    // Wheel-scroll the list part way: snapping keeps the top button whole.
    const listBox = await page.locator(inHud(".sidebar-pinned")).boundingBox();
    await page.mouse.move(listBox.x + listBox.width / 2, listBox.y + listBox.height / 2);
    await page.evaluate(() => { document.getElementById("super-webdev-hud-host").shadowRoot.querySelector(".sidebar-pinned").scrollTop = 0; });
    await page.mouse.wheel(0, 70);
    await sleep(700);
    const cut = await page.evaluate(() => {
      const root = document.getElementById("super-webdev-hud-host").shadowRoot;
      const list = root.querySelector(".sidebar-pinned");
      const lr = list.getBoundingClientRect();
      const top = lr.top + parseFloat(getComputedStyle(list).paddingTop) - 6;
      return Array.from(list.querySelectorAll(".sidebar-btn")).filter((b) => { const r = b.getBoundingClientRect(); return r.top < top - 1 && r.bottom > top + 4; }).map((b) => b.id);
    });
    t.ok(cut.length === 0, `no tool icon is left half-hidden at the top of the scrolled list${cut.length ? " (" + cut.join(",") + ")" : ""}`);
  } else {
    t.note("tool list does not scroll at this viewport height");
  }
  await t.shot(page, "sidebar");
});

// ---------------------------------------------------------------------------
test("welcome-page", async (t, env) => {
  const p = await env.ctx.newPage();
  t.pages.push(p);
  p.on("pageerror", (e) => t.errors.push({ kind: "exception", world: "welcome", url: p.url(), text: e.message }));
  await p.goto(`chrome-extension://${env.extId}/welcome.html`);
  await sleep(200);
  const txt = await p.locator("body").innerText();
  t.ok(/full page/.test(txt) && /element/.test(txt) && /region/.test(txt), "welcome page lists every screenshot mode");
  t.ok(!/unlock|upgrade|premium/i.test(txt), "welcome page has no paid-tier wording");
  t.ok(/Open sidebar/.test(txt) && /stays out of the way/i.test(txt), "welcome page explains that the sidebar opens on demand and how to open it");
  await t.shot(p, "welcome");
});

// ---------------------------------------------------------------------------
// The product is called Inspectr; the old name collided with a paid extension.
test("product-name", async (t, env) => {
  const m = await env.sw.evaluate(() => {
    const x = chrome.runtime.getManifest();
    return { name: x.name, short: x.short_name, title: x.action && x.action.default_title, cmds: Object.values(x.commands || {}).map((c) => c.description || "").join(" | ") };
  });
  t.ok(/^Inspectr\b/.test(m.name) && m.short === "Inspectr" && m.title === "Inspectr", `manifest name/short_name/action title use Inspectr (${m.name} / ${m.short} / ${m.title})`);
  t.ok(!/SuperDev/i.test(JSON.stringify(m)), `manifest has no old product name (${m.cmds})`);
  for (const file of ["popup.html", "welcome.html", "privacy-policy.html"]) {
    const p = await env.ctx.newPage();
    t.pages.push(p);
    p.on("pageerror", (e) => t.errors.push({ kind: "exception", world: file, url: p.url(), text: e.message }));
    await p.goto(`chrome-extension://${env.extId}/${file}`);
    await sleep(150);
    const title = await p.title();
    const txt = await p.locator("body").innerText();
    t.ok(/Inspectr/.test(title) && /Inspectr/.test(txt), `${file} shows the Inspectr name (title "${title}")`);
    t.ok(!/SuperDev/i.test(title + "\n" + txt), `${file} has no old product name`);
    await p.close();
  }
});

// ---------------------------------------------------------------------------
test("css-inspector", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  let hs = await activate(page, "css-inspector");
  t.ok(hs.activeBtns.join() === "css-inspector", "sidebar button marked active");
  t.ok(hs.drawerVisible && /CSS Inspector/.test(hs.drawerText), "drawer opens with CSS Inspector guide");
  t.ok(await page.locator(inHud("#inspector-hint-card")).isVisible(), "hint card shown before an element is locked");

  const c = await hover(page, "#card-title");
  hs = await hudState(page);
  t.ok(hs.highlightVisible, "hovering an element draws a highlight box");
  if (hs.highlightRect) t.ok(Math.abs(hs.highlightRect.x - c.box.x) < 3 && Math.abs(hs.highlightRect.w - c.box.width) < 3, "highlight box matches the hovered element's bounds");
  t.ok(hs.tooltipVisible && /h3/.test(hs.tooltipText), `hover tooltip shows tag + CSS (got "${hs.tooltipText.slice(0, 60)}")`);
  t.ok(/font-family|color/.test(hs.tooltipText), "hover tooltip lists computed CSS properties");
  await t.shot(page, "hover");

  // Clicking a link while inspecting must not navigate.
  const urlBefore = page.url();
  await clickAt(page, "#nav-link-pricing");
  t.ok(page.url() === urlBefore, "clicking a link while inspecting does not navigate");
  t.ok((await pageState(page)).fixture.linkClicks === 0, "page click handlers are not triggered while inspecting");

  t.ok(/Esc to exit/.test(hs.tooltipText || (await hudState(page)).tooltipText), "hover card footer says Esc exits while nothing is locked");
  await clickAt(page, "#title");
  hs = await hudState(page);
  const tag = await page.locator(inHud(".inspector-meta-tag")).first().textContent().catch(() => "");
  t.ok(hs.drawerVisible && tag.trim() === "h1", `clicking locks the element into the drawer (tag "${tag.trim()}")`);
  t.ok(!(await page.locator(inHud("#inspector-hint-card")).isVisible()), "the hint card is replaced by the locked element's details");
  await hover(page, "#card-title");
  t.ok(/Esc to unlock/.test((await hudState(page)).tooltipText), `hover card footer reads "Esc to unlock" while an element is locked`);
  const rows = await page.locator(inHud(".inspector-prop-row")).count();
  t.ok(rows > 10, `property rows rendered (${rows})`);
  await t.shot(page, "locked-h1");

  // Live edit: color.
  await page.locator(propRow("color") + " input").first().fill("rgb(255, 0, 0)");
  await sleep(150);
  t.ok((await computed(page, "#title", "color")) === "rgb(255, 0, 0)", "editing color in the drawer recolors the element live");
  // Live edit: font-size via the number box.
  await page.locator(propRow("font-size") + " .prop-slider-num-box").first().fill("40");
  await sleep(150);
  t.ok((await computed(page, "#title", "fontSize")) === "40px", "editing font-size updates the element live");
  const code = await page.locator(inHud("#inspector-css-code-slot")).innerText().catch(() => "");
  t.ok(/font-size:\s*40px/.test(code), "CSS code pane reflects the edit");
  // Select control.
  await page.locator(propRow("display") + " select").first().selectOption("flex");
  await sleep(150);
  t.ok((await computed(page, "#title", "display")) === "flex", "display select changes the element's display");

  // Arrow keys while typing in a drawer input should move the caret, not the selection.
  await page.locator(propRow("color") + " input").first().click();
  await page.keyboard.press("ArrowUp");
  await sleep(150);
  const tagAfterArrow = (await page.locator(inHud(".inspector-meta-tag")).first().textContent().catch(() => "")).trim();
  t.warn(tagAfterArrow === "h1", `ArrowUp inside a drawer text field does not jump selection to the parent (selection became "${tagAfterArrow}")`);
  if (tagAfterArrow !== "h1") { await page.keyboard.press("ArrowDown"); await sleep(150); }

  // Eye toggle disables the override.
  await page.locator(propRow("color") + " .prop-eye-toggle").first().click();
  await sleep(150);
  t.ok((await computed(page, "#title", "color")) === "rgb(255, 255, 255)", "eye toggle disables the color override (reverts to stylesheet value)");

  // Tabs.
  await page.locator(inHud('.inspector-filter-btn[data-tab="typography"]')).click();
  await sleep(150);
  t.ok(await page.locator(propRow("letter-spacing")).count() === 1, "Typography tab shows typography properties");
  await page.locator(inHud('.inspector-filter-btn[data-tab="code"]')).click();
  await sleep(150);
  t.ok(!(await page.locator(inHud("#inspector-props-list-slot")).isVisible()), "Code tab hides the property list");
  await page.locator(inHud('.inspector-filter-btn[data-tab="all"]')).click();
  await sleep(150);

  // Add property.
  await clickHud(page, "#inspector-add-prop-btn", { wait: 150 });
  await page.locator(inHud(".prop-add-name-input")).fill("letter-spacing");
  await page.locator(inHud(".prop-add-val-input")).fill("3px");
  await page.locator(inHud(".add-prop-input-row button")).click();
  await sleep(150);
  t.ok((await computed(page, "#title", "letterSpacing")) === "3px", "Add property applies a new declaration");

  // Copy buttons.
  await clickHud(page, "#inspector-css-copy-btn", { wait: 200 });
  const cssClip = await clipboardText(page);
  t.ok(/font-size/.test(cssClip) && /\{/.test(cssClip), `Copy CSS puts the element's CSS on the clipboard (got "${cssClip.slice(0, 60)}")`);
  t.ok(/letter-spacing:\s*3px/.test(cssClip), `copied CSS includes the property the user just added (letter-spacing: 3px)`);
  await clickHud(page, "#inspector-copy-sel-btn", { wait: 200 });
  const sel = await clipboardText(page);
  const selMatches = await page.evaluate((s) => { try { const m = document.querySelectorAll(s); return m.length === 1 && m[0].id === "title"; } catch (e) { return false; } }, sel);
  t.ok(selMatches, `Copy selector copies a selector that matches exactly the selected element (got "${sel}")`);
  t.warn(sel.includes("#title"), `copied selector uses the element's id for a unique selector (got "${sel}")`);

  // Reset.
  await clickHud(page, "#inspector-css-reset-btn", { wait: 200 });
  const after = await page.evaluate(() => { const e = document.getElementById("title"); const cs = getComputedStyle(e); return { style: e.getAttribute("style"), fs: cs.fontSize, ls: cs.letterSpacing, color: cs.color, display: cs.display }; });
  t.ok(after.fs === "32px" && after.ls === "normal" && after.color === "rgb(255, 255, 255)" && after.display === "block", `Reset restores the original styles (${JSON.stringify(after)})`);

  // Keyboard DOM navigation (focus back on page first).
  await page.locator(inHud(".inspector-meta-tag")).first().click().catch(() => {});
  await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
  await page.keyboard.press("ArrowUp");
  await sleep(200);
  const parentTag = (await page.locator(inHud(".inspector-meta-tag")).first().textContent().catch(() => "")).trim();
  t.ok(parentTag === "section", `ArrowUp selects the parent element (got "${parentTag}")`);
  await page.keyboard.press("ArrowDown");
  await sleep(200);
  const childTag = (await page.locator(inHud(".inspector-meta-tag")).first().textContent().catch(() => "")).trim();
  t.ok(childTag === "h1", `ArrowDown selects the first child (got "${childTag}")`);

  // Advertised shortcut in the drawer footer.
  const footer = await page.locator(inHud(".inspector-drawer-footer")).innerText().catch(() => "");
  if (/⌘K/.test(footer)) {
    await page.keyboard.press("Control+k");
    await sleep(250);
    const pal = (await hudState(page)).cmdBackdrops;
    t.warn(pal > 0, "drawer footer advertises ⌘K 'switch tool' but Ctrl/⌘+K opens nothing");
    if (pal) await page.keyboard.press("Escape");
  }

  // Escape: first clears the lock, the footer says "Esc close".
  await page.keyboard.press("Escape");
  await sleep(200);
  hs = await hudState(page);
  t.ok(!hs.highlightVisible, "Escape clears the locked selection highlight");
  t.ok(hs.activeBtns.includes("css-inspector"), "the first Escape only unlocks; the tool stays on");
  t.ok(await page.locator(inHud("#inspector-hint-card")).isVisible(), "unlocking brings the hint card back");
  await escapeExits(t, page, "css-inspector");
  hs = await hudState(page);
  if (hs.activeBtns.includes("css-inspector")) await closeDrawerX(page);
  await assertClean(t, page, base, "after closing CSS Inspector");
  await hover(page, "#card-title");
  t.ok(!(await hudState(page)).highlightVisible, "hovering after close no longer highlights");
});

// ---------------------------------------------------------------------------
test("live-text-editor", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  let hs = await activate(page, "live-text-editor");
  t.ok((await pageState(page)).bodyEditable === "true", "page becomes editable");
  t.ok(hs.drawerVisible && /No edits logged/.test(hs.drawerText), "drawer shows empty edit history");
  const original = await page.locator("#para-1").innerText();

  // Edit a paragraph, then click elsewhere on the page.
  // Click at the start of the paragraph (its right end sits under the drawer).
  const c = await centerOf(page, "#para-1");
  await page.mouse.click(c.box.x + 2, c.box.y + 6);
  await page.keyboard.type("EDITED ");
  await clickAt(page, "#features-heading");
  t.ok(/EDITED/.test(await page.locator("#para-1").innerText()), "clicking into a paragraph and typing changes the page text");
  hs = await hudState(page);
  const logged = /Edits History \(1\)/.test(hs.drawerText);
  t.ok(logged, `edit is logged in the drawer after clicking elsewhere on the page (drawer says "${(hs.drawerText.match(/Edits History \(\d+\)/) || ["?"])[0]}")`);
  // The edit is only recorded when focus leaves <body> for a focusable
  // element; click a form field so the rest of the flow can be exercised.
  if (!logged) {
    await page.locator("#email").click().catch(() => {});
    await sleep(300);
    hs = await hudState(page);
    t.note(`edit history only updates once focus moves to a focusable element (after clicking a form field it says "${(hs.drawerText.match(/Edits History \(\d+\)/) || ["?"])[0]}")`);
  }
  const entry = (hs.drawerText.match(/<(\w+)> modified/) || [])[1];
  t.ok(entry && entry !== "body", `history entry names the edited element (got "<${entry}>")`);
  await t.shot(page, "edited");

  // Undo the single edit.
  const undo = page.locator(inHud(".te-single-restore")).first();
  if (await undo.count()) {
    await undo.click();
    await sleep(300);
    t.ok((await page.locator("#para-1").innerText()) === original, "Undo restores the paragraph text");
    const ps = await pageState(page);
    t.ok(ps.hostPresent && (await hudState(page)).sidebarVisible, "HUD survives Undo (undo must not rewrite the HUD host)");
    // Page event handlers must survive the undo.
    const before = (await pageState(page)).fixture.counterClicks;
    await page.locator("#counter-btn").click({ timeout: 2000 }).catch(() => {});
    await sleep(150);
    const afterClicks = (await pageState(page)).fixture.counterClicks;
    t.ok(afterClicks === before + 1, `page's own click handlers still work after Undo (counter ${before} -> ${afterClicks})`);
  } else {
    t.ok(false, "Undo button available in the history");
  }
  await t.shot(page, "after-undo");
  hs = await hudState(page);
  if (hs.present && hs.activeBtns.includes("live-text-editor")) {
    // Second round: Reset Webpage Text.
    const c2 = await centerOf(page, "#card-text");
    await page.mouse.click(c2.box.x + 2, c2.box.y + 6);
    await page.keyboard.type("X ");
    await page.locator("#email").click().catch(() => {});
    await sleep(300);
    const reset = page.locator(inHud("#te-reset-all-btn"));
    if (await reset.isEnabled().catch(() => false)) {
      await reset.click();
      await sleep(300);
      t.ok(!/^X /.test(await page.locator("#card-text").innerText()), "Reset Webpage Text reverts all edits");
    } else t.ok(false, "Reset Webpage Text enabled after an edit");
    hs = await hudState(page);
    if (hs.present && hs.activeBtns.includes("live-text-editor")) {
      await escapeExits(t, page, "live-text-editor");
      if ((await hudState(page)).activeBtns.includes("live-text-editor")) await closeDrawerX(page).catch(() => {});
      await assertClean(t, page, base, "after closing Text Editor");
    }
  }
  if (!(await hudState(page)).present) t.ok(false, "HUD still present at the end of the text-editor flow (it disappeared)");
});

// ---------------------------------------------------------------------------
test("export-element", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  let hs = await activate(page, "export-element");
  t.ok(hs.drawerVisible && /Export/.test(hs.drawerTitle), "drawer opens (Export Element)");
  await hover(page, "#card", { x: 6, y: 6 });
  hs = await hudState(page);
  t.ok(hs.highlightVisible && /Export: div/.test(hs.labelText), `hover highlights with label (got "${hs.labelText}")`);
  await clickAt(page, "#card", { x: 6, y: 6 });
  const ta = await page.locator(inHud("#export-element-details textarea")).inputValue().catch(() => "");
  t.ok(/class="exported-element"/.test(ta) && /Edge caching/.test(ta), "clicking shows the element's clean HTML");
  await t.shot(page, "selected");

  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 5000 }).catch(() => null),
    clickHud(page, "#export-dl-btn"),
  ]);
  const taAfter = await page.locator(inHud("#export-element-details textarea")).inputValue().catch(() => "");
  t.ok(/Edge caching/.test(taAfter), `drawer still shows the selected element after clicking Download (now shows: ${taAfter.slice(0, 70)})`);
  t.ok(!!dl, "Download HTML/CSS triggers a file download");
  if (dl) {
    t.ok(dl.suggestedFilename() === "exported-div.html", `download filename (${dl.suggestedFilename()})`);
    const p = await dl.path();
    const body = fs.readFileSync(p, "utf8");
    t.ok(/<!DOCTYPE html>/i.test(body) && /Edge caching/.test(body), "downloaded file is a standalone HTML page containing the element");
    t.ok(/border-radius:\s*10px/.test(body), "downloaded file carries the element's computed CSS");
    t.warn(/accent-text|rgb\(220, 38, 38\)/.test(body), "export includes styles of child elements (child <p> red text is lost; only the root's 16 props are exported)");
    fs.copyFileSync(p, path.join(env.outDir, "export-element--download.html"));
  }

  // CodePen: intercept the external POST so the test stays offline.
  let posted = null;
  await env.ctx.route("https://codepen.io/**", (route) => { posted = route.request().postData(); route.fulfill({ status: 200, contentType: "text/html", body: "<h1>codepen stub</h1>" }); });
  const popupP = env.ctx.waitForEvent("page", { timeout: 5000 }).catch(() => null);
  await clickHud(page, "#export-cp-btn");
  const cp = await popupP;
  t.ok(!!cp, "Open in CodePen opens a new tab");
  if (cp) { await cp.waitForLoadState().catch(() => {}); t.ok(/codepen\.io\/pen\/define/.test(cp.url()), `CodePen tab URL (${cp.url()})`); }
  t.ok(posted && /Edge\+caching|Edge%20caching|Edge caching/.test(decodeURIComponent(posted.replace(/\+/g, " "))), "CodePen receives the element's HTML");
  await env.ctx.unroute("https://codepen.io/**");
  t.ok(page.url() === env.url("index.html"), "page did not navigate during export");

  await escapeExits(t, page, "export-element");
  if ((await hudState(page)).activeBtns.length) await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Export Element");
});

// ---------------------------------------------------------------------------
test("image-replacer", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const replUrl = env.url("img/replacement.svg");
  let hs = await activate(page, "image-replacer");
  t.ok(hs.drawerVisible && /Image Swap/.test(hs.drawerTitle), "drawer opens (Image Swap)");

  await hover(page, "#logo");
  hs = await hudState(page);
  t.ok(hs.highlightVisible && /Image Tag/.test(hs.labelText), `hovering an <img> highlights it (label "${hs.labelText}")`);
  await clickAt(page, "#logo");
  hs = await hudState(page);
  t.ok(/logo\.svg/.test(hs.drawerText), "drawer shows the current image source");
  await page.locator(inHud("#repl-url-input")).fill(replUrl);
  await clickHud(page, "#repl-url-btn", { wait: 500 });
  const logo = await page.evaluate(() => { const i = document.getElementById("logo"); return { src: i.currentSrc, w: i.naturalWidth }; });
  t.ok(/replacement\.svg/.test(logo.src) && logo.w > 0, `URL swap replaces the <img> (${logo.src})`);
  await t.shot(page, "logo-swapped");

  // Responsive image with srcset: the visible image must change too.
  await clickAt(page, "#photo-srcset");
  await page.locator(inHud("#repl-url-input")).fill(replUrl);
  await clickHud(page, "#repl-url-btn", { wait: 500 });
  const srcset = await page.evaluate(() => document.getElementById("photo-srcset").currentSrc);
  t.ok(/replacement\.svg/.test(srcset), `swapping an <img srcset> changes what is displayed (currentSrc still ${srcset.split("/").pop()})`);

  // CSS background-image via local file upload.
  await clickAt(page, "#hero", { x: 700, y: 20 });
  hs = await hudState(page);
  t.ok(/hero-bg\.svg/.test(hs.drawerText), "clicking a background-image container opens it for replacement");
  await page.locator(inHud("#repl-file-input")).setInputFiles(path.join(env.fixtures, "img/replacement.svg"));
  await sleep(500);
  const bg = await computed(page, "#hero", "backgroundImage");
  t.ok(/data:image\/svg/.test(bg), "local file upload replaces the background image");
  await t.shot(page, "bg-swapped");

  // A user who swapped the wrong image needs a way back.
  const undoCount = await page.locator(inHud(".drawer-panel button")).filter({ hasText: /undo|restore|revert|reset/i }).count();
  t.warn(undoCount > 0, "drawer offers a way to undo/restore swapped images (undo stack exists in state but has no UI)");

  // Non-image clicks pass through to the page.
  await page.locator("#counter-btn").click();
  t.ok((await pageState(page)).fixture.counterClicks === 1, "non-image elements stay clickable while Image Swap is active");

  await escapeExits(t, page, "image-replacer");
  if ((await hudState(page)).activeBtns.length) await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Image Swap");
});

// ---------------------------------------------------------------------------
test("color-picker", async (t, env) => {
  // Seed a picked-colour history the way the picker stores it.
  await env.sw.evaluate(() => new Promise((r) => chrome.storage.local.set({ colorHistory: ["#DC2626", "#1E40AF", "#FFFFFF"] }, r)));
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const hs = await activate(page, "color-picker");
  t.ok(hs.drawerVisible && /Color Picker/.test(hs.drawerTitle), "drawer opens (Color Picker)");
  t.ok(await page.locator(inHud("#cp-start-picker-btn")).isVisible(), "Pick a colour button visible");
  const supported = await page.evaluate(() => "EyeDropper" in window);
  await clickHud(page, "#cp-start-picker-btn", { wait: 800 });
  // Headless Chromium cancels the native EyeDropper at once; the tool must stay open.
  t.ok((await hudState(page)).activeBtns.includes("color-picker"), "a cancelled EyeDropper leaves the tool open");
  t.cannot(`native EyeDropper (supported=${supported}) is OS-level UI that headless Chromium cannot drive; picking a pixel was not exercised`);
  // History strip.
  const hist = await page.locator(inHud(".cp-history-swatch")).count();
  t.ok(hist === 3, `history strip shows the stored picks (${hist})`);
  await page.locator(inHud('.cp-history-swatch[data-hex="#DC2626"]')).click();
  await sleep(250);
  t.ok((await clipboardText(page)) === "rgb(220, 38, 38)", "clicking a history swatch copies it in the chosen format (rgb)");
  // Contrast checker.
  await page.locator(inHud("#cp-contrast-fg")).fill("#777777");
  await page.locator(inHud("#cp-contrast-bg")).fill("#ffffff");
  await sleep(150);
  let ratio = await page.locator(inHud("#cp-contrast-ratio")).innerText();
  t.ok(ratio === "4.47:1", `contrast ratio of #777 on white is shown to 2 decimals (${ratio})`);
  const badge = (lvl) => page.locator(inHud(`#cp-contrast-badges [data-level="${lvl}"]`)).getAttribute("class");
  t.ok(/fail/.test(await badge("aa")) && /pass/.test(await badge("aa-large")) && /pass/.test(await badge("ui")), "AA normal fails, AA large and UI pass at 4.47:1");
  t.ok(await page.locator(inHud("#cp-contrast-apply")).count() === 1, "suggests the nearest passing text colour");
  await clickHud(page, "#cp-contrast-apply", { wait: 150 });
  ratio = await page.locator(inHud("#cp-contrast-ratio")).innerText();
  t.ok(parseFloat(ratio) >= 4.5, `applying the suggestion reaches AA (${ratio})`);
  // Semi-transparent foreground is composited first: 50% black on white = #808080 (3.94:1).
  await page.locator(inHud("#cp-contrast-fg")).fill("rgba(0, 0, 0, 0.5)");
  await sleep(150);
  ratio = await page.locator(inHud("#cp-contrast-ratio")).innerText();
  t.ok(/^3\.9\d:1$/.test(ratio), `translucent text is composited over the background (${ratio})`);
  // Arm the background slot, then click a history swatch to fill it.
  await page.locator(inHud('.contrast-slot[data-slot="bg"] .sdp-muted')).click();
  await page.locator(inHud('.cp-history-swatch[data-hex="#1E40AF"]')).click();
  await sleep(150);
  t.ok((await page.locator(inHud("#cp-contrast-bg")).inputValue()).toUpperCase() === "#1E40AF", "an armed slot is filled by clicking a swatch");
  // Clear history.
  await clickHud(page, "#cp-history-clear");
  t.ok((await page.locator(inHud(".cp-history-swatch")).count()) === 0, "Clear empties the history");
  const stored = await env.storage("colorHistory");
  t.ok(Array.isArray(stored.colorHistory) && stored.colorHistory.length === 0, "cleared history is saved");
  await t.shot(page, "contrast");
  await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Color Picker");
});

// ---------------------------------------------------------------------------
test("color-palette", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const hs = await activate(page, "color-palette");
  t.ok(hs.drawerVisible && /Color Palette/.test(hs.drawerTitle), "drawer opens (Color Palette)");
  for (const col of ["rgb(220, 38, 38)", "rgb(30, 64, 175)"]) t.ok(hs.drawerText.includes(col), `text colors include ${col}`);
  for (const col of ["rgb(30, 41, 59)", "rgb(255, 255, 255)"]) t.ok(hs.drawerText.includes(col), `background colors include ${col}`);
  await t.shot(page, "palette");
  await page.locator(inHud('.swatch-card[data-color="rgb(220, 38, 38)"]')).first().click();
  await sleep(250);
  t.ok((await clipboardText(page)) === "rgb(220, 38, 38)", "clicking a swatch copies its value");
  t.ok(/Copied color/.test((await hudState(page)).toastText), "toast confirms the copy");
  t.ok(/#[0-9a-f]{6}/i.test(hs.drawerText), "palette also shows HEX values");
  t.ok(/Border colors/i.test(hs.drawerText) && /#E2E8F0/i.test(hs.drawerText), "border colours are collected (card border #E2E8F0)");
  // Hover outlines elements using the colour.
  await page.locator(inHud('[data-group="text"] .swatch-card[data-color="rgb(220, 38, 38)"]')).hover();
  await sleep(150);
  const boxes = await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.querySelectorAll(".sdp-outline-box").length);
  t.ok(boxes >= 1, `hovering a swatch outlines the elements that use it (${boxes})`);
  // Switch format to HEX: label and copy follow it, and it is remembered.
  await page.locator(inHud("#cpal-format")).selectOption("hex");
  await sleep(200);
  await page.locator(inHud('[data-group="text"] .swatch-card[data-color="rgb(220, 38, 38)"]')).click();
  await sleep(250);
  t.ok((await clipboardText(page)) === "#DC2626", "after choosing HEX, clicking copies #DC2626");
  t.ok((await env.storage("colorFormat")).colorFormat === "hex", "format choice is saved in chrome.storage.local");
  await clickHud(page, "#cpal-export-css", { wait: 250 });
  const css = await clipboardText(page);
  t.ok(/:root \{[\s\S]*--color-1: #[0-9A-F]{6};/.test(css), "Export CSS variables copies --color-N custom properties");
  await clickHud(page, "#cpal-export-tw", { wait: 250 });
  t.ok(/colors:[\s\S]*'brand-1': '#/.test(await clipboardText(page)), "Export Tailwind copies a colors object");
  await clickHud(page, "#cpal-export-json", { wait: 250 });
  let json = null;
  try { json = JSON.parse(await clipboardText(page)); } catch (e) {}
  t.ok(json && Array.isArray(json.text) && json.text.some((c) => c.hex === "#DC2626"), "Export JSON copies grouped colours with counts");
  await page.locator(inHud("#cpal-hue")).check();
  await sleep(200);
  t.ok(/All colours by hue/i.test((await hudState(page)).drawerText), "Group by hue shows a single hue-sorted list");
  t.ok(await page.locator(inHud("#cpal-contrast-card")).count() === 1, "palette includes the contrast checker");
  await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Color Palette");
});

// ---------------------------------------------------------------------------
test("fonts-changer", async (t, env) => {
  // Keep the test offline-deterministic: answer the Google Fonts request.
  await env.ctx.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ status: 200, contentType: "text/css", body: "/* stub */" }));
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const hs = await activate(page, "fonts-changer");
  t.ok(hs.drawerVisible && /Font Changer/.test(hs.drawerTitle), "drawer opens (Font Changer)");
  const cards = await page.locator(inHud(".font-card")).count();
  t.ok(cards >= 8, `font cards listed (${cards})`);
  await page.locator(inHud('.font-card[data-font="Lora"]')).click();
  await sleep(300);
  t.ok(/^"?Lora/.test(await computed(page, "body", "fontFamily")), "choosing Lora changes the page body font");
  t.ok(await page.evaluate(() => !!document.getElementById("gfont-lora")), "Google Fonts stylesheet is added for the chosen font");
  await page.locator(inHud('.font-card[data-font="Inter"]')).click();
  await sleep(300);
  t.ok(/^"?Inter/.test(await computed(page, "body", "fontFamily")), "switching to Inter applies Inter");
  const p = await computed(page, "#para-1", "fontFamily");
  t.ok(/Inter/.test(p), "body text paragraphs pick up the new font");
  await t.shot(page, "inter");
  await closeDrawerX(page);
  const linksLeft = await page.evaluate(() => document.querySelectorAll("link[id^='gfont-']").length);
  t.warn(linksLeft === 0, `Google Fonts <link> tags are removed on close (${linksLeft} left in <head>)`);
  await assertClean(t, page, base, "after closing Font Changer");
  await env.ctx.unroute("https://fonts.googleapis.com/**");
});

// ---------------------------------------------------------------------------
test("list-fonts", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const hs = await activate(page, "list-fonts");
  t.ok(hs.drawerVisible && /Fonts/.test(hs.drawerTitle), "drawer opens (Fonts List)");
  for (const f of ["Helvetica Neue", "Georgia", "Courier New"]) t.ok(hs.drawerText.includes(f), `lists font family ${f}`);
  t.ok(/Used on \d+ element/.test(hs.drawerText), "shows usage counts");
  t.warn(/rendered|fallback|Arial/.test(hs.drawerText), "shows which font actually renders (only the first declared family is listed; 'Helvetica Neue' is not installed and falls back)");
  t.ok(/weights \d+/.test(hs.drawerText), "font cards list the weights used");
  t.ok(/Installed system font|Generic family|Browser default/.test(hs.drawerText), "font cards label the font source");
  await t.shot(page, "fonts");
  // Type scale.
  await clickHud(page, "#lf-tab-scale");
  let txt = (await hudState(page)).drawerText;
  t.ok(/32px · 2rem/.test(txt), `type scale lists the 32px heading with its rem value`);
  const firstSize = await page.locator(inHud(".lf-scale-row")).first().innerText();
  t.ok(/^[\s\S]*32px/.test(firstSize), "type scale is sorted largest first");
  await page.locator(inHud(".lf-scale-row")).first().click();
  await sleep(200);
  const outl = await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.querySelectorAll(".sdp-outline-box").length);
  t.ok(outl >= 1, `clicking a scale row outlines matching elements (${outl})`);
  await t.shot(page, "scale");
  // Identify (WhatFont-style).
  await clickHud(page, "#lf-tab-identify");
  await hover(page, "#title");
  const tip = await page.evaluate(() => { const e = document.getElementById("super-webdev-hud-host").shadowRoot.getElementById("lf-identify-tip"); return e && getComputedStyle(e).display !== "none" ? e.innerText : ""; });
  t.ok(/Georgia|Times/.test(tip) && /32px/.test(tip) && /#FFFFFF/i.test(tip), `hovering text shows family, size and colour (${tip.replace(/\s+/g, " ").slice(0, 80)})`);
  await t.shot(page, "identify");
  await page.mouse.click((await centerOf(page, "#title")).x, (await centerOf(page, "#title")).y);
  await sleep(250);
  txt = (await hudState(page)).drawerText;
  t.ok(/h1#title/.test(txt) && /letter-spacing/.test(txt), "clicking pins the details in the panel");
  await clickHud(page, "#lf-copy-css", { wait: 250 });
  const fcss = await clipboardText(page);
  t.ok(/^font: \d+ 32px\/[\d.a-z]+ Georgia/.test(fcss) && /color: #FFFFFF;/i.test(fcss), `Copy CSS gives the font shorthand and colour (${fcss.split("\n")[0]})`);
  await closeDrawerX(page);
  await assertClean(t, page, base, "after closing List Fonts");
});

// ---------------------------------------------------------------------------
test("page-ruler", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  let hs = await activate(page, "page-ruler");
  t.ok(hs.canvasVisible, "ruler canvas shown over the page");
  const pix = (x, y) => page.evaluate(([x, y]) => {
    const c = document.getElementById("super-webdev-hud-host").shadowRoot.querySelector("canvas.ruler-canvas");
    const d = c.getContext("2d").getImageData(Math.round(x * c.width / innerWidth), Math.round(y * c.height / innerHeight), 1, 1).data;
    return Array.from(d);
  }, [x, y]);
  await page.mouse.move(400, 300, { steps: 4 });
  await sleep(100);
  t.ok((await pix(400, 120))[3] > 0, "moving the mouse draws crosshair guide lines");
  // Measure by dragging across page content.
  await page.mouse.move(100, 200);
  await page.mouse.down();
  await page.mouse.move(300, 320, { steps: 6 });
  await sleep(100);
  const edge = await pix(100, 260);
  t.ok(edge[3] > 0 && edge[1] > edge[0], `drag draws a measurement box (edge pixel rgba ${edge.join(",")})`);
  await t.shot(page, "measuring");
  await page.mouse.up();
  const selText = await page.evaluate(() => getSelection().toString());
  t.warn(selText.length === 0, `measuring by drag does not select page text (selected "${selText.slice(0, 40)}")`);
  await page.mouse.move(320, 340, { steps: 2 });
  await sleep(100);
  t.warn((await pix(100, 260))[3] > 0, "measurement stays on screen after releasing the mouse (it vanishes on the next mouse move; Page Ruler Redux keeps it)");
  hs = await escapeExits(t, page, "page-ruler");
  if (hs.activeBtns.length) await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Page Ruler");
  // Clicking a link while the ruler is active.
  await activate(page, "page-ruler");
  const before = page.url();
  await clickAt(page, "#nav-link-docs");
  await sleep(300);
  t.warn(page.url() === before, `clicks while measuring do not activate page links (navigated to ${page.url()})`);
  const readout = async () => (await page.locator(inHud("#ruler-readout")).innerText()).trim();
  // Element mode: hovering shows size, padding and margin.
  await page.keyboard.press("Escape");
  await hover(page, "#card");
  await sleep(100);
  let ro = await readout();
  t.ok(/div#card\.card: [\d.]+ × [\d.]+px · padding 16 16 16 16/.test(ro), `element mode reports box size and padding (${ro})`);
  const cardBox = (await centerOf(page, "#card")).box;
  const padPx = await pix(cardBox.x + 30, cardBox.y + 8);
  t.ok(padPx[3] > 0 && padPx[1] > padPx[2], `padding band is drawn in green inside the element (rgba ${padPx.join(",")})`);
  // Distance mode: anchor #card, hover #card-2 -> 16px flex gap.
  await clickHud(page, "#ruler-mode-distance", { wait: 100 });
  await clickAt(page, "#card", { x: 6, y: 6 });
  await hover(page, "#card-2", { x: 6, y: 6 });
  ro = await readout();
  t.ok(/16px gap horizontally/.test(ro), `distance mode measures the gap between two elements (${ro})`);
  await t.shot(page, "distance");
  // Nested: anchor #card, hover its title -> insets.
  await hover(page, "#card-title");
  ro = await readout();
  t.ok(/inset [\d.]+px top, [\d.]+px right, [\d.]+px bottom, 17px left/.test(ro), `nested elements report insets to each side (${ro})`);
  await clickHud(page, "#ruler-copy-btn", { wait: 200 });
  t.ok((await clipboardText(page)) === ro, "Copy puts the last measurement on the clipboard");
  // Element mode + Alt shows distance to the anchor too.
  await clickHud(page, "#ruler-mode-element", { wait: 100 });
  await page.keyboard.down("Alt");
  await hover(page, "#card-2", { x: 8, y: 8 });
  ro = await readout();
  await page.keyboard.up("Alt");
  t.ok(/16px gap horizontally/.test(ro), `holding Alt in element mode measures to the anchor (${ro})`);
  // Esc clears the anchor first (tool stays active).
  await page.keyboard.press("Escape");
  await sleep(150);
  t.ok((await hudState(page)).activeBtns.includes("page-ruler"), "first Esc clears the anchor without closing the tool");
  // Free draw: arrows nudge the box; Shift+G drops guides.
  await clickHud(page, "#ruler-mode-free", { wait: 100 });
  await page.mouse.move(500, 500);
  await page.mouse.down();
  await page.mouse.move(600, 560, { steps: 5 });
  await page.mouse.up();
  await sleep(100);
  ro = await readout();
  const boxRe = /^([\d.]+) × ([\d.]+)px box at ([\d.]+), ([\d.]+)/;
  const m1 = boxRe.exec(ro);
  t.ok(m1 && Math.abs(m1[1] - 100) <= 8 && Math.abs(m1[2] - 60) <= 8, `free draw measures the dragged box (${ro})`);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  await sleep(100);
  ro = await readout();
  const m2 = boxRe.exec(ro);
  t.ok(m1 && m2 && +m2[3] === +m1[3] + 1 && +m2[4] === +m1[4] + 10, `arrow keys nudge the box by 1px / 10px with Shift (${ro})`);
  await page.mouse.move(700, 650);
  await page.keyboard.press("Shift+G");
  await page.mouse.move(200, 700);
  await sleep(150);
  const guide = await pix(700, 200);
  t.ok(guide[3] > 0 && guide[2] > guide[0], `Shift+G drops a vertical guide at the cursor (rgba ${guide.join(",")})`);
  await clickHud(page, "#ruler-clear-guides", { wait: 150 });
  await page.mouse.move(200, 700);
  await sleep(100);
  t.ok((await pix(700, 200))[3] === 0, "Clear guides removes them");
  const dpr = await page.evaluate(() => { const c = document.getElementById("super-webdev-hud-host").shadowRoot.querySelector("canvas.ruler-canvas"); return c.width / innerWidth; });
  t.ok(dpr === (await page.evaluate(() => devicePixelRatio)), `canvas backing store uses devicePixelRatio (${dpr})`);
  await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Page Ruler (second run)");
});

// ---------------------------------------------------------------------------
test("page-outliner", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const hs = await activate(page, "page-outliner");
  t.ok(hs.drawerVisible && /Outliner/.test(hs.drawerTitle), "drawer opens (Page Outliner)");
  const opts = await page.locator(inHud("#outliner-color-select option")).evaluateAll((els) => els.map((o) => ({ v: o.value, t: o.textContent, sel: o.selected })));
  const def = opts.find((o) => o.sel);
  t.ok(def && def.v === "rgba(94, 234, 212, 0.65)" && /^Teal Accent \(Default\)$/.test(def.t), `default colour is labelled as the teal it draws (${def && def.t})`);
  t.ok(!opts.some((o) => /purple|indigo/i.test(o.t)), `colour labels match their values (${opts.map((o) => o.t).join(", ")})`);
  t.ok((await computed(page, "#card", "outlineColor")) === "rgba(94, 234, 212, 0.65)", "the default outline is the teal accent");
  t.ok((await computed(page, "#card", "outlineStyle")) === "dashed", "every element gets a dashed outline");
  await t.shot(page, "outlined");
  await page.locator(inHud("#outliner-color-select")).selectOption("rgba(110, 231, 168, 0.65)");
  await sleep(150);
  t.ok((await computed(page, "#card", "outlineColor")) === "rgba(110, 231, 168, 0.65)", "changing the outline color applies it");
  await page.locator(inHud("#outliner-color-select")).selectOption("random");
  await sleep(150);
  t.ok((await computed(page, "#card", "outlineStyle")) === "dashed", "random palette still outlines elements");
  t.warn((await computed(page, "#title", "outlineStyle")) === "dashed", "random palette outlines headings too (only a fixed tag list gets random colors)");
  await closeDrawerX(page);
  t.ok((await computed(page, "#card", "outlineStyle")) === "none", "outlines removed when the tool closes");
  await assertClean(t, page, base, "after closing Page Outliner");
});

// ---------------------------------------------------------------------------
test("move-element", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  let hs = await activate(page, "move-element");
  t.ok(hs.drawerVisible && /Move/.test(hs.drawerTitle), "drawer opens (Move Element)");
  const r0 = await page.locator("#card").boundingBox();
  await clickAt(page, "#card", { x: 8, y: 8 });
  hs = await hudState(page);
  t.ok(/Ready to move/.test(hs.labelText), `clicking selects the element (label "${hs.labelText}")`);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("ArrowDown");
  await sleep(100);
  let r1 = await page.locator("#card").boundingBox();
  t.ok(Math.round(r1.x - r0.x) === 30 && Math.round(r1.y - r0.y) === 1, `arrow keys nudge the element (dx ${Math.round(r1.x - r0.x)}, dy ${Math.round(r1.y - r0.y)})`);
  // Drag.
  await page.mouse.move(r1.x + 20, r1.y + 20);
  await page.mouse.down();
  await page.mouse.move(r1.x + 70, r1.y + 40, { steps: 6 });
  await page.mouse.up();
  await sleep(200);
  const r2 = await page.locator("#card").boundingBox();
  t.ok(Math.round(r2.x - r1.x) === 50 && Math.round(r2.y - r1.y) === 20, `dragging moves the element (dx ${Math.round(r2.x - r1.x)}, dy ${Math.round(r2.y - r1.y)})`);
  await t.shot(page, "moved");
  // Is it still selected after the drag? (A drag ends with a click event.)
  await page.keyboard.press("ArrowRight");
  await sleep(100);
  const r3 = await page.locator("#card").boundingBox();
  const stillSelected = Math.round(r3.x - r2.x) === 1;
  t.warn(stillSelected, "element stays selected after a drag so it can be nudged with arrows (the drag's mouseup click releases it)");
  if (stillSelected) await page.keyboard.press("Escape");
  await sleep(200);
  hs = await hudState(page);
  t.ok(/Moved components \(1\)/.test(hs.drawerText), `move recorded in drawer history (${(hs.drawerText.match(/Moved components \(\d+\)/) || ["?"])[0]})`);
  await clickHud(page, ".move-single-restore").catch(() => {});
  const r4 = await page.locator("#card").boundingBox();
  t.ok(Math.abs(r4.x - r0.x) < 1 && Math.abs(r4.y - r0.y) < 1, "Reset returns the element to its original position");
  // Links don't navigate while moving.
  await clickAt(page, "#nav-link-pricing");
  t.ok(page.url() === env.url("index.html"), "clicking a link selects it instead of navigating");
  await page.keyboard.press("Escape");
  await escapeExits(t, page, "move-element");
  if ((await hudState(page)).activeBtns.length) await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Move Element");
  t.ok(await page.evaluate(() => document.getElementById("nav-link-pricing").style.outline === ""), "selection outline removed from page element");
});

// ---------------------------------------------------------------------------
test("delete-element", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  let hs = await activate(page, "delete-element");
  t.ok(hs.drawerVisible && /Delete/.test(hs.drawerTitle), "drawer opens (Delete Element)");
  await hover(page, "#promo", { x: 6, y: 6 });
  hs = await hudState(page);
  t.ok(hs.highlightVisible && /Delete: div/.test(hs.labelText), `hover shows delete highlight (label "${hs.labelText}")`);
  await clickAt(page, "#promo", { x: 6, y: 6 });
  t.ok(await isHidden(page, "#promo"), "clicking removes the element from view");
  await clickAt(page, "#card-2", { x: 6, y: 6 });
  t.ok(await isHidden(page, "#card-2"), "a second element can be removed");
  hs = await hudState(page);
  t.ok(/Hidden components \(2\)/.test(hs.drawerText), "drawer lists 2 hidden elements");
  await t.shot(page, "two-deleted");
  await page.locator(inHud('.del-single-restore[data-idx="0"]')).click();
  await sleep(200);
  t.ok(!(await isHidden(page, "#promo")), "Restore brings the element back");
  await page.keyboard.press("Control+z");
  await sleep(200);
  t.warn(!(await isHidden(page, "#card-2")), "Ctrl+Z undoes the last delete (no keyboard undo; VisBug supports it)");
  // Clicking empty page background must not blank the page.
  await page.mouse.move(1000, 700);
  await page.mouse.click(1000, 700);
  await sleep(250);
  const ps = await pageState(page);
  const target = await page.evaluate(() => { const e = document.elementFromPoint(1000, 700); return e ? e.tagName : null; });
  t.ok(ps.bodyDisplay !== "none" && ps.htmlDisplay !== "none", `clicking empty page background does not hide <body>/<html> (body display ${ps.bodyDisplay}, html display ${ps.htmlDisplay}, point now hits ${target})`);
  hs = await hudState(page);
  t.ok(hs.sidebarVisible, "HUD still visible after clicking empty background");
  await t.shot(page, "after-blank-click");
  if (ps.bodyDisplay === "none" || ps.htmlDisplay === "none") return;
  await escapeExits(t, page, "delete-element");
  if ((await hudState(page)).activeBtns.length) await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Delete Element");
});

// ---------------------------------------------------------------------------
test("extract-images", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  let hs = await activate(page, "extract-images");
  t.ok(hs.drawerVisible && /Extract Images/.test(hs.drawerTitle), "drawer opens (Extract Images)");
  await sleep(500);
  const srcs = await page.evaluate(() => Array.from(document.getElementById("super-webdev-hud-host").shadowRoot.querySelectorAll(".img-card img")).map((i) => i.getAttribute("src")));
  const has = (re) => srcs.some((s) => re.test(s));
  t.ok(has(/logo\.svg$/) && has(/photo\.png$/) && has(/photo-1x\.svg$/), "finds <img> images");
  t.ok(has(/hero-bg\.svg$/), "finds CSS background-images");
  t.ok(has(/favicon\.png$/), "finds the favicon");
  t.ok(has(/^data:image\/svg/), "finds inline SVGs");
  t.ok(has(/og-image\.svg$/), "finds the og:image / twitter:image (declared with a site-relative URL)");
  t.warn(has(/photo-2x\.svg$/), "finds high-res srcset candidates (2x)");
  const count = parseInt(await page.locator(inHud("#img-count-slot")).innerText(), 10);
  t.ok(count === srcs.length && count >= 6, `count badge matches the grid (${count})`);
  // Layout: every control stays inside the drawer (QA: download buttons and
  // the search box ran past the drawer edge; the grid left empty space below).
  const layout = await page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const content = root.getElementById("drawer-content-slot");
    const cr = content.getBoundingClientRect();
    const cs = getComputedStyle(content);
    const left = cr.left + content.clientLeft + parseFloat(cs.paddingLeft);
    const right = cr.left + content.clientLeft + content.clientWidth - parseFloat(cs.paddingRight);
    const over = [];
    for (const sel of ["#img-search-input", ".img-chip", ".img-card", ".img-card button", "#extract-dl-all-btn", "#img-bg-toggle"]) {
      for (const el of root.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > right + 1 || r.left < left - 1)) over.push(`${sel} [${Math.round(r.left)}-${Math.round(r.right)}]`);
      }
    }
    return { over, left: Math.round(left), right: Math.round(right), gridMaxHeight: getComputedStyle(root.getElementById("images-grid-slot")).maxHeight };
  });
  t.ok(layout.over.length === 0, `image cards, chips and buttons fit inside the drawer (${layout.left}-${layout.right})${layout.over.length ? ": " + layout.over.slice(0, 4).join(", ") : ""}`);
  t.ok(layout.gridMaxHeight === "none", `grid uses the drawer's full height (max-height ${layout.gridMaxHeight})`);
  await clickHud(page, "#img-bg-toggle", { wait: 100 });
  const bgMode = await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.querySelector(".img-tool").dataset.bg);
  t.ok(bgMode === "light", `preview background toggles so dark icons stay visible (mode ${bgMode})`);
  await t.shot(page, "grid");
  // Type filter.
  await page.locator(inHud('.type-filter-chip[data-type="Background"]')).click();
  await sleep(200);
  const bgOnly = await page.locator(inHud(".img-card")).count();
  t.ok(bgOnly === 1, `Background filter shows only background images (${bgOnly})`);
  const chips = await page.locator(inHud(".type-filter-chip")).allInnerTexts();
  t.warn(chips.some((c) => /svg/i.test(c)), `filter chips cover every detected type (no "SVG" chip; chips: ${chips.join("/")})`);
  await page.locator(inHud('.type-filter-chip[data-type="All"]')).click();
  await page.locator(inHud("#img-search-input")).fill("logo");
  await sleep(200);
  t.ok((await page.locator(inHud(".img-card")).count()) === 1, "search narrows the grid");
  // Record the filenames the extension asks chrome.downloads for (Playwright
  // renames files on disk, so DownloadItem.filename is not the requested name).
  await env.sw.evaluate(() => {
    if (!self.__dlPatched) {
      const orig = chrome.downloads.download.bind(chrome.downloads);
      self.__dlRequests = [];
      chrome.downloads.download = (opts, cb) => { self.__dlRequests.push({ url: String(opts.url).slice(0, 80), filename: opts.filename }); return orig(opts, cb); };
      self.__dlPatched = true;
    }
    self.__dlRequests = [];
  });
  // Download one.
  await page.locator(inHud(".extract-img-dl-btn")).first().click();
  let dls = [];
  for (let i = 0; i < 20 && !dls.length; i++) { await sleep(250); dls = await env.downloads(); }
  t.ok(dls.length === 1, `per-image download starts a browser download (${dls.length})`);
  const reqs = await env.sw.evaluate(() => self.__dlRequests);
  if (reqs[0]) {
    const wanted = path.extname(reqs[0].url.split("?")[0]) || ".png";
    t.warn(path.extname(reqs[0].filename) === wanted, `downloaded file keeps the source's extension (${reqs[0].url.split("/").pop()} requested as "${reqs[0].filename}")`);
  }
  // Download all.
  await page.locator(inHud("#img-search-input")).fill("");
  await sleep(200);
  await env.eraseDownloads();
  await clickHud(page, "#extract-dl-all-btn");
  await sleep(count * 150 + 2500);
  dls = await env.downloads();
  t.ok(dls.length === count, `Download all downloads every listed image (${dls.length}/${count})`);
  const bad = dls.filter((d) => d.error);
  t.ok(bad.length === 0, `downloads complete without errors${bad.length ? " (" + bad.map((b) => b.error).join(",") + ")" : ""}`);
  await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Extract Images");
});

// ---------------------------------------------------------------------------
test("take-screenshot", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  // Record the filenames requested from chrome.downloads (Playwright renames files on disk).
  await env.sw.evaluate(() => {
    if (!self.__dlPatched) {
      const orig = chrome.downloads.download.bind(chrome.downloads);
      chrome.downloads.download = (opts, cb) => { self.__dlRequests.push({ url: String(opts.url).slice(0, 80), filename: opts.filename }); return orig(opts, cb); };
      self.__dlPatched = true;
    }
    self.__dlRequests = [];
  });
  let hs = await activate(page, "take-screenshot");
  t.ok(hs.drawerVisible && /Screenshot/.test(hs.drawerTitle), "drawer opens (Screenshot)");
  const dlP = page.waitForEvent("download", { timeout: 6000 }).catch(() => null);
  await clickHud(page, "#ss-action-capture-btn");
  let src = null;
  for (let i = 0; i < 20 && !src; i++) {
    await sleep(250);
    src = await page.evaluate(() => { const i = document.getElementById("super-webdev-hud-host").shadowRoot.querySelector("img[src^='data:image/png']"); return i ? i.src : null; });
  }
  hs = await hudState(page);
  let why = "";
  if (!src) why = await env.sw.evaluate(() => new Promise((r) => chrome.tabs.captureVisibleTab(null, { format: "png" }, () => r(chrome.runtime.lastError ? chrome.runtime.lastError.message : "ok"))));
  t.ok(!!src, `capture produces a preview image${src ? "" : ` (user sees toast "${hs.toastText.replace(/\s+/g, " ")}"; captureVisibleTab says: ${why} — the HUD never grants activeTab, so capture only works after the user has clicked the toolbar icon on this tab)`}`);
  await t.shot(page, "preview");
  if (src) {
    fs.writeFileSync(path.join(env.outDir, "take-screenshot--captured.png"), Buffer.from(src.split(",")[1], "base64"));
    // Does the capture include the HUD? Sample the sidebar's center.
    const sb = hs.sidebarRect;
    const px = await page.evaluate(async ([s, x, y]) => {
      const img = new Image(); img.src = s; await img.decode();
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
      const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      const k = img.width / innerWidth;
      return Array.from(g.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data);
    }, [src, sb.x + sb.w / 2, sb.y + 20]);
    t.warn(rgbDistance(px, [248, 250, 252]) < 30, `captured image excludes the Inspectr sidebar/drawer (pixel under sidebar is rgb(${px.slice(0, 3).join(",")}), page bg is rgb(248,250,252))`);
  }
  const dl = await dlP;
  const dls = await env.downloads();
  const saveBtn = await page.locator(inHud("button")).filter({ hasText: /download|save/i }).count();
  t.ok(!!dl || dls.length > 0 || saveBtn > 0, "the screenshot can be saved (no download happened and the preview has only 'Close Preview')");
  const reqs = await env.sw.evaluate(() => self.__dlRequests || []);
  t.ok(reqs.some((d) => /^Inspectr\/127\.0\.0\.1-\d{8}-\d{6}\.png$/.test(d.filename)), `download is named <host>-<yyyyMMdd-HHmmss>.png (${reqs.map((d) => d.filename).join(", ")})`);
  const close = page.locator(inHud("button")).filter({ hasText: "Close Preview" });
  if (await close.count()) { await close.click(); await sleep(200); }
  t.ok(!(await page.evaluate(() => !!document.getElementById("super-webdev-hud-host").shadowRoot.querySelector("img[src^='data:image/png']"))), "Close Preview removes the preview");

  const previewSize = async (timeoutMs = 12000) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const r = await page.evaluate(() => { const i = document.getElementById("super-webdev-hud-host").shadowRoot.querySelector("#ss-preview-slot img"); return i && i.naturalWidth ? { w: i.naturalWidth, h: i.naturalHeight } : null; });
      if (r) return r;
      await sleep(200);
    }
    return null;
  };
  const clearPreview = async () => { const c = page.locator(inHud("#ss-close-preview")); if (await c.count()) await c.click(); await sleep(150); };
  const dprK = await page.evaluate(() => devicePixelRatio);

  // Full page: scroll and stitch. The page is 1400px+ tall in an 800px viewport.
  await page.evaluate(() => window.scrollTo(0, 123));
  const docH = await page.evaluate(() => document.documentElement.scrollHeight);
  await clickHud(page, "#ss-full-btn", { wait: 100 });
  let sz = await previewSize();
  t.ok(sz && Math.abs(sz.h - docH * dprK) <= 2 && sz.w === 1280 * dprK, `full-page capture covers the whole page (${JSON.stringify(sz)}, page ${docH}px)`);
  t.ok((await page.evaluate(() => window.scrollY)) === 123, "scroll position is restored after a full-page capture");
  await t.shot(page, "full-page");
  if (sz) {
    const bottom = await page.evaluate(async () => {
      const i = document.getElementById("super-webdev-hud-host").shadowRoot.querySelector("#ss-preview-slot img");
      const c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight;
      const g = c.getContext("2d"); g.drawImage(i, 0, 0);
      const f = document.getElementById("footer").getBoundingClientRect();
      const y = Math.round((f.top + scrollY + 5) * devicePixelRatio);
      return Array.from(g.getImageData(30, y, 1, 1).data);
    });
    t.ok(rgbDistance(bottom, [248, 250, 252]) < 30, `stitched image contains the page bottom (footer area pixel rgb(${bottom.slice(0, 3)}))`);
  }
  // Copy image.
  await clickHud(page, "#ss-copy", { wait: 400 });
  const clipTypes = await page.evaluate(async () => { try { const items = await navigator.clipboard.read(); return items.flatMap((i) => i.types); } catch (e) { return ["ERR " + e.message]; } });
  t.ok(clipTypes.includes("image/png"), `Copy image puts a PNG on the clipboard (${clipTypes.join(",")})`);
  await clearPreview();

  // Element capture: pick #card, padding off.
  await clickHud(page, "#ss-element-btn", { wait: 100 });
  const cb = (await hover(page, "#card")).box;
  t.ok((await hudState(page)).highlightVisible, "element mode highlights the hovered element");
  await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2);
  sz = await previewSize();
  t.ok(sz && Math.abs(sz.w - cb.width * dprK) <= 2 && Math.abs(sz.h - cb.height * dprK) <= 2, `element capture is cropped to the element (${JSON.stringify(sz)} vs ${Math.round(cb.width)}x${Math.round(cb.height)})`);
  t.ok(!(await page.evaluate(() => window.__fixture.counterClicks || window.__fixture.linkClicks)), "picking the element does not click the page");
  await clearPreview();

  // Region capture: drag 200x100.
  await clickHud(page, "#ss-region-btn", { wait: 100 });
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(500, 400, { steps: 5 });
  await page.mouse.up();
  sz = await previewSize();
  t.ok(sz && Math.abs(sz.w - 200 * dprK) <= 2 && Math.abs(sz.h - 100 * dprK) <= 2, `region capture matches the dragged rectangle (${JSON.stringify(sz)})`);
  t.ok(!(await page.evaluate(() => !!document.getElementById("super-webdev-hud-host").shadowRoot.getElementById("ss-region-overlay"))), "region overlay is removed after the capture");
  await t.shot(page, "region");
  await clearPreview();
  await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Screenshot");
});

// ---------------------------------------------------------------------------
test("tech-stack", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  await activate(page, "tech-stack");
  const hs = await waitForTechProbe(page);
  t.ok(hs.drawerVisible && /Stack/.test(hs.drawerTitle), "drawer opens (Site Stack)");
  t.ok(/jQuery/.test(hs.drawerText), "detects jQuery");
  t.ok(/Bootstrap/.test(hs.drawerText), "detects Bootstrap");
  for (const fp of ["React", "Vue", "Angular", "WordPress", "Shopify", "Next.js"]) t.ok(!hs.drawerText.includes(fp), `no false positive: ${fp}`);
  t.ok(/3\.7\.1/.test(hs.drawerText), "shows the jQuery version read from the page global (window.jQuery.fn.jquery, via the MAIN-world probe)");
  t.ok(/confirmed|likely/.test(hs.drawerText), "results carry a confidence label");
  t.ok(!/Tailwind/.test(hs.drawerText), "no false positive: Tailwind (no --tw- variables on the page)");
  await clickHud(page, "#ts-copy-list", { wait: 250 });
  const list = await clipboardText(page);
  t.ok(/- jQuery 3\.7\.1 \(confirmed\)/.test(list) && /Bootstrap/.test(list), `Copy as list copies the grouped technologies (${list.replace(/\n/g, " | ").slice(0, 90)})`);
  await t.shot(page, "stack");
  await closeDrawerX(page);
  await assertClean(t, page, base, "after closing Tech Stack");
  // Strict signals: class names alone are not evidence; CSS variables and markers are.
  const p2 = await env.openPage(t, env.url("tech.html"));
  await activate(p2, "tech-stack");
  const h2 = await waitForTechProbe(p2);
  const tx = h2.drawerText;
  t.ok(h2.drawerVisible && /Identified web technologies/.test(tx), "drawer opens on a page with @position-try rules (GitHub crash regression)");
  t.ok(!/Tool Details|Select a tool/.test(tx), "no empty placeholder drawer");
  t.ok(!t.errors.some((e) => /startsWith|cssVarPrefixes/.test(e.text || "")), "no TypeError from the stylesheet scan");
  t.ok(/Tailwind CSS/.test(tx), "detects Tailwind from --tw- custom properties");
  t.ok(/Angular[\s\S]{0,4}17\.3\.1/.test(tx), "reads the Angular version from ng-version");
  t.ok(/WordPress[\s\S]{0,4}6\.4\.2/.test(tx), "reads the WordPress version from the generator meta tag");
  for (const fp of ["Bootstrap", "React", "Vue"]) t.ok(!tx.includes(fp), `no false positive from class names: ${fp}`);
  await t.shot(p2, "strict-signals");

  // Page globals and runtime markers (react.dev, vuejs.org, MDN style).
  const p3 = await env.openPage(t, env.url("tech-globals.html"));
  await activate(p3, "tech-stack");
  const h3 = await waitForTechProbe(p3);
  const t3 = h3.drawerText;
  const techCard = (name) => p3.evaluate((n) => {
    const el = document.getElementById("super-webdev-hud-host").shadowRoot.querySelector(`[data-tech="${n}"]`);
    return el ? el.innerText : "";
  }, name);
  t.ok(/runtime marker/.test(await techCard("React")), `detects React from its root container marker (got "${(await techCard("React")).replace(/\s+/g, " ")}")`);
  t.ok(/3\.5\.13/.test(await techCard("Vue.js")), `detects Vue.js and reads its version from the mounted app (got "${(await techCard("Vue.js")).replace(/\s+/g, " ")}")`);
  t.ok(/2\.0\.0-alpha\.17/.test(await techCard("VitePress")), "turns the VitePress generator meta into a detection with its version");
  t.ok(/implied by VitePress/.test(await techCard("Vite")), "VitePress implies Vite");
  t.ok(/4\.2\.0/.test(await techCard("Lit")), "detects Lit from litElementVersions");
  t.ok(!!(await techCard("webpack")), "detects webpack from its chunk global");
  t.ok(!/Shopify/.test(t3), "a throwing page getter is not a detection");
  t.ok(!/Reading page scripts/.test(t3), "probe finishes (status line cleared)");
  await t.shot(p3, "globals");
});

// Waits until the Tech Stack drawer has merged the MAIN-world probe results.
async function waitForTechProbe(page) {
  for (let i = 0; i < 20; i++) {
    const hs = await hudState(page);
    if (hs.drawerVisible && !/Reading page scripts/.test(hs.drawerText)) return hs;
    await sleep(150);
  }
  return hudState(page);
}

// ---------------------------------------------------------------------------
test("seo-meta", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const hs = await activate(page, "seo-meta");
  const txt = hs.drawerText;
  t.ok(hs.drawerVisible && /SEO/.test(hs.drawerTitle), "drawer opens (SEO Meta)");
  t.ok(txt.includes("Acme Cloud - Fast, secure hosting for modern teams"), "shows page title");
  t.ok(/Page Title \(50 chars\)/.test(txt), "title length is correct (50)");
  t.ok(txt.includes("Acme Cloud gives modern product teams"), "shows meta description");
  t.ok(txt.includes("https://acme.example/"), "uses the canonical URL in the search preview");
  t.ok(/Detected 1 H1/.test(txt), "counts H1 tags");
  for (const h of ["Features", "Gallery", "Contact", "Edge caching"]) t.ok(txt.includes(h), `heading outline includes "${h}"`);
  t.warn(/og:title|og:image|Open Graph/i.test(txt), "shows Open Graph / Twitter card tags (og:title, og:image are present on the page but not shown)");
  t.warn(/index, follow|robots/i.test(txt), "shows robots directive (read but never rendered)");
  await t.shot(page, "seo");
  await closeDrawerX(page);
  await assertClean(t, page, base, "after closing SEO Meta");
});

// ---------------------------------------------------------------------------
test("a11y-audit", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const hs = await activate(page, "a11y-audit");
  const txt = hs.drawerText;
  t.ok(hs.drawerVisible && hs.drawerTitle === "A11y Audit", `drawer opens with the tool's name (title "${hs.drawerTitle}")`);
  const num = (re) => { const m = txt.match(re); return m ? parseInt(m[1], 10) : null; };
  const alt = num(/Found (\d+) image\(s\) lacking/);
  const btn = num(/Found (\d+) button\(s\)/);
  const inp = num(/Found (\d+) input field/);
  t.ok(alt !== null && alt >= 1, `flags the image without alt (reports ${alt})`);
  t.warn(alt === 1, `decorative images with alt="" are not flagged (reports ${alt} missing-alt; expected 1 — alt="" is valid WCAG for decorative images)`);
  t.ok(btn === 1, `flags the icon-only button with no accessible name (reports ${btn})`);
  t.ok(inp === 1, `flags the input that only has a placeholder (reports ${inp})`);
  t.warn(/contrast/i.test(txt), "checks color contrast (no contrast audit; axe/Lighthouse check it)");
  await sleep(400);
  let full = (await hudState(page)).drawerText;
  t.ok(/Found \d+ text element\(s\) below the minimum contrast/.test(full), "contrast scan finishes and reports its result");
  t.ok(/needs manual review/i.test(full), "text over the hero background image is marked for manual review");
  t.ok(/\d+ errors/.test(full) && /\d+ warnings/.test(full) && /\d+ checks passed/.test(full), "score summary shows errors, warnings and passes");
  t.ok(/does not replace a full manual WCAG review/.test(full), "footer says the audit is an automated subset");
  // Locate: clicking an issue scrolls to it and highlights it.
  const row = page.locator(inHud('details[data-check="label"] .a11y-item')).first();
  await page.evaluate(() => window.scrollTo(0, 0));
  await row.click();
  await sleep(300);
  const st = await hudState(page);
  const inView = await page.evaluate(() => { const r = document.getElementById("unlabeled").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  t.ok(inView && st.highlightVisible, "clicking an issue scrolls to the element and highlights it");
  await page.locator(inHud("#a11y-show-all")).check();
  await sleep(200);
  const badges = await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.querySelectorAll(".sdp-outline-badge").length);
  t.ok(badges >= 1, `"Show all on page" draws numbered badges (${badges})`);
  await t.shot(page, "a11y");
  await clickHud(page, "#a11y-copy-report", { wait: 250 });
  const md = await clipboardText(page);
  t.ok(/^# Accessibility report/.test(md) && /input#unlabeled/.test(md), "Copy report copies a Markdown report");
  await closeDrawerX(page);
  await assertClean(t, page, base, "after closing A11y Audit");
  t.ok(!(await page.evaluate(() => !!document.getElementById("super-webdev-hud-host").shadowRoot.querySelector(".sdp-outline-badge"))), "badges are removed when the audit closes");
  // A page with many problems.
  const p2 = await env.openPage(t, env.url("a11y.html"));
  await activate(p2, "a11y-audit");
  await sleep(400);
  const tx = (await hudState(p2)).drawerText;
  const count = async (id) => p2.locator(inHud(`details[data-check="${id}"] .a11y-item`)).count();
  t.ok(await count("headings") === 1 && /skips from h2 to h4/.test(tx), "flags the h2 -> h4 heading skip");
  t.ok(await count("lang") === 1, "flags the missing html[lang]");
  t.ok(await count("duplicate-id") === 1 && /Duplicate id "dup"/.test(tx), "flags the duplicate id");
  t.ok(await count("tabindex") === 1, "flags the positive tabindex");
  t.ok(await count("frame-title") === 1, "flags the iframe without a title");
  t.ok(await count("link-name") === 1, "flags the empty link");
  t.ok(await count("main") === 1, "flags the missing main landmark");
  t.ok(await count("viewport") === 1 && /user-scalable=no/.test(tx), "flags user-scalable=no");
  t.ok(await count("contrast") === 1 && /#low-contrast|p#low-contrast/.test(tx), "flags the low-contrast grey text");
  t.ok(await count("button-name") === 0, "hidden and aria-hidden buttons are not reported");
  await t.shot(p2, "problems");
});

// ---------------------------------------------------------------------------
test("responsive-viewer", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  let hs = await activate(page, "responsive-viewer");
  t.ok(hs.rvVisible, "full-screen responsive overlay opens");
  t.ok(hs.activeBtns.includes("responsive-viewer"), "sidebar marks Responsive Viewer active");
  const frameCount = () => page.locator(inHud("#responsive-viewer-overlay iframe")).count();
  t.ok((await frameCount()) === 3, "three device frames by default");
  await sleep(1500);
  const loaded = page.frames().filter((f) => f !== page.mainFrame() && f.url().startsWith(env.origin));
  let withContent = 0;
  for (const f of loaded) if (await f.locator("#title").count().catch(() => 0)) withContent++;
  t.ok(withContent === 3, `each device frame renders the page (${withContent}/3)`);
  // While open, one session rule lets this tab frame its own origin, and only that.
  const rvRules = () => env.sw.evaluate(() => chrome.declarativeNetRequest.getSessionRules());
  const tabId = await env.sw.evaluate((u) => chrome.tabs.query({}).then((tabs) => (tabs.find((x) => x.url === u) || {}).id), page.url());
  let rules = await rvRules();
  t.ok(rules.length === 1 && rules[0].id === tabId && JSON.stringify(rules[0].condition.tabIds) === JSON.stringify([tabId])
    && JSON.stringify(rules[0].condition.resourceTypes) === '["sub_frame"]' && rules[0].condition.urlFilter === `|${env.origin}/`,
    `frame-header rule is scoped to this tab, sub-frames and the page origin (${JSON.stringify(rules.map((r) => r.condition))})`);
  // Device headers: 4-digit sizes fully visible, names on one line, nothing spilling out.
  await clickHud(page, "#rv-add-device-btn", { wait: 150 });
  await page.locator(inHud('.rv-cat-item[data-id="desktop-1080p"]')).click();
  await sleep(400);
  const layout = await page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const inputs = Array.from(root.querySelectorAll(".rv-dim-input")).map((i) => ({ v: i.value, clipped: i.scrollWidth > i.clientWidth + 1 }));
    const names = Array.from(root.querySelectorAll(".rv-device-name")).map((n) => ({ t: n.textContent, h: n.getBoundingClientRect().height, clipped: n.scrollWidth > n.clientWidth + 1 }));
    const headers = Array.from(root.querySelectorAll(".rv-frame-wrapper")).map((w) => {
      const hd = w.querySelector(".rv-frame-header");
      return hd.scrollWidth <= hd.clientWidth + 1 && Array.from(hd.querySelectorAll("*")).every((c) => c.getBoundingClientRect().right <= w.getBoundingClientRect().right + 1);
    });
    const slot = root.getElementById("rv-frames-slot");
    slot.scrollLeft = slot.scrollWidth;
    const wrappers = root.querySelectorAll(".rv-frame-wrapper");
    const last = wrappers[wrappers.length - 1].getBoundingClientRect();
    const sr = slot.getBoundingClientRect();
    const reachable = last.right <= sr.right && last.left >= sr.left;
    slot.scrollLeft = 0;
    return { inputs, names, headers, reachable };
  });
  t.ok(layout.inputs.length === 8 && layout.inputs.every((i) => !i.clipped), `width/height inputs show the whole value (${layout.inputs.map((i) => i.v + (i.clipped ? "!" : "")).join(",")})`);
  t.ok(layout.names.every((n) => n.h < 20 && !n.clipped), `device names fit on one line (${layout.names.map((n) => `${n.t}:${Math.round(n.h)}px`).join(", ")})`);
  t.ok(layout.headers.every(Boolean), `device header bars stay inside their frame width (${layout.headers.join(",")})`);
  t.ok(layout.reachable, "the last frame can be scrolled fully into view (no frame runs off the right edge)");
  await t.shot(page, "devices");
  await page.locator(inHud(".rv-close-btn")).last().click();
  await sleep(300);
  await clickHud(page, "#rv-add-device-btn", { wait: 150 });
  await page.locator(inHud(".rv-cat-item")).first().click();
  await sleep(300);
  t.ok((await frameCount()) === 4, "Add device adds a frame");
  const dims = async () => page.locator(inHud(".rv-dim-input")).evaluateAll((els) => els.slice(0, 2).map((e) => e.value));
  const d0 = await dims();
  await page.locator(inHud(".rv-rotate-btn")).first().click();
  await sleep(300);
  const d1 = await dims();
  t.ok(d0[0] === d1[1] && d0[1] === d1[0], `rotate swaps width/height (${d0.join("x")} -> ${d1.join("x")})`);
  await page.locator(inHud(".rv-close-btn")).first().click();
  await sleep(300);
  t.ok((await frameCount()) === 3, "closing a device removes its frame");
  // Sync scroll.
  const frames = page.frames().filter((f) => f !== page.mainFrame());
  if (frames.length >= 2) {
    await frames[0].evaluate(() => window.scrollTo(0, 400)).catch(() => {});
    await sleep(400);
    const ys = [];
    for (const f of frames) ys.push(await f.evaluate(() => scrollY).catch(() => -1));
    t.ok(ys.filter((y) => y > 0).length >= 2, `Sync Scroll mirrors scrolling to other devices (scrollY: ${ys.join(",")})`);
  }
  await page.keyboard.press("Escape");
  await sleep(300);
  hs = await hudState(page);
  t.warn(!hs.rvVisible, "Escape closes the viewer (the close button is labelled 'Esc close')");
  if (hs.rvVisible) await clickHud(page, "#rv-exit-btn");
  hs = await hudState(page);
  t.ok(!hs.rvVisible && !hs.activeBtns.length, "close button hides the overlay and deactivates the tool");
  t.ok((await rvRules()).length === 0, "closing the viewer removes the frame-header rule");
  await activate(page, "responsive-viewer");
  t.ok((await hudState(page)).rvVisible, "viewer re-opens");
  await sleep(300);
  t.ok((await rvRules()).length === 1, "re-opening restores the frame-header rule");
  await clickHud(page, "#rv-exit-btn");
  await assertClean(t, page, base, "after closing Responsive Viewer");
  // Closing the viewer in the middle of a resize drag must not leave the
  // drag's document listeners behind.
  await activate(page, "responsive-viewer");
  await sleep(500);
  const h = await centerOf(page, inHud(".rv-resize-handle"));
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await page.mouse.move(h.x + 40, h.y + 30, { steps: 4 });
  await page.keyboard.press("Escape");
  await sleep(300);
  if ((await hudState(page)).rvVisible) await clickHud(page, "#rv-exit-btn");
  await assertClean(t, page, base, "after closing Responsive Viewer mid-drag");
  await page.mouse.up();
  t.ok((await rvRules()).length === 0, "frame-header rule removed after closing mid-drag");
  // Navigating the tab away also drops the rule.
  await activate(page, "responsive-viewer");
  await sleep(300);
  t.ok((await rvRules()).length === 1, "rule present before navigating away");
  await page.goto("about:blank");
  await sleep(300);
  t.ok((await rvRules()).length === 0, "navigating the tab to another origin removes the frame-header rule");
});

// ---------------------------------------------------------------------------
test("settings", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  let hs = await activate(page, "settings");
  t.ok(hs.settingsVisible, "settings modal opens");
  const about = await page.locator(inHud("#settings-content-pane")).innerText();
  t.ok(/About Inspectr/.test(about), "About pane shown first");
  const manifestVersion = JSON.parse(fs.readFileSync(path.join(env.repo, "manifest.json"), "utf8")).version;
  t.ok(about.includes(`Version ${manifestVersion}`), `About shows the manifest version (${manifestVersion})`);
  t.ok(!/unlocked|Free ·|license/i.test(about), "About has no leftover paid-tier wording");
  t.ok(/full-page/.test(about) && /Keyboard/.test(about), "About lists what the tools do and the keyboard shortcuts");
  await t.shot(page, "about");
  await page.locator(inHud('.settings-nav-btn[data-tab="appearance"]')).click();
  await sleep(200);
  await page.locator(inHud('select[data-setting="sidebarPosition"]')).selectOption("left");
  await sleep(400);
  hs = await hudState(page);
  t.ok(/sidebar-left/.test(hs.sidebarClasses), "Sidebar Position = Left docks the sidebar left");
  t.ok((await env.storage("sidebarPosition")).sidebarPosition === "left", "position persisted to storage");
  await page.locator(inHud('select[data-setting="sidebarPosition"]')).selectOption("right");
  await sleep(300);
  await page.locator(inHud('.settings-nav-btn[data-tab="color-picker"]')).click();
  await sleep(200);
  await page.locator(inHud('select[data-setting="colorFormat"]')).selectOption("rgb");
  await sleep(300);
  t.ok((await env.storage("colorFormat")).colorFormat === "rgb", "Color format setting persists");
  await t.shot(page, "color-pane");
  // Static check: is each persisted setting read anywhere outside settings.js?
  const srcDir = path.join(env.repo, "src");
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith(".js") && !p.endsWith("settings.js")) files.push(fs.readFileSync(p, "utf8")); } };
  walk(srcDir);
  const all = files.join("\n");
  const keys = ["colorFormat", "colorAutoCopy", "extractBgImages", "extractMetaTags", "screenshotFormat", "screenshotAutoDownload", "exportInlineCSS", "cssHighlightBoxModel", "deleteConfirm"];
  const dead = keys.filter((k) => !all.includes(k));
  t.ok(dead.length === 0, `every setting the user can change has an effect (${dead.length}/${keys.length} are saved but never read by any tool: ${dead.join(", ")})`);
  await page.keyboard.press("Escape");
  await sleep(250);
  t.warn(!(await hudState(page)).settingsVisible, "Escape closes the settings modal");
  if ((await hudState(page)).settingsVisible) await clickHud(page, "#settings-close-btn");
  hs = await hudState(page);
  t.ok(!hs.settingsVisible && !hs.activeBtns.length, "close (X) hides settings and deactivates");
  await assertClean(t, page, base, "after closing Settings");
  // Reopen and turn off from settings.
  await activate(page, "settings");
  t.ok(/About Inspectr/.test(await page.locator(inHud("#settings-content-pane")).innerText()), "re-opening resets to About");
  await page.locator(inHud('.settings-nav-btn[data-tab="appearance"]')).click();
  await clickHud(page, "#settings-deactivate-btn", { wait: 500 });
  t.ok(!(await pageState(page)).hostPresent, "'Turn Off WebDev Pro' in settings removes the HUD");
  t.ok((await env.storage("hudEnabled")).hudEnabled === false, "turn-off persisted");
});

// ---------------------------------------------------------------------------
test("command-palette", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  await page.mouse.click(600, 760);
  await page.keyboard.press("Control+Shift+P");
  await sleep(300);
  let hs = await hudState(page);
  t.ok(hs.cmdBackdrops === 1, "Ctrl+Shift+P opens the command palette");
  const focused = await page.evaluate(() => { const r = document.getElementById("super-webdev-hud-host").shadowRoot; return r.activeElement ? r.activeElement.id : null; });
  t.ok(focused === "cmd-search-input", `search box is focused so the user can type immediately (focused: ${focused})`);
  if (focused !== "cmd-search-input") await page.locator(inHud("#cmd-search-input")).click();
  await t.shot(page, "open");
  // Completeness.
  const ids = await page.locator(inHud(".cmd-item")).evaluateAll((els) => els.map((e) => e.dataset.id));
  const missing = TOOL_IDS.filter((id) => !ids.includes(id));
  t.warn(missing.length === 0, `palette lists every tool (missing: ${missing.join(", ")})`);
  await page.keyboard.type("ruler");
  await sleep(150);
  const items = await page.locator(inHud(".cmd-item")).allInnerTexts();
  t.ok(items.length === 1 && /Page Ruler/.test(items[0]), `typing filters the list (${items.length} items)`);
  await page.keyboard.press("Enter");
  await sleep(400);
  hs = await hudState(page);
  t.ok(hs.cmdBackdrops === 0 && hs.activeBtns.join() === "page-ruler", "Enter runs the selected tool and closes the palette");
  // Arrow navigation.
  await page.keyboard.press("Control+Shift+P");
  await sleep(250);
  if ((await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.activeElement?.id)) !== "cmd-search-input") await page.locator(inHud("#cmd-search-input")).click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await sleep(400);
  hs = await hudState(page);
  t.ok(hs.activeBtns.join() === "fonts-changer", `ArrowDown x2 + Enter runs the third command (active: ${hs.activeBtns.join()})`);
  t.ok(!hs.canvasVisible, "switching via palette tears down the previous tool (ruler canvas hidden)");
  // Escape and no-match.
  await page.keyboard.press("Control+Shift+P");
  await sleep(250);
  await page.locator(inHud("#cmd-search-input")).fill("zzzz");
  await sleep(150);
  t.ok(/No commands/.test(await page.locator(inHud("#cmd-list-slot")).innerText()), "no-match message shown");
  await page.locator(inHud("#cmd-search-input")).press("ArrowDown");
  await page.locator(inHud("#cmd-search-input")).press("Enter");
  await page.locator(inHud("#cmd-search-input")).press("Escape");
  await sleep(200);
  t.ok((await hudState(page)).cmdBackdrops === 0, "Escape closes the palette");
  // Double shortcut.
  await page.keyboard.press("Control+Shift+P");
  await sleep(150);
  await page.keyboard.press("Control+Shift+P");
  await sleep(250);
  const n = (await hudState(page)).cmdBackdrops;
  t.warn(n <= 1, `pressing the shortcut twice does not stack palettes (${n} open)`);
  // Click outside closes (all of them).
  for (let i = 0; i < n; i++) { await page.mouse.click(20, 780); await sleep(150); }
  t.ok((await hudState(page)).cmdBackdrops === 0, "clicking outside closes the palette");
  // Sidebar button.
  await clickHud(page, "#sbtn-cmd-palette");
  t.ok((await hudState(page)).cmdBackdrops === 1, "sidebar palette button opens the palette");
  await page.locator(inHud("#cmd-search-input")).fill("diagnostics");
  await sleep(150);
  t.ok((await page.locator(inHud(".cmd-item")).count()) >= 3, "category search works (Diagnostics)");
  await page.mouse.click(20, 780);
  await sleep(150);
  // Browser command (open-command-palette) works from a collapsed sidebar,
  // where the page-level Ctrl+Shift+P is left to the page.
  await clickHud(page, "#sbtn-collapse", { wait: 400 });
  const k = await shortcutHijacked(page, "Control+Shift+P");
  t.ok(k.reached && !k.prevented && (await hudState(page)).cmdBackdrops === 0, "Ctrl+Shift+P keydown is left to the page while the sidebar is hidden");
  await env.command(page, "open-command-palette");
  hs = await hudState(page);
  t.ok(hs.cmdBackdrops === 1 && hs.sidebarVisible, "open-command-palette command opens the palette (and the sidebar) from a collapsed state");
  await page.keyboard.type("seo");
  await page.keyboard.press("Enter");
  await sleep(400);
  t.ok((await hudState(page)).activeBtns.join() === "seo-meta", "a tool picked in the command-opened palette runs");
});

// ---------------------------------------------------------------------------
test("sidebar-toggle", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  await page.mouse.click(600, 760);
  let hs = await hudState(page);
  t.ok(hs.sidebarVisible, "sidebar visible initially");
  await page.keyboard.press("Control+Shift+E");
  await sleep(400);
  hs = await hudState(page);
  t.ok(!hs.sidebarVisible && hs.reopenVisible, `Ctrl+Shift+E on the page hides a visible sidebar (visible=${hs.sidebarVisible})`);
  // While hidden, the page keeps its own Ctrl+Shift+E; showing it again is
  // the browser command's job.
  const k = await shortcutHijacked(page, "Control+Shift+E");
  t.ok(k.reached && !k.prevented && !(await hudState(page)).sidebarVisible, "Ctrl+Shift+E keydown is left to the page while the sidebar is hidden");
  await env.command(page, "toggle-sidebar");
  hs = await hudState(page);
  t.ok(hs.sidebarVisible, "toolbar command (toggle-sidebar) shows it again");
  await t.shot(page, "visible");
  // Background command path (chrome.commands -> message).
  const tabId = await env.sw.evaluate((u) => new Promise((r) => chrome.tabs.query({ url: u }, (tabs) => r(tabs[0] && tabs[0].id))), env.url("index.html"));
  await env.sw.evaluate((id) => chrome.tabs.sendMessage(id, { action: "toggleSidebarShortcut" }), tabId);
  await sleep(400);
  t.ok(!(await hudState(page)).sidebarVisible, "browser command (toggle-sidebar) hides the sidebar");
  await env.sw.evaluate((id) => chrome.tabs.sendMessage(id, { action: "toggleSidebarShortcut" }), tabId);
  await sleep(400);
  t.ok((await hudState(page)).sidebarVisible, "browser command shows it again");
  // Collapse button + reopen tab.
  await clickHud(page, "#sbtn-collapse", { wait: 400 });
  hs = await hudState(page);
  t.ok(!hs.sidebarVisible && hs.reopenVisible, "collapse button hides the sidebar and shows the edge tab");
  await t.shot(page, "collapsed");
  await clickHud(page, ".reopen-tab", { wait: 400 });
  t.ok((await hudState(page)).sidebarVisible, "edge tab brings the sidebar back");
  // Hiding the sidebar while a click-intercepting tool is active.
  await activate(page, "delete-element");
  await page.keyboard.press("Control+Shift+E");
  await sleep(400);
  await clickAt(page, "#card-2", { x: 6, y: 6 });
  t.warn(!(await isHidden(page, "#card-2")), "hiding the sidebar pauses the active tool (Delete still erases clicked elements with no visible UI)");
  await env.command(page, "toggle-sidebar");
  // Dock position persists across reload.
  await clickHud(page, "#sbtn-settings-position", { wait: 400 });
  hs = await hudState(page);
  t.ok(/sidebar-left/.test(hs.sidebarClasses), "dock button moves the sidebar to the left");
  const sr = hs.sidebarRect;
  t.ok(sr && sr.x < 100, `sidebar actually sits on the left edge (x=${sr && Math.round(sr.x)})`);
  await page.reload();
  await page.waitForTimeout(800);
  t.ok(!(await pageState(page)).hostPresent, "after reload the sidebar waits to be opened (auto-show is off)");
  await env.openSidebar(page);
  hs = await hudState(page);
  t.ok(/sidebar-left/.test(hs.sidebarClasses), "dock position persists after reload");
  await activate(page, "seo-meta");
  hs = await hudState(page);
  t.ok(hs.drawerRect && hs.drawerRect.x < 640, `drawer opens next to a left-docked sidebar (x=${hs.drawerRect && Math.round(hs.drawerRect.x)})`);
  await t.shot(page, "left-docked");
});

// ---------------------------------------------------------------------------
test("collapse-and-auto-show", async (t, env) => {
  // Settings > Appearance exposes "Show the sidebar on every page".
  const page = await env.openPage(t, env.url("index.html"));
  await activate(page, "settings");
  await page.locator(inHud('.settings-nav-btn[data-tab="appearance"]')).click();
  await sleep(200);
  const box = page.locator(inHud('input[data-setting="autoShowSidebar"]'));
  t.ok(await box.count() === 1 && !(await box.isChecked()), "settings offer an auto-show switch, off by default");
  await box.check();
  await sleep(300);
  t.ok((await env.storage("autoShowSidebar")).autoShowSidebar === true, "auto-show persisted");
  await clickHud(page, "#settings-close-btn");
  // Auto-show mounts the sidebar on load.
  await page.reload();
  await sleep(1200);
  let hs = await hudState(page);
  t.ok(hs.present && hs.sidebarVisible, "with auto-show on, the sidebar appears on page load");
  // Collapsing is remembered.
  await clickHud(page, "#sbtn-collapse", { wait: 400 });
  t.ok((await env.storage("sidebarCollapsed")).sidebarCollapsed === true, "collapsed state persisted");
  await page.reload();
  await sleep(1200);
  hs = await hudState(page);
  t.ok(hs.present && !hs.sidebarVisible && hs.reopenVisible, `a collapsed sidebar comes back collapsed (visible=${hs.sidebarVisible}, tab=${hs.reopenVisible})`);
  await t.shot(page, "restored-collapsed");
  // An explicit open always shows it, and that is remembered too.
  await env.command(page, "toggle-sidebar");
  t.ok((await hudState(page)).sidebarVisible, "toolbar command expands a restored-collapsed sidebar");
  t.ok((await env.storage("sidebarCollapsed")).sidebarCollapsed === false, "expanded state persisted");
  await page.reload();
  await sleep(1200);
  hs = await hudState(page);
  t.ok(hs.present && hs.sidebarVisible, "an expanded sidebar comes back expanded");
  // Explicit open on a new page wins over a remembered collapse.
  await clickHud(page, "#sbtn-collapse", { wait: 400 });
  await env.sw.evaluate(() => new Promise((r) => chrome.storage.local.set({ autoShowSidebar: false }, r)));
  const p2 = await env.openPage(t, env.url("other.html"));
  t.ok((await hudState(p2)).sidebarVisible, "opening the sidebar on demand shows it even if it was collapsed elsewhere");
});

// ---------------------------------------------------------------------------
test("tool-list-overflow", async (t, env) => {
  const page = await env.openPage(t, env.url("index.html"));
  await page.setViewportSize({ width: 1366, height: 650 });
  await sleep(500);
  const info = () => page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const list = root.querySelector(".sidebar-pinned");
    const wrap = root.querySelector(".sidebar-scroll-wrap");
    const vis = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0; };
    const up = root.getElementById("sbtn-scroll-up");
    const down = root.getElementById("sbtn-scroll-down");
    const lr = list.getBoundingClientRect();
    const btns = Array.from(list.querySelectorAll(".sidebar-btn"));
    const fully = btns.filter((b) => { const r = b.getBoundingClientRect(); return r.top >= lr.top - 1 && r.bottom <= lr.bottom + 1; }).length;
    const panel = root.querySelector(".sidebar-panel").getBoundingClientRect();
    return {
      overflow: list.scrollHeight > list.clientHeight + 1,
      scrollTop: list.scrollTop,
      scrollbar: (() => { const rail = root.querySelector(".sidebar-scroll-rail"); const th = root.querySelector(".sidebar-scroll-thumb"); return vis(rail) && vis(th) ? Math.round(th.getBoundingClientRect().height) : 0; })(),
      thumbTop: Math.round(root.querySelector(".sidebar-scroll-thumb").getBoundingClientRect().top),
      wrapOverflowing: wrap.classList.contains("overflowing"),
      fadeTop: list.classList.contains("fade-top"),
      fadeBottom: list.classList.contains("fade-bottom"),
      upVisible: vis(up), upDisabled: up.disabled,
      downVisible: vis(down), downDisabled: down.disabled,
      fully, total: btns.length,
      panelFits: panel.top >= 0 && panel.bottom <= innerHeight,
    };
  });
  let s = await info();
  t.ok(s.panelFits, "sidebar fits inside a 1366x650 window");
  t.ok(s.overflow, `at 1366x650 the tool list overflows (${s.fully}/${s.total} tools fully visible)`);
  t.ok(s.wrapOverflowing && s.downVisible && !s.downDisabled, "a 'more tools below' chevron is shown");
  t.ok(s.fadeBottom && !s.fadeTop, "the bottom edge fades to show the list continues; the top does not");
  t.ok(s.scrollbar > 0, `a thin scroll indicator is visible (thumb ${s.scrollbar}px)`);
  const thumbTop0 = s.thumbTop;
  t.ok(s.upVisible && s.upDisabled, "the up chevron is present but inactive at the top");
  await t.shot(page, "1366x650-top");
  // Mouse wheel scrolls the list.
  const lb = await page.locator(inHud(".sidebar-pinned")).boundingBox();
  await page.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2);
  await page.mouse.wheel(0, 120);
  await sleep(600);
  s = await info();
  t.ok(s.scrollTop > 0 && s.fadeTop, `mouse wheel scrolls the tool list (scrollTop ${s.scrollTop})`);
  t.ok(s.thumbTop > thumbTop0, "the scroll indicator follows the list");
  await page.evaluate(() => { document.getElementById("super-webdev-hud-host").shadowRoot.querySelector(".sidebar-pinned").scrollTop = 0; });
  await sleep(200);
  // Chevron reaches the last tool, which is then clickable.
  for (let i = 0; i < 8; i++) {
    s = await info();
    if (s.downDisabled) break;
    await clickHud(page, "#sbtn-scroll-down", { wait: 500 });
  }
  s = await info();
  t.ok(s.downDisabled && !s.upDisabled && !s.fadeBottom, "the down chevron scrolls to the end of the list");
  const last = await page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const list = root.querySelector(".sidebar-pinned").getBoundingClientRect();
    const b = root.getElementById("sbtn-responsive-viewer").getBoundingClientRect();
    const hit = root.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return { inside: b.top >= list.top - 1 && b.bottom <= list.bottom + 1, hit: !!(hit && hit.closest && hit.closest("#sbtn-responsive-viewer")) };
  });
  t.ok(last.inside && last.hit, "the last tool (Responsive Viewer) is fully visible and on top after scrolling");
  await t.shot(page, "1366x650-bottom");
  await clickHud(page, "#sbtn-a11y-audit", { wait: 500 });
  t.ok((await hudState(page)).activeBtns.join() === "a11y-audit", "a tool near the end of the list is clickable");
  // Tall window: everything fits, no affordances.
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 1400 });
  await sleep(500);
  s = await info();
  t.ok(!s.overflow && !s.downVisible && !s.upVisible && !s.fadeBottom, `when every tool fits, no chevrons or fades are shown (${s.fully}/${s.total})`);
  await page.setViewportSize({ width: 1280, height: 800 });
});

// ---------------------------------------------------------------------------
test("tool-names", async (t, env) => {
  // One name per tool: sidebar tooltip, popup, command palette, drawer title, toast.
  const page = await env.openPage(t, env.url("index.html"));
  const popupNames = Object.fromEntries((await popupTools(env, t)).map((x) => [x.id, x.name]));
  const sidebarNames = await page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    return Object.fromEntries(Array.from(root.querySelectorAll(".sidebar-pinned .sidebar-btn")).map((b) => [b.id.replace(/^sbtn-/, ""), { tip: b.querySelector(".sidebar-tip").textContent.trim(), title: b.title }]));
  });
  await page.mouse.click(600, 760);
  await page.keyboard.press("Control+Shift+P");
  await sleep(250);
  const paletteNames = Object.fromEntries(await page.locator(inHud(".cmd-item")).evaluateAll((els) => els.map((e) => [e.dataset.id, e.firstElementChild.textContent.replace(/^\S+\s+/, "").trim()])));
  await page.keyboard.press("Escape");
  const bad = [];
  for (const tool of TOOL_IDS.filter((x) => x !== "settings")) {
    const name = sidebarNames[tool] && sidebarNames[tool].tip;
    if (!name) { bad.push(`${tool}: no sidebar tooltip`); continue; }
    if (sidebarNames[tool].title !== name) bad.push(`${tool}: title "${sidebarNames[tool].title}" vs tooltip "${name}"`);
    if (popupNames[tool] !== name) bad.push(`${tool}: popup "${popupNames[tool]}" vs sidebar "${name}"`);
    if (paletteNames[tool] !== name) bad.push(`${tool}: palette "${paletteNames[tool]}" vs sidebar "${name}"`);
    if (tool === "responsive-viewer") continue; // full-screen overlay, no drawer or toast
    const hs = await activate(page, tool);
    if (hs.drawerTitle !== name) bad.push(`${tool}: drawer "${hs.drawerTitle}" vs sidebar "${name}"`);
    if (hs.toastText !== `${name} on`) bad.push(`${tool}: toast "${hs.toastText}"`);
    await page.keyboard.press("Escape");
    await sleep(150);
    if ((await hudState(page)).activeBtns.length) { await page.keyboard.press("Escape"); await sleep(150); }
  }
  t.ok(bad.length === 0, `every tool has one name everywhere${bad.length ? " (" + bad.join("; ") + ")" : ""}`);
  for (const [id, name] of [["tech-stack", "Tech Stack"], ["list-fonts", "List Fonts"], ["page-outliner", "Page Outliner"], ["a11y-audit", "A11y Audit"]]) {
    t.ok(sidebarNames[id] && sidebarNames[id].tip === name, `${id} is called "${name}"`);
  }
}, { timeout: 120000 });

// ---------------------------------------------------------------------------
test("drawer-readability", async (t, env) => {
  // Help text in tool panels: >= 12px and WCAG AA (4.5:1) against the drawer,
  // composited over both a white and a black page (worst cases for the glass).
  const page = await env.openPage(t, env.url("index.html"));
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
  const problems = [];
  for (const tool of ["css-inspector", "page-outliner", "list-fonts", "a11y-audit", "image-replacer", "export-element", "move-element"]) {
    await activate(page, tool);
    const data = await page.evaluate(() => {
      const root = document.getElementById("super-webdev-hud-host").shadowRoot;
      const drawer = root.querySelector(".drawer-panel");
      const parse = (c) => { const m = c.match(/[\d.]+/g).map(Number); return [m[0], m[1], m[2], m.length > 3 ? m[3] : 1]; };
      const bg = parse(getComputedStyle(drawer).backgroundColor);
      const sel = ".drawer-subtitle, .drawer-content .sdp-muted, .drawer-content .audit-card-desc, .drawer-content p, .drawer-content [style*='--text-secondary'][style*='font-size']";
      const items = Array.from(drawer.querySelectorAll(sel)).filter((el) => el.offsetParent && (el.innerText || "").trim().length > 12 && !el.closest(".seo-preview-box"));
      return { bg, items: items.map((el) => { const cs = getComputedStyle(el); return { text: el.innerText.trim().slice(0, 40), size: parseFloat(cs.fontSize), color: parse(cs.color) }; }) };
    });
    if (!data.items.length) problems.push(`${tool}: no help text found`);
    for (const it of data.items) {
      if (it.size < 12) problems.push(`${tool}: "${it.text}" is ${it.size}px`);
      for (const [pageName, pageBg] of [["white", [255, 255, 255]], ["black", [0, 0, 0]]]) {
        const bg = over(data.bg, pageBg);
        const fg = over(it.color, bg);
        const r = ratio(fg, bg);
        if (r < 4.5) problems.push(`${tool}: "${it.text}" ${r.toFixed(2)}:1 on a ${pageName} page`);
      }
    }
    if (tool === "css-inspector") await t.shot(page, "css-inspector-light-page");
    await page.keyboard.press("Escape");
    await sleep(150);
  }
  t.ok(problems.length === 0, `drawer help text is >= 12px with AA contrast on light and dark pages${problems.length ? " (" + problems.slice(0, 6).join("; ") + ")" : ""}`);
});

// ---------------------------------------------------------------------------
test("drawer-min-text", async (t, env) => {
  // Every tool's drawer text is at least 12px, and nothing in it is wider than
  // the drawer. One fresh page per tool so tools cannot leak into each other.
  const measure = (page) => page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const drawer = root.querySelector(".drawer-panel");
    if (!drawer || getComputedStyle(drawer).display === "none") return null;
    const dr = drawer.getBoundingClientRect();
    const small = [];
    let overflow = null;
    const walk = document.createTreeWalker(drawer, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (!n.data.trim() || !el || el.closest("style, script")) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === "hidden") continue;
      // Page-content previews reproduce the page's own sizes on purpose.
      if (el.closest(".seo-preview-box, .lf-scale-row, .font-sample")) continue;
      const fs = parseFloat(cs.fontSize);
      if (fs < 12) small.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} ${fs}px "${n.data.trim().slice(0, 24)}"`);
    }
    for (const el of drawer.querySelectorAll(".font-card, .swatch-card, .audit-card")) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > dr.right + 1 && !overflow) overflow = `${el.className} ends at ${Math.round(r.right)} > drawer ${Math.round(dr.right)}`;
    }
    return { small, overflow };
  });
  const problems = [];
  const overflows = [];
  for (const tool of LISTED_TOOL_IDS) {
    const meta = getToolMeta(tool);
    if (meta.permissions && meta.permissions.length) continue; // gated behind a permission page
    const page = await env.openPage(t, env.url("index.html"));
    if (tool === "list-fonts") {
      // A long system font stack, as GitHub uses, must not widen the cards.
      await page.evaluate(() => {
        const p = document.createElement("p");
        p.textContent = "Monospace stack sample";
        p.style.fontFamily = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", "DejaVu Sans Mono", monospace';
        document.body.appendChild(p);
      });
    }
    await activate(page, tool);
    await sleep(tool === "extract-images" || tool === "color-palette" ? 600 : 250);
    const m = await measure(page);
    if (m) {
      if (m.small.length) problems.push(`${tool}: ${m.small.length} below 12px, e.g. ${m.small.slice(0, 2).join("; ")}`);
      if (m.overflow) overflows.push(`${tool}: ${m.overflow}`);
    }
    await page.keyboard.press("Escape").catch(() => {});
    await page.close().catch(() => {});
  }
  t.ok(problems.length === 0, `every tool's drawer text is at least 12px${problems.length ? " (" + problems.slice(0, 8).join(" | ") + ")" : ""}`);
  t.ok(overflows.length === 0, `no card is wider than the drawer${overflows.length ? " (" + overflows.join(" | ") + ")" : ""}`);

  // Sidebar category labels: 12px and the whole label fits its button.
  const page = await env.openPage(t, env.url("index.html"));
  const cats = await page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    return Array.from(root.querySelectorAll(".sidebar-cat")).map((b) => {
      const span = b.querySelector("span");
      const br = b.getBoundingClientRect();
      const sr = span.getBoundingClientRect();
      // The label must fit its button, and the button the tool list (which
      // clips sideways), so nothing is cut off and no sideways scroll appears.
      const lr = b.closest(".sidebar-pinned").getBoundingClientRect();
      return { label: span.textContent, size: parseFloat(getComputedStyle(b).fontSize), fits: sr.left >= br.left - 0.5 && sr.right <= br.right + 0.5 && br.left >= lr.left - 0.5 && br.right <= lr.right + 0.5 };
    });
  });
  t.ok(cats.length >= 5, `sidebar shows category labels (${cats.length})`);
  const badCats = cats.filter((c) => c.size < 12 || !c.fits);
  const sideways = await page.evaluate(() => { const l = document.getElementById("super-webdev-hud-host").shadowRoot.querySelector(".sidebar-pinned"); return l.scrollWidth - l.clientWidth; });
  t.ok(sideways <= 0, `the tool list does not scroll sideways (${sideways}px)`);
  t.ok(badCats.length === 0, `sidebar category labels are at least 12px and fit their button${badCats.length ? " (" + badCats.map((c) => `${c.label} ${c.size}px${c.fits ? "" : " clipped"}`).join(", ") + ")" : ""}`);
  await t.shot(page, "sidebar-labels");
});

// ---------------------------------------------------------------------------
test("page-state-preserved", async (t, env) => {
  // Turning a tool off must not reset page state the extension never set.
  const page = await env.openPage(t, env.url("index.html"));
  await page.evaluate(() => { document.body.contentEditable = "true"; document.getElementById("card-title").style.outline = "3px solid rgb(255, 0, 0)"; });
  for (const tool of ["css-inspector", "page-ruler", "delete-element"]) {
    await activate(page, tool);
    await page.keyboard.press("Escape");
    await sleep(150);
    if ((await hudState(page)).activeBtns.length) { await page.keyboard.press("Escape"); await sleep(150); }
  }
  t.ok((await pageState(page)).bodyEditable === "true", "a page that is itself contentEditable stays editable after tools are turned off");
  // Text Editor restores the page's own value, whatever it was.
  await activate(page, "live-text-editor");
  t.ok((await pageState(page)).bodyEditable === "true", "Text Editor makes the page editable");
  await closeDrawerX(page);
  t.ok((await pageState(page)).bodyEditable === "true", "Text Editor leaves an already-editable page editable");
  await page.evaluate(() => document.body.removeAttribute("contenteditable"));
  await activate(page, "live-text-editor");
  await closeDrawerX(page);
  t.ok(await page.evaluate(() => !document.body.hasAttribute("contenteditable")), "Text Editor removes the contenteditable it added");
  // Move Element: selecting an element with its own inline outline keeps it.
  await activate(page, "move-element");
  await clickAt(page, "#card-title");
  await closeDrawerX(page);
  const outline = await page.evaluate(() => document.getElementById("card-title").style.outline);
  t.ok(/3px/.test(outline) && /solid/.test(outline) && /255, 0, 0|red/.test(outline), `Move Element keeps the element's own inline outline (got "${outline}")`);
});

// ---------------------------------------------------------------------------
test("dock-swap", async (t, env) => {
  // Switching the dock side with a tool open: the panel moves with the toolbar
  // and nothing is left showing on the old side.
  const page = await env.openPage(t, env.url("index.html"));
  await activate(page, "css-inspector");
  await hover(page, "#card");
  t.ok((await hudState(page)).tooltipVisible, "inspector tooltip shows while hovering a card");
  await clickHud(page, "#sbtn-settings-position", { wait: 120 });
  let hs = await hudState(page);
  t.ok(/sidebar-left/.test(hs.sidebarClasses) && hs.sidebarRect.x < 100, "toolbar moves to the left edge");
  t.ok(hs.drawerVisible, "the open tool panel stays open after switching sides");
  t.ok(hs.drawerRect && hs.drawerRect.x < 200, `the panel sits next to the toolbar on the left (x=${hs.drawerRect && Math.round(hs.drawerRect.x)})`);
  t.ok(!hs.tooltipVisible && !hs.highlightVisible, "no hover tooltip or highlight is left on the right side");
  await t.shot(page, "docked-left");
  // A real mouse move brings hover inspection back. (#card is now under the
  // panel on the left, so hover the right-hand card.)
  await hover(page, "#promo");
  hs = await hudState(page);
  t.ok(hs.tooltipVisible, "hover inspection resumes once the mouse moves");
  await clickHud(page, "#sbtn-settings-position", { wait: 120 });
  hs = await hudState(page);
  t.ok(/sidebar-right/.test(hs.sidebarClasses) && hs.drawerVisible && hs.drawerRect.x > 600, "switching back moves toolbar and panel to the right together");
  t.ok(!hs.tooltipVisible, "no tooltip is left on the left side");
});

test("power-off-persistence", async (t, env) => {
  // Power-off matters for users who chose to show the sidebar on every page.
  await env.sw.evaluate(() => new Promise((r) => chrome.storage.local.set({ autoShowSidebar: true }, r)));
  const page = await env.openPage(t, env.url("index.html"));
  await activate(page, "page-outliner");
  await clickHud(page, "#sbtn-power", { wait: 500 });
  let ps = await pageState(page);
  t.ok(!ps.hostPresent, "power button removes the HUD");
  t.ok((await computed(page, "#card", "outlineStyle")) === "none", "power-off also tears down the active tool (outlines gone)");
  t.ok((await env.storage("hudEnabled")).hudEnabled === false, "off state persisted");
  await page.reload();
  await sleep(1500);
  t.ok(!(await pageState(page)).hostPresent, "HUD stays off after reload");
  await page.goto(env.url("other.html"));
  await sleep(1500);
  t.ok(!(await pageState(page)).hostPresent, "HUD stays off on another page");
  const p2 = await env.openPage(t, env.url("index.html"), { hud: false });
  await sleep(1500);
  t.ok(!(await pageState(p2)).hostPresent, "HUD stays off in a new tab");
  await p2.close();
  await page.bringToFront();
  await page.mouse.click(600, 600);
  const k = await shortcutHijacked(page, "Control+Shift+E");
  t.ok(k.reached && !k.prevented && !(await pageState(page)).hostPresent, "while off, Ctrl+Shift+E on the page is left to the page");
  await env.command(page, "toggle-sidebar");
  await sleep(400);
  let hs = await hudState(page);
  t.ok(hs.present && hs.sidebarVisible, "toolbar command (Ctrl+Shift+E) turns the HUD back on");
  t.ok((await env.storage("hudEnabled")).hudEnabled === true, "on state persisted");
  await page.reload();
  t.ok(await (async () => { await sleep(1200); return (await hudState(page)).present; })(), "HUD present after reload once re-enabled");
  // Palette command also re-enables.
  await clickHud(page, "#sbtn-power", { wait: 500 });
  await page.mouse.click(600, 600);
  const kp = await shortcutHijacked(page, "Control+Shift+P");
  t.ok(kp.reached && !kp.prevented && !(await pageState(page)).hostPresent, "while off, Ctrl+Shift+P on the page is left to the page");
  await env.command(page, "open-command-palette");
  await sleep(400);
  hs = await hudState(page);
  t.ok(hs.present && hs.cmdBackdrops === 1, "open-command-palette command while off re-enables the HUD and opens the palette");
  await t.shot(page, "reenabled");
});

// ---------------------------------------------------------------------------
test("popup", async (t, env) => {
  const target = await env.openPage(t, env.url("index.html"));
  const targetUrl = env.url("index.html");
  const popupUrl = `chrome-extension://${env.extId}/popup.html`;
  // The real popup asks for the active tab of the current window; when the
  // popup is opened as a tab that would be itself, so point it at the target.
  const openPopup = async (tabUrl) => {
    const p = await env.ctx.newPage();
    t.pages.push(p);
    p.on("pageerror", (e) => t.errors.push({ kind: "exception", world: "popup", url: popupUrl, text: e.message }));
    await p.addInitScript((u) => {
      const orig = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = (q, cb) => orig({}, (tabs) => cb(tabs.filter((x) => (u === "about:blank" ? !x.url || x.url === "about:blank" : x.url === u)).slice(0, 1)));
    }, tabUrl);
    await p.goto(popupUrl);
    await sleep(300);
    return p;
  };
  let pop = await openPopup(targetUrl);
  const ids = await pop.locator(".feature-button").evaluateAll((els) => els.map((e) => e.id));
  const expected = TOOL_IDS.filter((x) => x !== "settings");
  const missing = expected.filter((x) => !ids.includes(x));
  t.ok(missing.length === 0, `popup offers every tool (missing: ${missing.join(",")})`);
  await pop.setViewportSize({ width: 380, height: 300 });
  const popupHeight = await pop.evaluate(() => document.documentElement.scrollHeight);
  t.ok(popupHeight <= 600, `popup fits Chrome's 600px popup limit without scrolling (content ${popupHeight}px)`);
  await pop.setViewportSize({ width: 380, height: 600 });
  const footerVisible = await pop.evaluate(() => { const r = document.querySelector(".footer-row").getBoundingClientRect(); return r.bottom <= 600; });
  t.ok(footerVisible, "popup footer (version, Shortcuts, Privacy) is above the fold");
  await t.shot(pop, "popup");
  await pop.close();
  const failed = [];
  for (const id of ids) {
    pop = await openPopup(targetUrl);
    await pop.locator(`#${id}`).click();
    await sleep(500);
    if (!pop.isClosed()) await pop.close().catch(() => {});
    const hs = await hudState(target);
    if (!hs.activeBtns.includes(id)) failed.push(`${id} (active: ${hs.activeBtns.join() || "none"})`);
    // Close overlay tools so they do not cover the next check.
    if (hs.rvVisible) await target.locator(inHud("#rv-exit-btn")).click().catch(() => {});
  }
  t.ok(failed.length === 0, `each popup button activates its tool on the page${failed.length ? " (failed: " + failed.join("; ") + ")" : ""}`);
  // Popup reflects the active tool and toggles it off.
  await target.bringToFront();
  await activate(target, "css-inspector");
  pop = await openPopup(targetUrl);
  await sleep(300);
  t.ok(await pop.locator("#css-inspector.active-tool").count() === 1, "popup highlights the tool that is active on the page");
  await pop.locator("#css-inspector").click();
  await sleep(500);
  if (!pop.isClosed()) await pop.close().catch(() => {});
  t.ok((await hudState(target)).activeBtns.length === 0, "clicking the active tool in the popup turns it off");
  // Popup when the HUD was powered off: tool click re-enables.
  await clickHud(target, "#sbtn-power", { wait: 500 });
  pop = await openPopup(targetUrl);
  await pop.locator("#seo-meta").click();
  await sleep(700);
  if (!pop.isClosed()) await pop.close().catch(() => {});
  const hs = await hudState(target);
  t.ok(hs.present && hs.activeBtns.includes("seo-meta"), "popup button re-enables a powered-off HUD and runs the tool");
  // Primary "Open sidebar" button on a page where the sidebar is closed.
  const fresh = await env.openPage(t, env.url("other.html"), { hud: false });
  await sleep(500);
  pop = await openPopup(env.url("other.html"));
  const primary = pop.locator("#open-sidebar");
  t.ok(await primary.isVisible() && /Open sidebar/.test(await primary.innerText()), "popup's primary action is 'Open sidebar'");
  const order = await pop.evaluate(() => { const b = document.getElementById("open-sidebar"); const f = document.querySelector(".feature-button"); return b && f ? !!(b.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING) : false; });
  t.ok(order, "'Open sidebar' comes before the tool grid");
  const tipText = await pop.locator("#shortcut-tip").innerText();
  t.ok(/sidebar/i.test(tipText), `popup footer tells how to open the sidebar from the keyboard ("${tipText}")`);
  await primary.click();
  await sleep(600);
  if (!pop.isClosed()) await pop.close().catch(() => {});
  let fs1 = await hudState(fresh);
  t.ok(fs1.present && fs1.sidebarVisible && fs1.activeBtns.length === 0, "'Open sidebar' shows the sidebar without starting a tool");
  pop = await openPopup(env.url("other.html"));
  await sleep(300);
  t.ok(/Hide sidebar/.test(await pop.locator("#open-sidebar").innerText()), "with the sidebar showing, the button offers 'Hide sidebar'");
  await pop.locator("#open-sidebar").click();
  await sleep(600);
  if (!pop.isClosed()) await pop.close().catch(() => {});
  t.ok(!(await hudState(fresh)).sidebarVisible, "'Hide sidebar' hides it");
  // Page without a content script.
  const blank = await env.ctx.newPage();
  t.pages.push(blank);
  await blank.goto("about:blank");
  pop = await openPopup("about:blank");
  // The popup may disable its buttons up front on pages it can never run on;
  // only click when the button is clickable.
  if (await pop.locator("#css-inspector").isEnabled().catch(() => false)) await pop.locator("#css-inspector").click({ timeout: 4000 }).catch(() => {});
  await sleep(600);
  const msg = pop.isClosed() ? "" : await pop.locator("#status-alert").innerText().catch(() => "");
  t.ok(/not loaded|reload|can't run|cannot run|not available|isn't available/i.test(msg), `popup explains when a page can't be inspected (shows "${msg}")`);
  t.warn(!/Reload page/i.test(msg), "message is accurate for pages where the extension can never run (about:, chrome://, Web Store) — it tells the user to reload, which won't help");
  await t.shot(pop, "unsupported-page");
}, { timeout: 150000 });

// ---------------------------------------------------------------------------
test("tool-switching", async (t, env) => {
  await env.ctx.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ status: 200, contentType: "text/css", body: "/* stub */" }));
  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const order = ["page-outliner", "css-inspector", "page-ruler", "live-text-editor", "fonts-changer", "delete-element", "list-fonts",
    "move-element", "export-element", "image-replacer", "color-picker", "color-palette", "extract-images", "take-screenshot",
    "tech-stack", "seo-meta", "a11y-audit", "responsive-viewer", "settings"];
  let prev = null;
  for (const tool of order) {
    // Overlay tools cover the sidebar; check whether the user can still reach it.
    if (prev === "responsive-viewer" || prev === "settings") {
      const reachable = await page.evaluate((id) => {
        const r = document.getElementById("super-webdev-hud-host").shadowRoot;
        const b = r.getElementById(id).getBoundingClientRect();
        const hit = r.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return !!(hit && hit.closest && hit.closest(".sidebar-btn"));
      }, btnId(tool));
      t.note(`after ${prev}, sidebar is ${reachable ? "reachable" : "covered by the full-screen overlay (must close it first)"}`);
      if (!reachable) await clickHud(page, prev === "settings" ? "#settings-close-btn" : "#rv-exit-btn");
    }
    let hs = await activate(page, tool);
    t.ok(hs.activeBtns.join() === tool, `switch to ${tool}: only it is marked active (got ${hs.activeBtns.join() || "none"})`);
    const ps = await pageState(page);
    if (tool !== "page-outliner") t.ok(ps.headStyles === base.page.headStyles, `switch to ${tool}: outliner styles removed`);
    if (tool !== "page-ruler") t.ok(!hs.canvasVisible, `switch to ${tool}: ruler canvas hidden`);
    if (tool !== "live-text-editor") t.ok(ps.bodyEditable !== "true", `switch to ${tool}: page not left contentEditable`);
    if (tool !== "fonts-changer") t.ok(ps.bodyFont === base.page.bodyFont, `switch to ${tool}: body font restored`);
    if (!["responsive-viewer", "settings"].includes(tool)) t.ok(hs.drawerVisible, `switch to ${tool}: its drawer is open`);
    // Exercise the tool a little so there is something to tear down.
    if (tool === "fonts-changer") await page.locator(inHud('.font-card[data-font="Lora"]')).click();
    if (["css-inspector", "delete-element", "move-element", "export-element", "image-replacer"].includes(tool)) await hover(page, "#card-title");
    if (tool === "page-ruler") await page.mouse.move(300, 300, { steps: 3 });
    if (prev === "delete-element") {
      await clickAt(page, "#card-2", { x: 6, y: 6 });
      t.ok(!(await isHidden(page, "#card-2")), `after switching away from Delete, clicking the page no longer deletes`);
    }
    if (["page-outliner", "fonts-changer", "page-ruler", "tech-stack"].includes(tool) || hs.drawerVisible === false) await t.shot(page, `switched-${tool}`);
    prev = tool;
  }
  await clickHud(page, "#settings-close-btn");
  // Toggle: clicking the active tool's button twice turns it off.
  await activate(page, "seo-meta");
  await activate(page, "seo-meta");
  t.ok((await hudState(page)).activeBtns.length === 0, "clicking the active tool's button again turns it off");
  await assertClean(t, page, base, "after switching through all tools");
  await env.ctx.unroute("https://fonts.googleapis.com/**");
}, { timeout: 150000 });

// ---------------------------------------------------------------------------
test("strict-csp-page", async (t, env) => {
  await env.ctx.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ status: 200, contentType: "text/css", body: "/* stub */" }));
  const page = await env.openPage(t, env.url("csp.html"));
  let hs = await hudState(page);
  t.ok(hs.sidebarVisible && hs.sidebarRect.w > 20, "HUD renders with its styles under a strict CSP");
  await t.shot(page, "loaded");
  await activate(page, "css-inspector");
  await clickAt(page, "#title");
  await page.locator(propRow("color") + " input").first().fill("rgb(0, 128, 0)");
  await sleep(150);
  t.ok((await computed(page, "#title", "color")) === "rgb(0, 128, 0)", "CSS Inspector live edit works under CSP");
  await closeDrawerX(page);
  await activate(page, "page-outliner");
  t.ok((await computed(page, "#card", "outlineStyle")) === "dashed", "Page Outliner works under CSP (injected <style> not blocked)");
  await closeDrawerX(page);
  await activate(page, "fonts-changer");
  await page.locator(inHud('.font-card[data-font="Lora"]')).click();
  await sleep(500);
  const cspFont = t.errors.some((e) => /fonts\.googleapis/.test(e.text) && /Content Security Policy|Refused/i.test(e.text));
  t.warn(!cspFont, "Font Changer's Google Fonts stylesheet is not blocked by the page CSP (it is, so the font silently falls back)");
  await closeDrawerX(page);
  await activate(page, "responsive-viewer");
  await sleep(1500);
  let rendered = 0;
  for (const f of page.frames()) if (f !== page.mainFrame() && (await f.locator("#title").count().catch(() => 0))) rendered++;
  t.ok(rendered === 3, `Responsive Viewer shows the page on sites that send X-Frame-Options/frame-ancestors (frames rendered: ${rendered}/3)`);
  t.ok((await page.locator(inHud(".rv-blocked-msg")).count()) === 0, "no \"can't be framed\" fallback shown when framing is allowed");
  await t.shot(page, "responsive-under-csp");
  await clickHud(page, "#rv-exit-btn");
  t.ok((await env.sw.evaluate(() => chrome.declarativeNetRequest.getSessionRules())).length === 0, "frame-header rule removed when the viewer closes");
  await activate(page, "take-screenshot");
  await clickHud(page, "#ss-action-capture-btn", { wait: 1500 });
  t.ok(await page.evaluate(() => !!document.getElementById("super-webdev-hud-host").shadowRoot.querySelector("img[src^='data:image/png']")), "Screenshot works under CSP");
  for (const tool of ["seo-meta", "a11y-audit", "tech-stack", "extract-images", "color-palette", "list-fonts"]) {
    hs = await activate(page, tool);
    t.ok(hs.drawerVisible, `${tool} opens under CSP`);
  }
  // Frames loaded after the rule is gone are refused again (the rule is not
  // left behind). Probe from the same tab on a same-origin page without its
  // own CSP (a leaked rule would survive that navigation), so only the framed
  // page's X-Frame-Options/frame-ancestors can block it.
  const cspUrl = page.url();
  await page.goto(env.url("index.html"), { waitUntil: "load" });
  const refused = await page.evaluate((u) => new Promise((resolve) => {
    const f = document.createElement("iframe");
    f.src = u;
    f.onload = () => { let ok = false; try { ok = !!(f.contentDocument && f.contentDocument.getElementById("title")); } catch (e) {} f.remove(); resolve(!ok); };
    document.body.appendChild(f);
  }), cspUrl);
  t.ok(refused, "after closing, the page's own frame protection applies again");
  await env.ctx.unroute("https://fonts.googleapis.com/**");
}, {
  // CSP violations caused by the page's own policy against the extension are judged above.
  ignoreLog: (e) => /fonts\.googleapis|frame-ancestors|X-Frame-Options|refused to (display|frame)/i.test(e.text),
});

// ---------------------------------------------------------------------------
test("trusted-types-page", async (t, env) => {
  const page = await env.openPage(t, env.url("tt.html"), { hud: false });
  await env.openSidebar(page).catch(() => {});
  const ok = await (async () => { for (let i = 0; i < 20; i++) { if ((await hudState(page)).sidebarVisible) return true; await sleep(250); } return false; })();
  t.ok(ok, "HUD renders on a page enforcing Trusted Types (require-trusted-types-for 'script')");
  await t.shot(page, "loaded");
  if (!ok) return;
  for (const tool of ["seo-meta", "a11y-audit", "css-inspector"]) {
    const hs = await activate(page, tool);
    t.ok(hs.drawerVisible, `${tool} opens under Trusted Types`);
  }
  await clickAt(page, "#title");
  t.ok((await page.locator(inHud(".inspector-prop-row")).count()) > 5, "CSS Inspector renders properties under Trusted Types");
});

// ---------------------------------------------------------------------------
test("edge-pages", async (t, env) => {
  // about:blank — content scripts do not run; nothing should break.
  const blank = await env.openPage(t, "about:blank", { hud: false });
  await sleep(800);
  t.ok(!(await pageState(blank)).hostPresent, "about:blank: no HUD and no errors (content script not injected)");
  // Empty document.
  const empty = await env.openPage(t, env.url("empty.html"));
  for (const tool of ["tech-stack", "seo-meta", "a11y-audit", "extract-images", "color-palette", "list-fonts", "page-outliner", "css-inspector", "page-ruler", "take-screenshot"]) {
    const hs = await activate(empty, tool);
    t.ok(hs.drawerVisible, `empty page: ${tool} opens`);
  }
  const seo = await activate(empty, "seo-meta");
  t.ok(/No Title Tag Detected/.test(seo.drawerText), "empty page: SEO reports the missing title");
  t.ok(/Detected 0 H1/.test(seo.drawerText), "empty page: SEO reports 0 H1");
  await t.shot(empty, "empty-seo");
  // Plain-text document.
  const txt = await env.openPage(t, env.url("plain.txt"));
  const hs = await activate(txt, "list-fonts");
  t.ok(hs.drawerVisible, "text/plain document: HUD and tools work");
  // Standalone SVG document (no <body>).
  const svgErrBefore = t.errors.length;
  const svg = await env.openPage(t, env.url("image.svg"), { hud: false });
  await sleep(1200);
  await svg.mouse.click(100, 100);
  await svg.keyboard.press("Control+Shift+E");
  await sleep(300);
  await env.command(svg, "toggle-sidebar");
  await env.command(svg, "open-command-palette");
  await sleep(300);
  const svgErrs = t.errors.slice(svgErrBefore).filter((e) => e.kind !== "log");
  t.ok(svgErrs.length === 0, `SVG document (no <body>): extension does not throw${svgErrs.length ? " (" + svgErrs[0].text.slice(0, 120) + ")" : ""}`);
  t.errors.splice(svgErrBefore, t.errors.length - svgErrBefore, ...t.errors.slice(svgErrBefore).filter((e) => e.kind === "log"));
  // Body with a CSS transform (re-parents position:fixed).
  const tr = await env.openPage(t, env.url("transformed.html"));
  await tr.mouse.wheel(0, 2000);
  await sleep(500);
  const s = await hudState(tr);
  const inView = s.sidebarRect && s.sidebarRect.y < 800 && s.sidebarRect.y + s.sidebarRect.h > 0;
  t.warn(inView, `sidebar stays on screen when the page's <body> has a transform and is scrolled (sidebar y=${s.sidebarRect && Math.round(s.sidebarRect.y)})`);
  await t.shot(tr, "transformed-scrolled");
});
