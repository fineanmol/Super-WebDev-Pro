// Data, content and media tools (group "data"): Table Capture, Web Scraper,
// Page to Markdown, Reader Mode, Save as PDF and Picture-in-Picture.
// Test names stay unique across all tests*.mjs files ("<id>" or "<id>-<aspect>").
//
//   E2E_BUILD_DIR=<private dir> E2E_OUT=<dir> E2E_ONLY=table-capture,web-scraper npm run test:e2e
import fs from "node:fs";
import path from "node:path";
import {
  HOST, toolSmoke, activate, hudState, clickHud, baselineOf, assertClean, clipboardText, sleep, hover, clickAt,
} from "./lib.mjs";

const T = [];
const test = (name, run, extra = {}) => T.push({ name, run, ...extra });
export const TESTS = T;

const inHud = (sel) => `${HOST} ${sel}`;
const fx = (name) => `data/${name}`;

// Text of a HUD element (shadow DOM pierced by Playwright's CSS engine).
async function hudText(page, sel) {
  return page.locator(inHud(sel)).first().innerText({ timeout: 3000 }).catch(() => "");
}

async function download(page, t, action, label) {
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 6000 }).catch(() => null),
    action(),
  ]);
  if (!dl) return null;
  const p = await dl.path();
  const buf = fs.readFileSync(p);
  const name = dl.suggestedFilename();
  fs.copyFileSync(p, path.join(t.outDir, `${t.name}--${label}--${name}`));
  return { name, buf, text: buf.toString("utf8") };
}

// Reads the entries of a stored (uncompressed) ZIP, as written by the
// extension's .xlsx writer.
function readStoredZip(buf) {
  const files = {};
  let p = 0;
  while (p + 30 <= buf.length && buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8);
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extra = buf.readUInt16LE(p + 28);
    const name = buf.slice(p + 30, p + 30 + nameLen).toString("utf8");
    const start = p + 30 + nameLen + extra;
    files[name] = method === 0 ? buf.slice(start, start + size).toString("utf8") : null;
    p = start + size;
  }
  return files;
}

async function noPageClicks(page) {
  return page.evaluate(() => (window.__fixture ? window.__fixture.clicks || 0 : 0));
}

// ---------------------------------------------------------------------------
// Table Capture
// ---------------------------------------------------------------------------
test("table-capture", async (t, env) => {
  await toolSmoke(t, env, "table-capture", { expectText: /\d+ tables? found|No tables/ });
});

test("table-capture-export", async (t, env) => {
  const page = await env.openPage(t, env.url(fx("table-capture-tables.html")));
  const base = await baselineOf(page);
  let hs = await activate(page, "table-capture");
  t.ok(hs.drawerVisible && hs.drawerTitle === "Table Capture", `drawer opens titled Table Capture (${hs.drawerTitle})`);
  t.ok(/3 tables found/.test(hs.drawerText), `finds the 2 data tables and the ARIA grid, skipping the layout and hidden tables (${(await hudText(page, "#tc-summary"))})`);
  const items = await page.locator(inHud("#tc-list .dt-item")).allInnerTexts();
  t.ok(/Regional sales/.test(items[0] || "") && /5 × 4/.test(items[0] || ""), `first table is labelled by its caption with its size (${(items[0] || "").replace(/\s+/g, " ")})`);
  t.ok(/Team directory/.test(items[1] || "") && /ARIA grid/.test(items[1] || ""), `ARIA grid listed with its aria-label (${(items[1] || "").replace(/\s+/g, " ")})`);
  t.ok(/Price list/.test(items[2] || ""), `untitled table labelled by the heading above it (${(items[2] || "").replace(/\s+/g, " ")})`);

  // Select the first table: preview with escaped content.
  await clickHud(page, '#tc-list .dt-item[data-i="0"]');
  const preview = await hudText(page, "#tc-detail .dt-table");
  t.ok(/Region/.test(preview) && /North/.test(preview) && /1,200/.test(preview), "preview shows the table's cells");
  t.ok(/<img src=x onerror=alert\(1\)>/.test(preview), "cell markup from the page is shown as text, not parsed");
  const injected = await page.evaluate(() => !!document.getElementById("super-webdev-hud-host").shadowRoot.querySelector("#tc-detail img"));
  t.ok(!injected, "no <img> from the page's cell text was created in the HUD");
  await t.shot(page, "preview");

  // Copy for Sheets: TSV on the clipboard.
  await clickHud(page, "#tc-copy-sheets");
  const clip = await clipboardText(page);
  const lines = clip.split(/\r?\n/);
  t.ok(lines[0] === "Region\tQ1\tQ2\tNotes", `clipboard first row is tab-separated header (${JSON.stringify(lines[0])})`);
  t.ok(lines[2] && lines[2].startsWith("North\t800"), `rowspan value repeated into the next row (${JSON.stringify(lines[2])})`);
  t.ok(/^South\tn\/a\tn\/a\t"?'=HYPERLINK/.test(lines[3] || ""), `colspan repeated and formula neutralised (${JSON.stringify(lines[3])})`);

  // CSV download.
  const csv = await download(page, t, () => clickHud(page, '[data-dl="csv"]'), "csv");
  t.ok(!!csv, "CSV button downloads a file");
  if (csv) {
    t.ok(/regional-sales\.csv$/.test(csv.name), `CSV filename names the table (${csv.name})`);
    t.ok(csv.text.includes('"Says ""hello"", then leaves"'), "CSV quotes cells with commas and doubles inner quotes");
    t.ok(csv.text.includes('"1,200"'), "CSV quotes numbers containing commas");
    t.ok(csv.text.includes('"Line one\nLine two"'), "CSV keeps line breaks inside a quoted cell");
  }

  // JSON download: header row becomes keys.
  const json = await download(page, t, () => clickHud(page, '[data-dl="json"]'), "json");
  let parsed = null;
  try { parsed = json && JSON.parse(json.text); } catch (e) {}
  t.ok(Array.isArray(parsed) && parsed.length === 4 && parsed[0].Region === "North" && parsed[0].Q2 === "1350.5", `JSON is an array of row objects keyed by the header (${json ? json.text.slice(0, 80).replace(/\s+/g, " ") : "none"})`);

  // Markdown download.
  const md = await download(page, t, () => clickHud(page, '[data-dl="md"]'), "md");
  t.ok(md && /^\| Region \| Q1 \| Q2 \| Notes \|\n\| --- \| --- \| --- \| --- \|/.test(md.text) && /Line one<br>Line two/.test(md.text), "Markdown table has a header, separator and <br> for line breaks");

  // Excel: a real .xlsx (zip) with numbers as numbers.
  const xl = await download(page, t, () => clickHud(page, '[data-dl="xlsx"]'), "xlsx");
  t.ok(!!xl && /\.xlsx$/.test(xl.name), `Excel button downloads an .xlsx (${xl && xl.name})`);
  if (xl) {
    const z = readStoredZip(xl.buf);
    const sheet = z["xl/worksheets/sheet1.xml"] || "";
    t.ok(xl.buf.readUInt32LE(0) === 0x04034b50 && !!z["[Content_Types].xml"] && !!z["xl/workbook.xml"], `xlsx is a ZIP package with the workbook parts (${Object.keys(z).join(", ")})`);
    t.ok(/<t xml:space="preserve">Region<\/t>/.test(sheet) && /<v>1350.5<\/v>/.test(sheet), "sheet holds the header as text and 1350.5 as a number");
    t.ok(/&lt;img src=x onerror=alert\(1\)&gt;/.test(sheet), "cell text is XML-escaped in the sheet");
    t.ok(/<sheet name="Regional sales"/.test(z["xl/workbook.xml"] || ""), "sheet is named after the table");
  }

  // Options: links as URL column.
  await page.locator(inHud("#tc-opt-links")).selectOption("columns");
  await sleep(200);
  const head = await page.locator(inHud("#tc-detail thead")).innerText();
  t.ok(/Notes URL/.test(head), `"Add a URL column" adds a Notes URL column (${head.replace(/\s+/g, " ")})`);
  await clickHud(page, '[data-copy="csv"]');
  const clip2 = await clipboardText(page);
  t.ok(/North report,http:\/\/127\.0\.0\.1:\d+\/other\.html#north/.test(clip2) || /North report,http:\/\/localhost:\d+\/other\.html#north/.test(clip2), `copied CSV carries the absolute link URL (${clip2.split("\n")[1]})`);

  // Keyboard: arrow down moves to the ARIA grid.
  await page.locator(inHud('#tc-list .dt-item[data-i="0"]')).focus();
  await page.keyboard.press("ArrowDown");
  await sleep(250);
  const sel = await page.locator(inHud('#tc-list .dt-item[aria-selected="true"]')).getAttribute("data-i");
  t.ok(sel === "1", `ArrowDown selects the next table (selected ${sel})`);
  await clickHud(page, '[data-copy="json"]');
  const gridJson = await clipboardText(page);
  let g = null;
  try { g = JSON.parse(gridJson); } catch (e) {}
  t.ok(Array.isArray(g) && g.length === 2 && g[0].Name === "Ada" && g[1].City === "Portland", `ARIA grid exports as rows (${gridJson.slice(0, 80).replace(/\s+/g, " ")})`);
  await t.shot(page, "aria-grid");

  // Options persist.
  const prefs = (await env.storage("tableCapturePrefs")).tableCapturePrefs || {};
  t.ok(prefs.links === "columns", `options are remembered (${JSON.stringify(prefs)})`);

  await page.keyboard.press("Escape");
  await sleep(300);
  await assertClean(t, page, base, "after Escape");
  const outlines = await page.evaluate(() => !!document.getElementById("super-webdev-hud-host").shadowRoot.getElementById("sdp-multi-outline-layer"));
  t.ok(!outlines, "table outline removed when the tool is turned off");
});

test("table-capture-pick", async (t, env) => {
  const page = await env.openPage(t, env.url(fx("table-capture-tables.html")));
  await activate(page, "table-capture");
  await clickHud(page, "#tc-pick");
  const clicksBefore = await noPageClicks(page);
  await hover(page, "#prices td");
  let hs = await hudState(page);
  t.ok(hs.highlightVisible && /Capture this table/.test(hs.labelText), `hovering a cell highlights its table (${hs.labelText})`);
  await clickAt(page, "#prices td");
  t.ok((await noPageClicks(page)) === clicksBefore, "the picking click does not reach the page");
  const sel = await page.locator(inHud('#tc-list .dt-item[aria-selected="true"] .dt-item-title')).innerText().catch(() => "");
  t.ok(/Price list/.test(sel), `clicking a table on the page selects it (${sel})`);
  const preview = await hudText(page, "#tc-detail .dt-table");
  t.ok(/Widget/.test(preview) && /19.50/.test(preview), "picked table is previewed");
  // Escape while picking cancels the pick only.
  await clickHud(page, "#tc-pick");
  await page.keyboard.press("Escape");
  await sleep(250);
  hs = await hudState(page);
  t.ok(hs.drawerVisible && hs.activeBtns.join() === "table-capture", "Escape while picking cancels the pick but keeps the tool open");
  await page.keyboard.press("Escape");
  await sleep(250);
  hs = await hudState(page);
  t.ok(!hs.drawerVisible && hs.activeBtns.length === 0, "second Escape turns the tool off");
});

test("table-capture-empty", async (t, env) => {
  const page = await env.openPage(t, env.url("empty.html"));
  const hs = await activate(page, "table-capture");
  t.ok(/No tables on this page/.test(hs.drawerText), "empty state explains there are no tables");
  t.ok(/Web Scraper/.test(hs.drawerText), "empty state points to the Web Scraper");
  await t.shot(page, "empty");
});

// ---------------------------------------------------------------------------
// Web Scraper
// ---------------------------------------------------------------------------
test("web-scraper", async (t, env) => {
  await toolSmoke(t, env, "web-scraper", { expectText: /Select items/ });
});

test("web-scraper-flow", async (t, env) => {
  const page = await env.openPage(t, env.url(fx("web-scraper-list.html")));
  const base = await baselineOf(page);
  const url0 = page.url();
  let hs = await activate(page, "web-scraper");
  t.ok(hs.drawerVisible && hs.drawerTitle === "Web Scraper", "drawer opens titled Web Scraper");
  t.ok(/Recipes for 127\.0\.0\.1|Recipes for localhost/.test(hs.drawerText), "recipes are scoped to this site");

  await clickHud(page, "#ws-pick-item");
  const clicks0 = await noPageClicks(page);
  await hover(page, '.product[data-sku="C3"] .price');
  hs = await hudState(page);
  t.ok(hs.highlightVisible && /5 similar/.test(hs.labelText), `hovering shows how many similar items would be picked (${hs.labelText})`);
  const live = await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.querySelectorAll("#sdp-multi-outline-layer .sdp-outline-box").length);
  t.ok(live === 5, `all similar items are outlined while hovering (${live})`);
  await t.shot(page, "hover");
  await clickAt(page, '.product[data-sku="C3"] .price');
  t.ok(page.url() === url0 && (await noPageClicks(page)) === clicks0, "picking does not click or navigate the page");
  const sel = await page.locator(inHud("#ws-item")).inputValue();
  t.ok(/product/.test(sel) && !/active/.test(sel), `item selector generalises to the cards, without state classes (${sel})`);
  const count = await hudText(page, "#ws-count");
  t.ok(count === "5 items", `5 items found (${count})`);
  const heads = await page.locator(inHud("#ws-root .dt-table thead th")).allInnerTexts();
  t.ok(heads.join(",") === "#,title,price,url,image", `title, price, link and image fields are added automatically (${heads.join(",")})`);
  let preview = await hudText(page, "#ws-root .dt-table tbody");
  t.ok(/Alpha & Co "deluxe"/.test(preview) && /\$12\.50/.test(preview), "preview shows text values");
  t.ok(/\/p\/alpha/.test(preview) && /^http/m.test(preview.split("\t").find((c) => /p\/alpha/.test(c)) || "http"), "link values are absolute URLs");
  t.ok(/<b onmouseover=alert\(1\)>Gamma/.test(preview), "page text that looks like markup is shown as text");
  const injected = await page.evaluate(() => !!document.getElementById("super-webdev-hud-host").shadowRoot.querySelector("#ws-root tbody b"));
  t.ok(!injected, "no element from page text is created in the HUD");
  await t.shot(page, "picked");

  // Pick a field by clicking inside an item.
  await clickHud(page, "#ws-pick-field");
  await hover(page, '.product[data-sku="B2"] .rating');
  hs = await hudState(page);
  t.ok(hs.highlightVisible && /Field: span\.rating/.test(hs.labelText), `field picking highlights parts of items (${hs.labelText})`);
  await clickAt(page, '.product[data-sku="B2"] .rating');
  const heads2 = await page.locator(inHud("#ws-root .dt-table thead th")).allInnerTexts();
  t.ok(heads2.includes("rating"), `clicked element becomes a "rating" field (${heads2.join(",")})`);
  preview = await hudText(page, "#ws-root .dt-table tbody");
  t.ok(/4\.5/.test(preview) && /2\.2/.test(preview), "rating values appear for every item");

  // Manual field: attribute of the item itself.
  await clickHud(page, "#ws-add-field");
  const last = page.locator(inHud("#ws-fields .dt-field")).last();
  await last.locator('[data-k="name"]').fill("sku");
  await last.locator('[data-k="type"]').selectOption("attr");
  await sleep(150);
  await page.locator(inHud("#ws-fields .dt-field")).last().locator('[data-k="attr"]').fill("data-sku");
  await sleep(500);
  preview = await hudText(page, "#ws-root .dt-table tbody");
  t.ok(/A1/.test(preview) && /E5/.test(preview), "an attribute field reads data-sku from each item");

  // Invalid selector: error state, then fix.
  await page.locator(inHud("#ws-item")).fill("article.product[");
  await sleep(500);
  t.ok(/Not a valid CSS selector/.test(await hudText(page, "#ws-item-err")), "an invalid item selector shows an error");
  t.ok(await page.locator(inHud("#ws-item")).evaluate((el) => el === el.getRootNode().activeElement), "focus stays in the selector while typing");
  await page.locator(inHud("#ws-item")).fill("article.product");
  await sleep(500);
  t.ok((await hudText(page, "#ws-count")) === "5 items", "fixing the selector brings the items back");

  // Exports.
  await clickHud(page, "#ws-copy");
  const clip = await clipboardText(page);
  t.ok(/^title\tprice\turl\timage\trating\tsku\r?\n/.test(clip) && clip.trim().split(/\r?\n/).length === 6, `copy gives a header plus 5 tab-separated rows (${clip.split("\n")[0]})`);
  const csv = await download(page, t, () => clickHud(page, '#ws-root [data-dl="csv"]'), "csv");
  t.ok(csv && /scrape\.csv$/.test(csv.name) && csv.text.includes('"Alpha & Co ""deluxe"""') && csv.text.trim().split(/\r?\n/).length === 6, `CSV download has every row, quoted correctly (${csv && csv.name})`);
  const json = await download(page, t, () => clickHud(page, '#ws-root [data-dl="json"]'), "json");
  let arr = null;
  try { arr = JSON.parse(json.text); } catch (e) {}
  t.ok(Array.isArray(arr) && arr.length === 5 && arr[3].sku === "D4" && /\/p\/delta$/.test(arr[3].url), "JSON download is an array of objects keyed by field name");

  // Save a recipe, reload, load it back.
  await page.locator(inHud("#ws-recipe-name")).fill("Products");
  await clickHud(page, "#ws-save");
  const stored = (await env.storage("webScraperRecipes")).webScraperRecipes || {};
  const hostKey = Object.keys(stored)[0];
  t.ok(hostKey && stored[hostKey][0].name === "Products" && stored[hostKey][0].fields.length === 6, `recipe saved for ${hostKey}`);
  await page.keyboard.press("Escape");
  await sleep(300);
  await assertClean(t, page, base, "after Escape");

  await page.reload({ waitUntil: "load" });
  await env.openSidebar(page);
  hs = await activate(page, "web-scraper");
  t.ok(/Products \(6 fields\)/.test(hs.drawerText), "saved recipe is listed after a reload");
  await clickHud(page, "#ws-load");
  t.ok((await hudText(page, "#ws-count")) === "5 items" && (await page.locator(inHud("#ws-root .dt-table thead th")).count()) === 7, "loading the recipe restores items and fields");
  await t.shot(page, "recipe-loaded");
  await clickHud(page, "#ws-delete");
  const after = (await env.storage("webScraperRecipes")).webScraperRecipes || {};
  t.ok(!after[hostKey], "deleting the recipe removes it from storage");
});

// ---------------------------------------------------------------------------
// Page to Markdown
// ---------------------------------------------------------------------------
async function mdValue(page) {
  return page.locator(inHud("#md-out")).inputValue();
}

test("page-to-markdown", async (t, env) => {
  await toolSmoke(t, env, "page-to-markdown", { expectText: /Main content/ });
});

test("page-to-markdown-convert", async (t, env) => {
  const page = await env.openPage(t, env.url(fx("page-to-markdown-article.html")));
  const base = await baselineOf(page);
  const origin = new URL(page.url()).origin;
  let hs = await activate(page, "page-to-markdown");
  t.ok(hs.drawerVisible && hs.drawerTitle === "Page to Markdown", "drawer opens titled Page to Markdown");
  t.ok(/From article#post/.test(hs.drawerText), `main content is found in the article (${(await hudText(page, "#md-source"))})`);
  const md = await mdValue(page);
  fs.writeFileSync(path.join(t.outDir, "page-to-markdown--main.md"), md);
  const has = (s, label) => t.ok(md.includes(s), `${label}: ${JSON.stringify(s)}`);
  t.ok(md.startsWith("# Edge caching explained\n\n"), "starts with the title as a # heading");
  t.ok((md.match(/^# Edge caching explained$/gm) || []).length === 1, "the title heading is not duplicated");
  has("**close to your visitors**", "bold");
  has("_shorter distance_", "italic");
  has(`[caching docs](${origin}/other.html#docs "Docs")`, "absolute link with title");
  has("`acme cache purge`", "inline code");
  has("Literal \\*asterisks\\*", "literal asterisks are escaped");
  has("&lt;script>", "a literal <script> stays text");
  has("## Why it matters", "h2");
  has("- Lower latency for **global** users", "bullet list");
  has("\n  - Fewer database queries", "nested list indented under its item");
  has("3. Set a `Cache-Control` header\n4. Purge on deploy", "ordered list keeps its start number");
  has('```js\n// cache for one hour\nres.setHeader("Cache-Control", "public, max-age=3600");\nconst s = `template ${value}`;\n```', "fenced code block with language and backticks intact");
  has("> The fastest request is the one you never make.", "blockquote");
  has("| Asset | TTL |\n| --- | ---: |\n| HTML | 5 min |\n| Images \\| icons | 1 year |", "GFM table with alignment and escaped pipe");
  has(`![Cache diagram](${origin}/img/photo-1x.svg)`, "image with absolute URL");
  has("_How a request reaches the edge_", "figure caption");
  for (const junk of ["SECRET", "Advertisement", "Related", "Tweet", "Archive", "We use cookies", "Privacy"]) {
    t.ok(!md.includes(junk), `leaves out page clutter: ${junk}`);
  }
  t.ok(/\d+ words/.test(await hudText(page, "#md-stats")) && /1 table/.test(await hudText(page, "#md-stats")), `stats line (${await hudText(page, "#md-stats")})`);
  await t.shot(page, "main");

  // Copy and download.
  await clickHud(page, "#md-copy");
  t.ok((await clipboardText(page)) === md, "Copy puts the Markdown on the clipboard");
  const dl = await download(page, t, () => clickHud(page, "#md-download"), "md");
  t.ok(dl && dl.name === "edge-caching-explained.md" && dl.text === md, `Download saves the .md file (${dl && dl.name})`);

  // Options.
  await page.locator(inHud("#md-opt-front")).check();
  await sleep(200);
  let v = await mdValue(page);
  t.ok(v.startsWith('---\ntitle: "Edge caching explained"\nsource: "') && /author: "Grace Hopper"/.test(v) && /published: "2026-03-14"/.test(v), "front matter carries title, source, author and date");
  await page.locator(inHud("#md-opt-links")).selectOption("reference");
  await sleep(200);
  v = await mdValue(page);
  t.ok(/\[caching docs\]\[1\]/.test(v) && new RegExp(`^\\[1\\]: ${origin}/other.html#docs "Docs"$`, "m").test(v), "reference-style links list URLs at the end");
  await page.locator(inHud("#md-opt-images")).uncheck();
  await sleep(200);
  t.ok(!/!\[/.test(await mdValue(page)), "images can be left out");
  const prefs = (await env.storage("pageToMarkdownPrefs")).pageToMarkdownPrefs || {};
  t.ok(prefs.frontMatter === true && prefs.links === "reference" && prefs.images === false, "options are remembered");

  // Editing updates the stats; Ctrl+Enter copies the edited text.
  await page.locator(inHud("#md-out")).fill("# Hi\n\nTwo words");
  await sleep(150);
  t.ok(/^3 words/.test(await hudText(page, "#md-stats")), `stats follow edits (${await hudText(page, "#md-stats")})`);
  await page.locator(inHud("#md-out")).press("Control+Enter");
  await sleep(300);
  t.ok((await clipboardText(page)) === "# Hi\n\nTwo words", "Ctrl+Enter copies the edited Markdown");

  // Whole page includes navigation.
  await clickHud(page, '[data-src="page"]');
  v = await mdValue(page);
  t.ok(/Archive/.test(v) && /Related/.test(v) && !/SECRET/.test(v), "Whole page keeps navigation and sidebars but not hidden text");

  // Pick an element with the keyboard to widen the pick.
  await clickHud(page, '[data-src="element"]');
  t.ok((await mdValue(page)) === "" && /pick an element/i.test(await hudText(page, "#md-source")), "Pick element waits for a click");
  await page.locator("#ttl-table").scrollIntoViewIfNeeded();
  await sleep(150);
  await hover(page, "#ttl-table tbody td");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowUp");
  hs = await hudState(page);
  t.ok(/Convert table#ttl-table/.test(hs.labelText), `Arrow Up widens the pick to the table (${hs.labelText})`);
  await page.keyboard.press("Enter");
  await sleep(250);
  v = await mdValue(page);
  t.ok(/^(---[\s\S]*?---\n\n)?\| Asset \| TTL \|/.test(v) && !/Edge caching keeps/.test(v), `picked element alone is converted (${v.replace(/^---[\s\S]*?---\n\n/, "").slice(0, 60).replace(/\n/g, "⏎")})`);
  await t.shot(page, "picked");

  await page.keyboard.press("Escape");
  await sleep(300);
  await assertClean(t, page, base, "after Escape");
});

test("page-to-markdown-empty", async (t, env) => {
  const page = await env.openPage(t, env.url("empty.html"));
  await activate(page, "page-to-markdown");
  const ph = await page.locator(inHud("#md-out")).getAttribute("placeholder");
  const v = await mdValue(page);
  t.ok(v.trim() === "" || v.trim().length < 80, `nearly empty page gives little or no Markdown (${JSON.stringify(v.slice(0, 80))})`);
  t.ok(/Whole page|pick an element/i.test(ph || ""), `empty output explains what to try (${ph})`);
});

// The page's own markup (minus our HUD host), to prove a tool left it as it was.
async function pageSnapshot(page) {
  return page.evaluate(() => {
    const clone = document.documentElement.cloneNode(true);
    const host = clone.querySelector("#super-webdev-hud-host");
    if (host) host.remove();
    return clone.outerHTML;
  });
}

// ---------------------------------------------------------------------------
// Reader Mode
// ---------------------------------------------------------------------------
async function readerInfo(page) {
  return page.evaluate(() => {
    const root = document.getElementById("super-webdev-hud-host").shadowRoot;
    const o = root.getElementById("inspectr-reader-overlay");
    if (!o) return null;
    const scroller = o.querySelector(".rd-scroll");
    const art = o.querySelector("article");
    const cs = getComputedStyle(scroller);
    const r = o.getBoundingClientRect();
    return {
      visible: r.width > 0 && r.height > 0 && getComputedStyle(o).display !== "none",
      theme: o.dataset.theme,
      font: o.dataset.font,
      title: (o.querySelector(".rd-title") || {}).textContent,
      meta: (o.querySelector(".rd-meta") || {}).innerText,
      text: o.querySelector(".rd-body").innerText,
      bg: cs.backgroundColor,
      fg: cs.color,
      muted: getComputedStyle(o.querySelector(".rd-meta")).color,
      link: (o.querySelector(".rd-body a") ? getComputedStyle(o.querySelector(".rd-body a")).color : null),
      fontSize: getComputedStyle(art).fontSize,
      maxWidth: getComputedStyle(art).maxWidth,
      fontFamily: getComputedStyle(art).fontFamily,
      scrollTop: scroller.scrollTop,
      scripts: o.querySelectorAll(".rd-body script, .rd-body style, .rd-body iframe, .rd-body [onerror], .rd-body [onclick]").length,
      linkTargets: Array.from(o.querySelectorAll(".rd-body a[href]")).every((a) => a.target === "_blank" && /noopener/.test(a.rel)),
      images: o.querySelectorAll(".rd-body img").length,
      articleRight: art.getBoundingClientRect().right,
    };
  });
}

function parseRgb(s) { const m = String(s).match(/\d+(\.\d+)?/g) || [0, 0, 0]; return m.slice(0, 3).map(Number); }
function lum([r, g, b]) { const c = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b); }
function contrast(a, b) { const x = lum(parseRgb(a)), y = lum(parseRgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

test("reader-mode", async (t, env) => {
  await toolSmoke(t, env, "reader-mode", { expectText: /min read/ });
});

test("reader-mode-view", async (t, env) => {
  const page = await env.openPage(t, env.url(fx("page-to-markdown-article.html")));
  const base = await baselineOf(page);
  const before = await pageSnapshot(page);
  let hs = await activate(page, "reader-mode");
  t.ok(hs.drawerVisible && hs.drawerTitle === "Reader Mode", "drawer opens titled Reader Mode");
  let r = await readerInfo(page);
  t.ok(r && r.visible, "reader overlay covers the page");
  t.ok(r && r.title === "Edge caching explained", `article title shown (${r && r.title})`);
  t.ok(r && /Grace Hopper/.test(r.meta) && /\d+ min read/.test(r.meta) && /2026/.test(r.meta), `byline, date and reading time shown (${r && r.meta.replace(/\s+/g, " ")})`);
  t.ok(r && /close to your visitors/.test(r.text) && /Why it matters/.test(r.text), "article text is shown");
  t.ok(r && !/Advertisement|We use cookies|DNS deep dive|SECRET/.test(r.text), "ads, cookie banner, sidebar and hidden text are left out");
  t.ok(r && r.scripts === 0, "no scripts, styles, frames or event handlers are copied into the reader");
  t.ok(r && r.linkTargets && r.images === 1, "links open in a new tab and images are kept");
  t.ok(r && r.articleRight < hs.drawerRect.x, `article column stays clear of the drawer (${r && Math.round(r.articleRight)} < ${Math.round(hs.drawerRect.x)})`);
  await t.shot(page, "light");

  // Every theme keeps text, secondary text and links at WCAG AA contrast.
  for (const theme of ["light", "sepia", "dark", "graphite"]) {
    await clickHud(page, `[data-pref="theme"][data-val="${theme}"]`, { wait: 150 });
    r = await readerInfo(page);
    const c1 = contrast(r.fg, r.bg), c2 = contrast(r.muted, r.bg), c3 = r.link ? contrast(r.link, r.bg) : 99;
    t.ok(r.theme === theme && c1 >= 7 && c2 >= 4.5 && c3 >= 4.5, `${theme} theme: text ${c1.toFixed(1)}:1, meta ${c2.toFixed(1)}:1, links ${c3.toFixed(1)}:1`);
    if (theme === "dark") await t.shot(page, "dark");
  }

  // Size buttons and keyboard shortcuts.
  await clickHud(page, `[data-pref="theme"][data-val="light"]`, { wait: 100 });
  const size0 = parseFloat((await readerInfo(page)).fontSize);
  await clickHud(page, "#rd-bigger", { wait: 100 });
  await page.keyboard.press("+");
  await sleep(100);
  r = await readerInfo(page);
  t.ok(parseFloat(r.fontSize) === size0 + 2, `A+ and the + key enlarge the text (${size0} -> ${r.fontSize})`);
  t.ok((await hudText(page, "#rd-size")) === `${size0 + 2}px`, "drawer shows the current size");
  await page.keyboard.press("-");
  await sleep(100);
  t.ok(parseFloat((await readerInfo(page)).fontSize) === size0 + 1, "the - key shrinks the text");
  await page.keyboard.press("t");
  await sleep(100);
  t.ok((await readerInfo(page)).theme === "sepia", "T cycles the theme");
  const w0 = (await readerInfo(page)).maxWidth;
  await page.keyboard.press("w");
  await sleep(100);
  t.ok((await readerInfo(page)).maxWidth !== w0, "W changes the line width");
  await page.keyboard.press("f");
  await sleep(100);
  r = await readerInfo(page);
  t.ok(r.font === "sans" && !/Georgia/.test(r.fontFamily), `F switches the font (${r.font})`);

  // Contents jumps to a section.
  await clickHud(page, '#rd-toc [data-h="1"]', { wait: 200 });
  t.ok((await readerInfo(page)).scrollTop > 200, "Contents entries scroll the reader to the heading");
  await t.shot(page, "toc");

  const prefs = (await env.storage("readerPrefs")).readerPrefs || {};
  t.ok(prefs.theme === "sepia" && prefs.font === "sans" && prefs.size === size0 + 1, `preferences are remembered (${JSON.stringify(prefs)})`);

  await page.keyboard.press("Escape");
  await sleep(300);
  t.ok((await readerInfo(page)) === null, "Escape closes the reader");
  await assertClean(t, page, base, "after Escape");
  t.ok((await pageSnapshot(page)) === before, "the page's DOM is exactly as before");

  // Preferences apply next time.
  await activate(page, "reader-mode");
  r = await readerInfo(page);
  t.ok(r && r.theme === "sepia" && r.font === "sans", "remembered theme and font are used when reopened");
});

test("reader-mode-empty", async (t, env) => {
  const page = await env.openPage(t, env.url("empty.html"));
  await activate(page, "reader-mode");
  const r = await readerInfo(page);
  t.ok(r && /no readable text/i.test(await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.getElementById("inspectr-reader-overlay").innerText)), "an empty page says there is nothing to read");
});

// ---------------------------------------------------------------------------
// Save as PDF
// ---------------------------------------------------------------------------
async function styleOf(page, sel) {
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { display: cs.display, position: cs.position, adjust: cs.printColorAdjust || cs.webkitPrintColorAdjust, visible: el.getClientRects().length > 0 };
  }, sel);
}

test("save-pdf", async (t, env) => {
  await toolSmoke(t, env, "save-pdf", { expectText: /Save as PDF/ });
});

test("save-pdf-print", async (t, env) => {
  const page = await env.openPage(t, env.url(fx("page-to-markdown-article.html")));
  const base = await baselineOf(page);
  const before = await pageSnapshot(page);
  let hs = await activate(page, "save-pdf");
  t.ok(hs.drawerVisible && hs.drawerTitle === "Save as PDF", "drawer opens titled Save as PDF");
  const sum = await hudText(page, "#pdf-summary");
  t.ok(/hidden/.test(sum) && /sticky element/.test(sum), `summary says what will change (${sum})`);
  t.ok((await pageSnapshot(page)) === before, "opening the tool does not change the page");

  // Preview applies the print layout on screen.
  await clickHud(page, "#pdf-preview");
  const top = await styleOf(page, "#topbar");
  const sub = await styleOf(page, "#subnav");
  t.ok(top.display === "none", "fixed header is hidden");
  t.ok(sub.position === "static", "sticky sub-navigation stays, but in the normal flow");
  t.ok((await styleOf(page, "#cookie")).display === "none", "fixed cookie bar is hidden");
  t.ok((await styleOf(page, "#ad-1")).display === "none", "ad block is removed");
  t.ok(!(await styleOf(page, ".share-bar")).visible, "share buttons are removed");
  t.ok((await styleOf(page, "#post")).visible && (await styleOf(page, "#footer")).visible, "article and footer still print");
  t.ok((await styleOf(page, "#hero-band")).adjust === "exact", "background colours are kept (print-color-adjust: exact)");
  await t.shot(page, "preview-page");

  // Navigation + footer option.
  await page.locator(inHud('[data-opt="hideNav"]')).check();
  await sleep(200);
  t.ok((await styleOf(page, "#footer")).display === "none", "Hide navigation also hides the footer");

  // Main content mode prints only the article.
  await clickHud(page, '[data-mode="main"]');
  t.ok(/main content/.test(await hudText(page, "#pdf-summary")), "main content mode names the article");
  t.ok(!(await styleOf(page, "#related")).visible && (await styleOf(page, "#post")).visible, "main content mode hides the sidebar, keeps the article");
  await t.shot(page, "preview-main");

  // Print media with page size: check the real print rendering.
  await page.locator(inHud('[data-sel="size"]')).selectOption("A4");
  await page.locator(inHud('[data-sel="orientation"]')).selectOption("landscape");
  await sleep(150);
  const css = await page.evaluate(() => document.getElementById("inspectr-print-css").textContent);
  t.ok(/@page \{ size: A4 landscape;/.test(css), "paper size and orientation go into an @page rule");
  await page.emulateMedia({ media: "print" });
  const hudPrint = await page.evaluate(() => getComputedStyle(document.getElementById("super-webdev-hud-host")).display);
  t.ok(hudPrint === "none", "the Inspectr HUD never prints");
  try {
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    fs.writeFileSync(path.join(t.outDir, "save-pdf--main.pdf"), pdf);
    t.ok(pdf.slice(0, 5).toString() === "%PDF-", `print rendering produces a PDF (${pdf.length} bytes)`);
  } catch (e) {
    t.note(`page.pdf unavailable here: ${e.message.split("\n")[0]}`);
  }
  await page.emulateMedia({ media: "screen" });

  // Element mode: pick the table.
  await clickHud(page, '[data-mode="element"]');
  t.ok(/Pick the element/.test(await hudText(page, "#pdf-summary")) && await page.locator(inHud("#pdf-print")).isDisabled(), "element mode waits for a pick and disables printing");
  await page.locator("#ttl-table").scrollIntoViewIfNeeded();
  await sleep(100);
  await hover(page, "#ttl-table th");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await sleep(250);
  t.ok(/table#ttl-table/.test(await hudText(page, "#pdf-summary")), `Arrow Up + Enter picks the table (${await hudText(page, "#pdf-summary")})`);
  t.ok((await styleOf(page, "#ttl-table")).visible && !(await styleOf(page, "#intro")).visible && !(await styleOf(page, "#post-title")).visible, "only the picked element remains in the preview");
  await t.shot(page, "preview-element");

  // Stop preview: page back to normal.
  await clickHud(page, "#pdf-preview");
  t.ok((await pageSnapshot(page)) === before, "stopping the preview restores the page exactly");

  // Save as PDF opens the print dialog with the tuned stylesheet in place.
  await page.evaluate(() => {
    window.__printSeen = [];
    addEventListener("beforeprint", window.__onPrint = () => window.__printSeen.push({ css: !!document.getElementById("inspectr-print-css"), target: !!document.querySelector("[data-inspectr-pdf-target]"), hidden: document.querySelectorAll('[data-inspectr-pdf~="hide"]').length }));
  });
  await clickHud(page, "#pdf-print", { wait: 600 });
  const seen = await page.evaluate(() => { removeEventListener("beforeprint", window.__onPrint); return window.__printSeen; });
  t.ok(seen.length === 1 && seen[0].css && seen[0].target && seen[0].hidden > 0, `print is triggered with the print stylesheet applied (${JSON.stringify(seen)})`);
  t.ok((await pageSnapshot(page)) === before, "after printing the page is restored");

  const prefs = (await env.storage("savePdfPrefs")).savePdfPrefs || {};
  t.ok(prefs.hideNav === true && prefs.size === "A4" && prefs.mode === "page", `options are remembered, element mode is not (${JSON.stringify(prefs)})`);

  // Leave preview on, then Escape: everything is removed.
  await clickHud(page, '[data-mode="page"]');
  await clickHud(page, "#pdf-preview");
  await page.keyboard.press("Escape");
  await sleep(300);
  await assertClean(t, page, base, "after Escape");
  t.ok((await pageSnapshot(page)) === before, "turning the tool off during preview restores the page exactly");
});

// ---------------------------------------------------------------------------
// Picture-in-Picture
// ---------------------------------------------------------------------------
async function pipState(page) {
  return page.evaluate(() => ({
    pip: document.pictureInPictureElement ? (document.pictureInPictureElement.id || document.pictureInPictureElement.getAttribute("aria-label")) : null,
    v2Disabled: document.getElementById("v2").disablePictureInPicture,
  }));
}

test("picture-in-picture", async (t, env) => {
  await toolSmoke(t, env, "picture-in-picture", { expectText: /No videos on this page/ });
});

test("picture-in-picture-videos", async (t, env) => {
  const page = await env.openPage(t, env.url(fx("picture-in-picture-videos.html")));
  await page.waitForFunction(() => document.getElementById("v1").readyState >= 2 && document.getElementById("v2").readyState >= 2, null, { timeout: 5000 }).catch(() => {});
  const base = await baselineOf(page);
  let hs = await activate(page, "picture-in-picture");
  t.ok(hs.drawerVisible && hs.drawerTitle === "Picture-in-Picture", "drawer opens titled Picture-in-Picture");
  t.ok(/3 videos on this page/.test(hs.drawerText), `finds both page videos and the one inside a shadow root (${await hudText(page, "#pip-summary")})`);
  const names = await page.locator(inHud("#pip-list .dt-item-title")).allInnerTexts();
  t.ok(names.join("|") === "Demo stream|Locked player|Shadow DOM player", `videos are named from their labels (${names.join("|")})`);
  t.ok(/320×180/.test(hs.drawerText) && /Playing/.test(hs.drawerText), "size and playing state are shown");
  t.ok(/Site blocks PiP/.test(hs.drawerText) && /Pop out anyway/.test(hs.drawerText), "a video with disablePictureInPicture is flagged and can still be popped out");
  const thumbs = await page.evaluate(() => document.getElementById("super-webdev-hud-host").shadowRoot.querySelectorAll("#pip-list .dt-thumb canvas").length);
  t.ok(thumbs === 3, `each video gets a live thumbnail (${thumbs})`);
  await t.shot(page, "list");

  // Pop out the first video.
  await clickHud(page, '[data-pop="0"]', { wait: 800 });
  let ps = await pipState(page);
  const supported = await page.evaluate(() => document.pictureInPictureEnabled);
  if (ps.pip === "v1") {
    t.ok(true, "Pop out puts the video in Picture-in-Picture");
    t.ok(/In Picture-in-Picture/.test(await hudText(page, '#pip-list [data-i="0"]')) && /Close PiP/.test(await hudText(page, '[data-pop="0"]')), "the list marks it and offers Close PiP");
    await t.shot(page, "popped");
    await clickHud(page, '[data-pop="0"]', { wait: 600 });
    t.ok((await pipState(page)).pip === null, "Close PiP ends Picture-in-Picture");

    // The blocked video pops out anyway, and its flag comes back afterwards.
    await clickHud(page, '[data-pop="1"]', { wait: 800 });
    ps = await pipState(page);
    t.ok(ps.pip === "v2", "Pop out anyway works on a video with disablePictureInPicture");
    await page.evaluate(() => document.exitPictureInPicture());
    await sleep(400);
    t.ok((await pipState(page)).v2Disabled === true, "the site's disablePictureInPicture flag is restored after PiP closes");

    // Keyboard: P pops out the playing / largest video.
    await page.mouse.click(700, 500);
    await page.keyboard.press("p");
    await sleep(700);
    ps = await pipState(page);
    t.ok(ps.pip === "v1", `P pops out the largest playing video (${ps.pip})`);
    await page.keyboard.press("p");
    await sleep(500);
    t.ok((await pipState(page)).pip === null, "P again closes it");
  } else {
    const err = await hudText(page, '#pip-list [data-i="0"] .dt-error');
    t.ok(!!err, `when the browser refuses, the card explains why (${err})`);
    t.cannot(`requestPictureInPicture is not available in this headless browser (pictureInPictureEnabled=${supported}); the error path was checked instead`);
  }

  // Document Picture-in-Picture for any element.
  const docPip = await page.evaluate(() => !!window.documentPictureInPicture);
  const pickLabel = await hudText(page, "#pip-el-pick");
  if (!docPip) {
    t.ok(/Not available/.test(pickLabel), "without Document PiP the element button says it is not available");
    t.cannot("Document Picture-in-Picture is not exposed in headless Chromium");
  } else {
    await clickHud(page, "#pip-el-pick");
    await hover(page, "#clock");
    await clickAt(page, "#clock");
    await sleep(800);
    const moved = await page.evaluate(() => ({ placeholder: !!document.querySelector("[data-inspectr-pip-placeholder]"), clockInPage: !!document.getElementById("clock") }));
    if (moved.placeholder) {
      t.ok(!moved.clockInPage, "the element moves into the floating window, leaving a placeholder");
      await clickHud(page, "#pip-el-pick", { wait: 400 });
      const back = await page.evaluate(() => ({ placeholder: !!document.querySelector("[data-inspectr-pip-placeholder]"), clock: !!document.getElementById("clock") }));
      t.ok(back.clock && !back.placeholder, "Put it back returns the element to its place");
    } else {
      t.cannot(`documentPictureInPicture.requestWindow did not open a window in headless Chromium (toast: ${(await hudState(page)).toastText})`);
    }
  }

  await page.keyboard.press("Escape");
  await sleep(300);
  await assertClean(t, page, base, "after Escape");
});
