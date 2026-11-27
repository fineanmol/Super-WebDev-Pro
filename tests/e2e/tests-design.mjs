// Design and typography tools (group "design"): Dark Mode, Pattern
// Background, Design Prompt, Google Fonts, Grid Overlay, Vision Simulator.
// Each test drives the real UI like a user, checks what is visible on the page
// (pixels, computed styles, clipboard, downloads, storage) and that turning
// the tool off leaves the page as it was.
//
//   E2E_BUILD_DIR=<private dir> E2E_OUT=<dir> E2E_ONLY=dark-mode,pattern-background npm run test:e2e
import fs from "node:fs";
import { HOST, sleep, toolSmoke, activate, hudState, clickHud, baselineOf, assertClean, clipboardText } from "./lib.mjs";

const T = [];
const test = (name, run, extra = {}) => T.push({ name, run, ...extra });
export const TESTS = T;

const inHud = (sel) => `${HOST} ${sel}`;

// Runs fn(root, arg) inside the HUD shadow root.
const inShadow = (page, fn, arg) => page.evaluate(([src, a]) => {
  const root = document.getElementById("super-webdev-hud-host").shadowRoot;
  // eslint-disable-next-line no-new-func
  return (0, eval)(`(${src})`)(root, a);
}, [fn.toString(), arg]);

// Sets a slider/number input in the HUD as a user dragging it would.
const setInput = (page, sel, value, event = "input") => inShadow(page, (root, [s, v, ev]) => {
  const el = root.querySelector(s);
  el.value = String(v);
  el.dispatchEvent(new Event(ev, { bubbles: true }));
}, [sel, value, event]);

// RGB of one screen pixel (decoded from a 1x1 screenshot).
async function pixel(page, x, y) {
  let buf;
  try { buf = await page.screenshot({ clip: { x, y, width: 1, height: 1 } }); } catch (e) { throw new Error(`pixel(${x}, ${y}): ${e.message.split("\n")[0]}`); }
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 1; c.height = 1;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    return Array.from(g.getImageData(0, 0, 1, 1).data).slice(0, 3);
  }, buf.toString("base64"));
}
const centerIn = async (page, sel) => {
  const b = await page.locator(sel).first().boundingBox();
  return { x: Math.round(b.x + 20), y: Math.round(b.y + b.height / 2) };
};
const fmt = (p) => `rgb(${p.join(",")})`;
const isGrey = (p, tol = 14) => Math.abs(p[0] - p[1]) <= tol && Math.abs(p[1] - p[2]) <= tol;

// Stub Google Fonts so tests never depend on the network.
async function stubGoogleFonts(page) {
  const hits = [];
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => {
    hits.push(route.request().url());
    route.fulfill({ status: 200, contentType: "text/css", body: "/* stub */" });
  });
  return hits;
}

// ---------------------------------------------------------------------------
test("dark-mode", async (t, env) => {
  await toolSmoke(t, env, "dark-mode", { expectText: /Dark mode on/ });

  const page = await env.openPage(t, env.url("design/swatches.html"));
  const host = await page.evaluate(() => location.hostname);
  const blank = await centerIn(page, "#blank");
  const pic = await centerIn(page, "#pic");
  const before = { bg: await pixel(page, blank.x, blank.y), pic: await pixel(page, pic.x, pic.y) };
  t.ok(before.bg[0] > 240 && before.pic[0] > 200 && before.pic[1] < 60, `fixture starts white with a red image (${fmt(before.bg)}, ${fmt(before.pic)})`);

  let hs = await activate(page, "dark-mode");
  t.ok(hs.drawerTitle === "Dark Mode" && hs.drawerText.includes(host), `drawer names the site (${host})`);
  const sw0 = await page.locator(inHud("#dm-toggle")).getAttribute("aria-checked");
  t.ok(sw0 === "false", "switch starts off on a site that was never darkened");
  t.ok(await page.locator(inHud("#dm-remember")).isChecked(), "Remember for this site is on by default");

  await clickHud(page, "#dm-toggle");
  const after = { bg: await pixel(page, blank.x, blank.y), pic: await pixel(page, pic.x, pic.y) };
  t.ok(after.bg.every((v) => v < 50), `page background turns dark (${fmt(after.bg)})`);
  // Smart inversion brings media back through invert+hue-rotate; fully
  // saturated primaries lose a little saturation to clamping but stay red.
  t.ok(after.pic[0] > 150 && after.pic[0] > after.pic[1] * 2 && after.pic[0] > after.pic[2] * 2, `images keep their colour (${fmt(after.pic)})`);
  t.ok(await page.evaluate(() => getComputedStyle(document.getElementById("pic")).filter.includes("invert")), "images are protected from the inversion");
  hs = await hudState(page);
  t.ok(hs.drawerVisible && hs.toastText === "Dark mode on", `HUD stays usable above the dark theme (toast "${hs.toastText}")`);
  await t.shot(page, "on");
  let stored = (await env.storage("darkModeSites")).darkModeSites || {};
  t.ok(stored[host] && stored[host].mode === "smart", `site remembered in storage (${JSON.stringify(stored)})`);
  t.ok(/this site/.test(await page.locator(inHud("#dm-sites")).innerText()), "remembered-sites list shows this site");

  // Sliders: drag brightness, and the keyboard moves it too.
  await setInput(page, "#dm-brightness", 70);
  let filter = await page.evaluate(() => document.getElementById("inspectr-dark-mode-overlay").style.backdropFilter);
  t.ok(/brightness\(70%\)/.test(filter), `brightness slider updates the filter (${filter})`);
  await page.locator(inHud("#dm-brightness")).focus();
  await page.keyboard.press("ArrowRight");
  await sleep(100);
  t.ok((await page.locator(inHud("#dm-brightness-val")).innerText()) === "71%", "arrow keys adjust the slider");
  await clickHud(page, '#dm-presets [data-preset="warm"]');
  filter = await page.evaluate(() => document.getElementById("inspectr-dark-mode-overlay").style.backdropFilter);
  t.ok(/sepia\(35%\)/.test(filter), `Warm night preset adds sepia (${filter})`);
  // Dim mode drops the inversion and the media protection.
  await clickHud(page, '#dm-mode [data-mode="dim"]');
  const dim = await page.evaluate(() => ({ f: document.getElementById("inspectr-dark-mode-overlay").style.backdropFilter, media: !!document.getElementById("inspectr-dark-mode-media") }));
  t.ok(!/invert/.test(dim.f) && !dim.media, `Dim only mode: no inversion (${dim.f})`);
  await clickHud(page, '#dm-mode [data-mode="smart"]');
  await sleep(400); // debounced save

  // Closing the panel keeps a remembered theme; reload applies it on load.
  await page.keyboard.press("Escape");
  await sleep(250);
  t.ok(await page.evaluate(() => !!document.getElementById("inspectr-dark-mode-overlay")), "remembered dark mode stays on after closing the tool");
  stored = (await env.storage("darkModeSites")).darkModeSites || {};
  t.ok(stored[host] && stored[host].sepia === 35, "latest settings were saved");
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => !!document.getElementById("inspectr-dark-mode-overlay"), null, { timeout: 4000 }).catch(() => {});
  await sleep(300);
  const reloaded = await pixel(page, blank.x, blank.y);
  t.ok(await page.evaluate(() => !!document.getElementById("inspectr-dark-mode-overlay")) && reloaded.every((v) => v < 90), `remembered site is dark again after reload, without opening the sidebar (${fmt(reloaded)})`);
  await t.shot(page, "reloaded");

  // Alt+Shift+D turns it off from the keyboard and forgets the site.
  await env.openSidebar(page);
  await activate(page, "dark-mode");
  t.ok((await page.locator(inHud("#dm-toggle")).getAttribute("aria-checked")) === "true", "panel shows it is on");
  await page.mouse.click(5, 300);
  await page.keyboard.press("Alt+Shift+D");
  await sleep(300);
  t.ok(await page.evaluate(() => !document.getElementById("inspectr-dark-mode-overlay") && !document.getElementById("inspectr-dark-mode-media")), "Alt+Shift+D turns dark mode off");
  stored = (await env.storage("darkModeSites")).darkModeSites || {};
  t.ok(!stored[host], "turning it off forgets the site");
  const off = await pixel(page, blank.x, blank.y);
  t.ok(off[0] > 240, `page is white again (${fmt(off)})`);
  await page.keyboard.press("Escape");
});

test("dark-mode-preview", async (t, env) => {
  const page = await env.openPage(t, env.url("design/swatches.html"));
  const base = await baselineOf(page);
  await activate(page, "dark-mode");
  await clickHud(page, "#dm-remember");
  await clickHud(page, "#dm-toggle");
  t.ok(/visit only/.test(await page.locator(inHud("#dm-status")).innerText()), "status explains a preview is for this visit only");
  t.ok(await page.evaluate(() => !!document.getElementById("inspectr-dark-mode-overlay")), "preview is applied");
  const stored = (await env.storage("darkModeSites")).darkModeSites || {};
  t.ok(Object.keys(stored).length === 0, "an unremembered preview is not stored");
  await page.keyboard.press("Escape");
  await sleep(300);
  t.ok(await page.evaluate(() => !document.getElementById("inspectr-dark-mode-overlay") && !document.getElementById("inspectr-dark-mode-media")), "closing the tool removes the preview");
  await assertClean(t, page, base, "dark-mode preview off");

  // A page that is dark already gets a warning and the Dim mode.
  const dark = await env.openPage(t, env.url("design/dark-page.html"));
  const hs = await activate(dark, "dark-mode");
  t.ok(/already has a dark background/.test(hs.drawerText), "already-dark page shows a warning");
  t.ok((await dark.locator(inHud('#dm-mode [data-mode="dim"]')).getAttribute("aria-checked")) === "true", "Dim only is preselected on a dark page");
  await t.shot(dark, "already-dark");
  await dark.keyboard.press("Escape");
});

// ---------------------------------------------------------------------------
test("vision-simulator", async (t, env) => {
  await toolSmoke(t, env, "vision-simulator", { expectText: /Deuteranomaly/ });

  const page = await env.openPage(t, env.url("design/swatches.html"));
  const base = await baselineOf(page);
  const red = await centerIn(page, "#red");
  const redRight = { x: 820, y: red.y }; // right half, left of the drawer
  const orig = await pixel(page, red.x, red.y);
  t.ok(orig[0] > 240 && orig[1] < 20, `red block starts red (${fmt(orig)})`);

  const hs = await activate(page, "vision-simulator");
  const names = ["Protanopia", "Deuteranopia", "Tritanopia", "Achromatopsia", "Blurred vision", "Low contrast", "Cataract", "Tunnel vision"];
  t.ok(names.every((n) => hs.drawerText.includes(n)), "every simulation is listed with its description");
  t.ok(/About 5% of men/.test(hs.drawerText), "each entry says who it affects");

  await clickHud(page, '.vs-opt[data-sim="achromatopsia"]');
  const grey = await pixel(page, red.x, red.y);
  t.ok(isGrey(grey) && grey[0] < 200, `achromatopsia turns red into grey (${fmt(grey)})`);
  // The HUD is never filtered: the teal Reset button keeps its colour.
  const btn = await page.locator(inHud("#vs-reset")).boundingBox();
  const teal = await pixel(page, Math.round(btn.x + 4), Math.round(btn.y + btn.height / 2));
  t.ok(teal[1] > 180 && teal[2] > 160 && teal[0] < 160, `panel keeps its colours (${fmt(teal)})`);
  await t.shot(page, "achromatopsia");

  await clickHud(page, '.vs-opt[data-sim="protanopia"]');
  const prot = await pixel(page, red.x, red.y);
  t.ok(Math.abs(prot[0] - prot[1]) < 70 && prot[0] < 200 && prot[2] < 60, `protanopia turns pure red dark olive (${fmt(prot)})`);
  t.ok((await page.locator(inHud("#vs-current")).innerText()) === "Protanopia", "current simulation is named");
  await setInput(page, "#vs-severity", 0);
  await sleep(100);
  const sev0 = await pixel(page, red.x, red.y);
  t.ok(sev0[0] > 235 && sev0[1] < 25, `severity 0% shows the original colour (${fmt(sev0)})`);
  await setInput(page, "#vs-severity", 100);

  // Split view: simulated on the left, original on the right.
  await clickHud(page, '.vs-opt[data-sim="achromatopsia"]');
  await clickHud(page, "#vs-split");
  const left = await pixel(page, red.x, red.y);
  const right = await pixel(page, redRight.x, redRight.y);
  t.ok(isGrey(left) && right[0] > 240 && right[1] < 20, `split view: left simulated ${fmt(left)}, right original ${fmt(right)}`);
  t.ok(await inShadow(page, (root) => getComputedStyle(root.querySelector(".vs-divider")).display !== "none"), "split divider is shown");
  await t.shot(page, "split");
  await clickHud(page, "#vs-full");

  // Keyboard: Alt+Shift+V steps to the next simulation.
  await page.mouse.click(300, 760);
  await page.keyboard.press("Alt+Shift+V");
  await sleep(200);
  t.ok((await page.locator(inHud("#vs-current")).innerText()) === "Blurred vision", "Alt+Shift+V moves to the next simulation");
  await setInput(page, "#vs-blur", 8);
  const blurF = await inShadow(page, (root) => root.querySelector(".vs-overlay").style.backdropFilter);
  t.ok(blurF === "blur(8px)", `blur amount slider (${blurF})`);
  await clickHud(page, '.vs-opt[data-sim="tunnel"]');
  await t.shot(page, "tunnel");
  const corner = await pixel(page, 8, 700);
  t.ok(corner.every((v) => v < 40), `tunnel vision darkens the edges (${fmt(corner)})`);

  // One-click reset.
  await clickHud(page, "#vs-reset");
  const reset = await pixel(page, red.x, red.y);
  t.ok(reset[0] > 240 && reset[1] < 20 && (await page.locator(inHud("#vs-current")).innerText()) === "Normal vision", `reset restores normal vision (${fmt(reset)})`);

  await clickHud(page, '.vs-opt[data-sim="deuteranopia"]');
  await page.keyboard.press("Escape");
  await sleep(250);
  t.ok(await inShadow(page, (root) => !root.querySelector(".vs-overlay") && !root.querySelector("#inspectr-vs-filter")), "closing removes the overlay and filters");
  const back = await pixel(page, red.x, red.y);
  t.ok(back[0] > 240 && back[1] < 20, `page colours are back (${fmt(back)})`);
  await assertClean(t, page, base, "vision-simulator off");
});

// ---------------------------------------------------------------------------
test("grid-overlay", async (t, env) => {
  await toolSmoke(t, env, "grid-overlay", { expectText: /Bootstrap 12/ });

  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  await activate(page, "grid-overlay");
  const grid = () => inShadow(page, (root) => {
    const layer = root.querySelector(".grid-overlay-layer");
    if (!layer) return null;
    const cols = layer.querySelector(".grid-overlay-columns");
    const rows = layer.querySelector(".grid-overlay-baseline");
    const cs = getComputedStyle(cols);
    return { n: cols.children.length, display: cs.display, gap: cs.columnGap, width: cols.getBoundingClientRect().width, left: cols.getBoundingClientRect().left, rows: getComputedStyle(rows).display, z: getComputedStyle(layer).zIndex, pe: getComputedStyle(layer).pointerEvents, label: cols.firstChild && cols.firstChild.textContent };
  });
  let g = await grid();
  t.ok(g && g.n === 12 && g.display === "grid" && g.pe === "none", `12-column click-through overlay is drawn (${JSON.stringify(g)})`);
  t.ok(g.label === "1", "columns are numbered");
  // Number inputs show their whole value (Max width "1200" used to read "120").
  const fit = await inShadow(page, (root) => Array.from(root.querySelectorAll(".dz-num")).map((el) => {
    const cs = getComputedStyle(el);
    const g = document.createElement("canvas").getContext("2d");
    g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    // Room for 4 digits next to the spin buttons (about 15px).
    const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 15;
    return { id: el.id, value: el.value, size: parseFloat(cs.fontSize), fits: g.measureText("4000").width <= room && g.measureText(el.value).width <= room };
  }));
  const maxW = fit.find((f) => f.id === "go-maxwidth");
  t.ok(maxW && maxW.value === "1200" && maxW.fits, `Max width shows all of "1200" (${JSON.stringify(maxW)})`);
  t.ok(fit.length >= 4 && fit.every((f) => f.fits && f.size >= 12), `every number field fits a 4-digit value at 12px+ (${JSON.stringify(fit)})`);

  await clickHud(page, '#go-presets [data-preset="bootstrap"]');
  g = await grid();
  t.ok(Math.round(g.width) === 1140 && g.gap === "24px", `Bootstrap 12 at a 1280px window: 1140px container, 24px gutters (${g.width}, ${g.gap})`);
  t.ok(/container 1140px/.test(await page.locator(inHud("#go-info")).innerText()), "info line reports the container and column width");
  await t.shot(page, "bootstrap");
  await clickHud(page, '#go-presets [data-preset="8pt"]');
  g = await grid();
  t.ok(g.rows === "block", "8pt preset turns the baseline rows on");

  await page.locator(inHud("#go-columns")).fill("6");
  await page.locator(inHud("#go-gutter")).fill("40");
  await sleep(100);
  g = await grid();
  t.ok(g.n === 6 && g.gap === "40px", `columns and gutter inputs update the grid (${g.n}, ${g.gap})`);
  t.ok((await page.locator(inHud('#go-presets [data-preset="8pt"]')).getAttribute("aria-pressed")) === "false", "a hand edit leaves the preset");

  // Keyboard toggles.
  await page.mouse.click(640, 700);
  await page.keyboard.press("Alt+g");
  await sleep(150);
  g = await grid();
  t.ok(g.display === "none", "Alt+G hides the columns");
  await page.keyboard.press("Alt+b");
  await sleep(150);
  g = await grid();
  t.ok(g.rows === "none", "Alt+B hides the baseline rows");
  await page.keyboard.press("Alt+g");
  await page.keyboard.press("Alt+b");
  await sleep(400);
  const saved = (await env.storage("gridOverlaySettings")).gridOverlaySettings;
  t.ok(saved && saved.columns === 6 && saved.gutter === 40 && saved.showColumns && saved.showBaseline, `settings are remembered (${JSON.stringify(saved)})`);

  // Hide the panel and keep the grid; Escape turns it off.
  await clickHud(page, "#go-hide-panel");
  let hs = await hudState(page);
  g = await grid();
  t.ok(!hs.drawerVisible && hs.activeBtns.join() === "grid-overlay" && g && g.n === 6, "Hide panel keeps the grid on screen");
  await t.shot(page, "panel-hidden");
  await page.keyboard.press("Escape");
  await sleep(250);
  t.ok((await grid()) === null, "Escape removes the overlay");
  await assertClean(t, page, base, "grid-overlay off");

  // Reopen: remembered settings come back.
  await activate(page, "grid-overlay");
  await sleep(200);
  g = await grid();
  t.ok(g.n === 6 && g.gap === "40px" && (await page.locator(inHud("#go-columns")).inputValue()) === "6", "remembered grid comes back next time");
  await page.keyboard.press("Escape");
});

// ---------------------------------------------------------------------------
test("pattern-background", async (t, env) => {
  await toolSmoke(t, env, "pattern-background", { expectText: /Checkerboard/ });

  const page = await env.openPage(t, env.url("index.html"));
  const base = await baselineOf(page);
  const origBody = await page.evaluate(() => document.body.getAttribute("style"));
  const hs = await activate(page, "pattern-background");
  const tiles = await page.locator(inHud(".pb-tile")).count();
  t.ok(tiles >= 10, `at least 10 pattern presets (${tiles})`);
  t.ok(/Preview on page body/.test(hs.drawerText), "preview target is the page body by default");
  const bodyBg = () => page.evaluate(() => ({ img: document.body.style.backgroundImage, color: getComputedStyle(document.body).backgroundColor }));
  let b = await bodyBg();
  t.ok(!b.img, `opening the tool does not repaint the page (${b.img.slice(0, 60)})`);
  t.ok((await page.locator(inHud("#pb-live")).getAttribute("aria-checked")) === "false", "preview switch starts off");

  await clickHud(page, '.pb-tile[data-pattern="checker"]');
  b = await bodyBg();
  t.ok((await page.locator(inHud("#pb-live")).getAttribute("aria-checked")) === "true", "choosing a pattern switches the preview on");
  t.ok(/conic-gradient/.test(b.img) && b.color === "rgb(11, 17, 21)", `Checkerboard applies a conic-gradient on the body (${b.img.slice(0, 60)}, ${b.color})`);
  t.ok(/Checkerboard pattern/.test(await page.locator(inHud("#pb-code")).innerText()), "CSS output names the pattern");
  await page.keyboard.press("ArrowRight");
  await sleep(150);
  b = await bodyBg();
  t.ok(/linear-gradient\(135deg/.test(b.img), `arrow key moves to the next preset (Zigzag) (${b.img.slice(0, 40)})`);

  await page.locator(inHud("#pb-fg-hex")).fill("#ff0000");
  await page.locator(inHud("#pb-fg-hex")).press("Enter");
  await sleep(100);
  t.ok(/rgba\(255, 0, 0, 0\.6\)/.test(await page.locator(inHud("#pb-code")).innerText()), "pattern colour + 60% opacity show in the CSS");
  await setInput(page, "#pb-opacity", 100);
  await setInput(page, "#pb-size", 40);
  const css = await page.locator(inHud("#pb-code")).innerText();
  t.ok(/#ff0000/.test(css) && /40px 40px/.test(css), "opacity and size sliders update the CSS");
  await page.locator(inHud("#pb-fg-hex")).fill("not a colour");
  await page.locator(inHud("#pb-fg-hex")).press("Enter");
  await sleep(100);
  t.ok((await page.locator(inHud("#pb-fg-hex")).getAttribute("aria-invalid")) === "true", "an invalid colour is flagged, not applied");

  await clickHud(page, "#pb-copy");
  const clip = await clipboardText(page);
  t.ok(/^\/\* Zigzag pattern/.test(clip) && /background-image:/.test(clip) && /\.pattern \{/.test(clip), `Copy CSS puts a rule on the clipboard (${clip.slice(0, 50)})`);

  // Pick an element: the body is restored, the card gets the pattern.
  await clickHud(page, "#pb-pick");
  const card = await page.locator("#card").boundingBox();
  await page.mouse.move(card.x + 10, card.y + 10);
  await page.mouse.move(card.x + 20, card.y + 20, { steps: 3 });
  await page.mouse.click(card.x + 20, card.y + 20);
  await sleep(300);
  const after = await page.evaluate(() => ({ body: document.body.getAttribute("style"), card: document.getElementById("card").style.backgroundImage }));
  t.ok(after.body === origBody && /linear-gradient/.test(after.card), `picked element gets the pattern, body restored (${after.body})`);
  t.ok(/#card/.test(await page.locator(inHud("#pb-target")).innerText()), "panel names the picked element");
  await clickHud(page, "#pb-copy-sel");
  t.ok(/#card \{/.test(await clipboardText(page)), "Copy for element uses the element's selector");
  await t.shot(page, "card");

  await clickHud(page, "#pb-live");
  t.ok(await page.evaluate(() => !document.getElementById("card").hasAttribute("style")), "switching the preview off restores the element");
  await clickHud(page, "#pb-live");
  await page.keyboard.press("Escape");
  await sleep(300);
  const end = await page.evaluate(() => ({ body: document.body.getAttribute("style"), card: document.getElementById("card").hasAttribute("style") }));
  t.ok(end.body === origBody && !end.card, "closing the tool puts every background back");
  await assertClean(t, page, base, "pattern-background off");
  const prefs = (await env.storage("patternBackgroundPrefs")).patternBackgroundPrefs;
  t.ok(prefs && prefs.pattern === "zigzag" && prefs.fg === "#ff0000", "last pattern settings are remembered");
});

// ---------------------------------------------------------------------------
test("google-fonts", async (t, env) => {
  await toolSmoke(t, env, "google-fonts", { expectText: /Roboto/ });

  const page = await env.openPage(t, env.url("index.html"));
  const hits = await stubGoogleFonts(page);
  const base = await baselineOf(page);
  const headLinks = await page.evaluate(() => document.head.querySelectorAll("link").length);
  const h1Font = await page.evaluate(() => getComputedStyle(document.getElementById("title")).fontFamily);
  await activate(page, "google-fonts");
  const rows = () => page.locator(inHud(".gf-row")).evaluateAll((els) => els.map((e) => e.dataset.family));
  t.ok((await rows()).length === 30 && /^135 families$/.test(await page.locator(inHud("#gf-count")).innerText()), "bundled list of 135 families, first 30 shown");
  await clickHud(page, "#gf-more");
  t.ok((await rows()).length === 60, "Show more pages through the list");

  // Search and filters.
  await page.locator(inHud("#gf-search")).fill("inter");
  await sleep(300);
  t.ok((await rows())[0] === "Inter", `search finds Inter first (${(await rows()).slice(0, 3)} / ${await page.locator(inHud("#gf-count")).innerText()})`);
  await page.locator(inHud("#gf-search")).fill("<img src=x onerror=alert(1)>");
  await sleep(300);
  const empty = await page.locator(inHud("#gf-empty")).innerText();
  const injected = await inShadow(page, (root) => root.querySelectorAll("#gf-list img").length);
  t.ok(/No fonts match “<img src=x onerror=alert\(1\)>”/.test(empty) && injected === 0, "empty state shows the query as text, never as HTML");
  await page.locator(inHud("#gf-search")).fill("");
  await clickHud(page, '#gf-cats [data-cat="m"]');
  const mono = await page.locator(inHud(".gf-row .dz-tag")).allInnerTexts();
  t.ok(mono.length > 5 && mono.filter((x) => x !== "on this page").every((x) => x === "Monospace"), `Mono filter lists only monospace fonts (${mono.length})`);
  await clickHud(page, '#gf-cats [data-cat="all"]');

  // Favourites (click and keyboard).
  await page.locator(inHud("#gf-search")).fill("inter");
  await sleep(300);
  await clickHud(page, '.gf-row[data-family="Inter"] .gf-star');
  await page.locator(inHud("#gf-search")).fill("lora");
  await page.locator(inHud("#gf-search")).press("ArrowDown");
  await sleep(150);
  await page.keyboard.press("f");
  await sleep(150);
  await page.keyboard.press("Enter");
  await sleep(150);
  let prefs = (await env.storage("googleFontsPrefs")).googleFontsPrefs;
  t.ok(prefs && prefs.favorites.join() === "Inter,Lora", `favourites saved (${prefs && prefs.favorites})`);
  await page.locator(inHud("#gf-search")).fill("");
  await sleep(250);
  await clickHud(page, "#gf-favs");
  t.ok((await rows()).join() === "Inter,Lora", "Favourites filter shows only starred fonts");
  await clickHud(page, "#gf-favs");
  t.ok((await page.locator(inHud("#gf-sel-name")).innerText()) === "Lora", "Enter selects the focused font");

  // Snippets.
  await clickHud(page, "#gf-embed > summary");
  let snip = await page.locator(inHud("#gf-snippet")).innerText();
  t.ok(snip.includes('<link href="https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap" rel="stylesheet">') && snip.includes("preconnect"), "HTML snippet embeds regular and bold");
  await clickHud(page, '#gf-weights input[value="700"]');
  await clickHud(page, '[data-snip="import"]');
  snip = await page.locator(inHud("#gf-snippet")).innerText();
  t.ok(snip === "@import url('https://fonts.googleapis.com/css2?family=Lora:wght@400&display=swap');", `weights and @import tab (${snip})`);
  await clickHud(page, "#gf-variable");
  snip = await page.locator(inHud("#gf-snippet")).innerText();
  t.ok(/family=Lora:wght@400\.\.700/.test(snip), "variable range option");
  await clickHud(page, '[data-snip="css"]');
  await clickHud(page, "#gf-copy");
  t.ok((await clipboardText(page)) === 'font-family: "Lora", serif;', "Copy puts the font-family rule on the clipboard");

  // Try on the page.
  await clickHud(page, "#gf-apply");
  let h1 = await page.evaluate(() => getComputedStyle(document.getElementById("title")).fontFamily);
  const linked = await page.evaluate(() => Array.from(document.head.querySelectorAll('link[href*="family=Lora"]')).length);
  t.ok(/^"?Lora"?/.test(h1) && linked > 0, `Try on page sets the headings to Lora and loads it (${h1})`);
  t.ok(hits.some((u) => /family=Lora/.test(u)), "font stylesheet requested from Google Fonts");
  await t.shot(page, "headings");
  await clickHud(page, "#gf-undo");
  h1 = await page.evaluate(() => getComputedStyle(document.getElementById("title")).fontFamily);
  t.ok(h1 === h1Font, "Undo restores the headings");
  await page.locator(inHud("#gf-target")).selectOption("element");
  await clickHud(page, "#gf-apply");
  const para = await page.locator("#para-1").boundingBox();
  await page.mouse.move(para.x + 5, para.y + 5);
  await page.mouse.move(para.x + 15, para.y + 8, { steps: 3 });
  await page.mouse.click(para.x + 15, para.y + 8);
  await sleep(250);
  t.ok(/Lora/.test(await page.evaluate(() => document.getElementById("para-1").style.fontFamily)), "Picked element gets the font");

  await page.keyboard.press("Escape");
  await sleep(300);
  const end = await page.evaluate(() => ({ links: document.head.querySelectorAll("link").length, para: document.getElementById("para-1").hasAttribute("style"), style: !!document.getElementById("inspectr-google-fonts-apply") }));
  t.ok(end.links === headLinks && !end.para && !end.style, `closing removes font links and page changes (${JSON.stringify(end)})`);
  await assertClean(t, page, base, "google-fonts off");

  // Offline browsing: with Live previews off nothing is requested.
  await activate(page, "google-fonts");
  await clickHud(page, "#gf-live");
  await page.keyboard.press("Escape");
  await sleep(400);
  hits.length = 0;
  await activate(page, "google-fonts");
  await page.locator(inHud("#gf-search")).fill("mono");
  await sleep(300);
  t.ok(hits.length === 0, `Live previews off: no font requests (${hits.length})`);

  // Font Changer integration.
  await clickHud(page, "#gf-open-changer");
  const hs = await hudState(page);
  t.ok(hs.activeBtns.join() === "fonts-changer" && hs.drawerTitle === "Font Changer", "Open Font Changer switches to that tool");
  await page.keyboard.press("Escape");
  prefs = (await env.storage("googleFontsPrefs")).googleFontsPrefs;
  t.ok(prefs && prefs.live === false, "Live previews preference is remembered");
});

// ---------------------------------------------------------------------------
test("design-prompt", async (t, env) => {
  await toolSmoke(t, env, "design-prompt", { expectText: /at a glance/i });

  const page = await env.openPage(t, env.url("design/design-prompt-page.html"));
  const base = await baselineOf(page);
  const hs = await activate(page, "design-prompt");
  t.ok(/Georgia/.test(hs.drawerText) && /8px grid/.test(hs.drawerText), "summary shows fonts and spacing grid");
  const out = () => page.locator(inHud("#dp-output")).innerText();
  let md = await out();
  t.ok(md.startsWith("# Design brief: Northwind <b>Studio</b> \\| Design \\| 'system'"), `title is kept as text and Markdown-safe (${md.split("\n")[0]})`);
  t.ok(await inShadow(page, (root) => root.querySelectorAll("#dp-root b:not(.dp-stat b)").length === 0), "page title never becomes HTML in the panel");
  const expect = [
    [/\| Background \| `#FFFFFF` \|/, "background role"],
    [/\| Text \| `#111827` \|/, "text role"],
    [/\| Primary \| `#2563EB` \|/, "primary role from buttons"],
    [/\| Muted text \| `#6B7280` \|/, "muted text role"],
    [/\| Surface \| `#F3F4F6` \|/, "surface role from cards"],
    [/\*\*Heading font:\*\* Georgia, serif/, "heading font"],
    [/\*\*Body font:\*\* Arial, sans-serif/, "body font"],
    [/\| `h1` \| Georgia \| 48px \| 700 \|/, "h1 type style"],
    [/\*\*Base unit:\*\* 8px/, "8px spacing unit"],
    [/`16px` \(\d+×\)/, "radius 16px"],
    [/9999px \(pill\)/, "pill radius"],
    [/shadow-1: `rgba\(0, 0, 0, 0\.08\) 0px 4px 12px 0px`/, "shadow"],
    [/max-width 1120px/, "container width"],
    [/\*\*Breakpoints:\*\* 768px, 1024px/, "breakpoints from the stylesheet"],
    [/3-column/, "grid columns"],
    [/\*\*Navigation\*\*: 4 links/, "navigation component"],
    [/\*\*Cards\*\*: 3 card-like/, "cards component"],
    [/\*\*Forms\*\*/, "forms component"],
    [/--color-primary: #2563EB;/, "CSS tokens"],
    [/`--brand`: `#2563eb`/, "page's own custom properties"],
    [/## Build steps/, "build steps"],
  ];
  for (const [re, label] of expect) t.ok(re.test(md), `brief has the ${label}`);
  await t.shot(page, "brief");

  // Sections.
  await clickHud(page, '#dp-sections input[value="components"]');
  md = await out();
  t.ok(!/## Components/.test(md) && /## Layout/.test(md), "unchecking a section removes it");

  // Copy and download.
  await clickHud(page, "#dp-copy");
  t.ok((await clipboardText(page)) === md, "Copy puts the brief on the clipboard");
  await env.sw.evaluate(() => {
    if (!self.__dzDlPatched) {
      const orig = chrome.downloads.download.bind(chrome.downloads);
      chrome.downloads.download = (opts, cb) => { (self.__dzDl = self.__dzDl || []).push({ url: String(opts.url), filename: opts.filename }); return orig(opts, cb); };
      self.__dzDlPatched = true;
    }
    self.__dzDl = [];
  });
  await clickHud(page, "#dp-download", { wait: 300 });
  let dls = [];
  for (let i = 0; i < 20 && !(dls.length && dls[0].state === "complete"); i++) { await sleep(200); dls = await env.downloads(); }
  const req = ((await env.sw.evaluate(() => self.__dzDl)) || [])[0];
  t.ok(req && /^Inspectr\/design-brief-127\.0\.0\.1\.md$/.test(req.filename) && /^data:text\/markdown/.test(req.url), `Download saves design-brief-<host>.md (${req && req.filename})`);
  t.ok(dls.length === 1 && dls[0].state === "complete", `the download completes (${JSON.stringify(dls[0] || {})})`);
  if (req) {
    const body = Buffer.from(req.url.split(",")[1], "base64").toString("utf8");
    t.ok(body === md, "downloaded file holds the brief");
  }
  if (dls[0] && fs.existsSync(dls[0].filename)) t.ok(fs.readFileSync(dls[0].filename, "utf8") === md, "file on disk holds the brief");

  // JSON tokens.
  await clickHud(page, '[data-format="json"]');
  let json = null;
  try { json = JSON.parse(await out()); } catch (e) { /* fails below */ }
  t.ok(json && json.color.primary === "#2563EB" && json.spacingUnit === 8 && json.font.heading === "Georgia", "JSON format is valid design tokens");
  t.ok((await page.locator(inHud("#dp-download")).innerText()) === "Download .json", "download follows the format");
  await clickHud(page, '[data-format="md"]');

  // Element scope.
  await clickHud(page, "#dp-scope-pick");
  const card = await page.locator("#card-2").boundingBox();
  await page.mouse.move(card.x + 4, card.y + 4);
  await page.mouse.move(card.x + 8, card.y + card.height - 8, { steps: 3 });
  await page.mouse.click(card.x + 8, card.y + card.height - 8);
  await sleep(300);
  md = await out();
  t.ok(/Scope: Element #card-2/.test(md) && !/Navigation/.test(md), "picked element is analysed on its own");
  t.ok(/\| Background \| `#F3F4F6` \|/.test(md), "element scope uses the card's own background");
  await clickHud(page, "#dp-scope-page");
  t.ok(/Scope: Whole page/.test(await out()), "back to the whole page");

  await page.keyboard.press("Escape");
  await sleep(250);
  await assertClean(t, page, base, "design-prompt off");
  const prefs = (await env.storage("designPromptPrefs")).designPromptPrefs;
  t.ok(prefs && !prefs.sections.includes("components"), "section choices are remembered");
});
