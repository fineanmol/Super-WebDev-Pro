// Captures the Chrome Web Store screenshots (1280x800) and promo tiles from the
// real unpacked extension in headless Chromium, on the fictional demo page in
// store/demo/. Run: npm run store:images   (output: store/images/)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { buildExtensionDir } from "../scripts/build.mjs";

const STORE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(STORE, "..");
const DEMO = path.join(STORE, "demo");
const OUT = path.join(STORE, "images");
const HOST = "#super-webdev-hud-host";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };

function serve() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p === "/") p = "/index.html";
    const file = path.resolve(DEMO, p.replace(/^\/+/, ""));
    if (!file.startsWith(DEMO + path.sep) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r({ server, origin: `http://127.0.0.1:${server.address().port}` })));
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, origin } = await serve();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "inspectr-store-"));
  // A private copy built with the E2E flag: the shipping bundle closes the
  // HUD's shadow root, which this script needs to drive the sidebar.
  const EXT = await buildExtensionDir(fs.mkdtempSync(path.join(os.tmpdir(), "inspectr-store-ext-")), { e2e: true });
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    channel: "chromium",
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--no-first-run"],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  await sleep(500);
  for (const p of ctx.pages()) await p.close().catch(() => {});

  const send = async (page, msg) => {
    const url = page.url();
    for (let i = 0; i < 20; i++) {
      const res = await sw.evaluate(([u, m]) => new Promise((r) => chrome.tabs.query({}, (tabs) => {
        const tab = tabs.find((t) => t.url === u);
        if (!tab) return r({ error: "no tab" });
        chrome.tabs.sendMessage(tab.id, m, (x) => r(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : x));
      })), [url, msg]);
      if (res && !res.error) return res;
      await sleep(150);
    }
    throw new Error(`message ${msg.action} failed`);
  };
  const hud = (sel) => page.locator(`${HOST} ${sel}`).first();
  const center = async (sel) => {
    const b = await page.locator(sel).first().boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const moveTo = async (sel) => { const c = await center(sel); await page.mouse.move(c.x - 4, c.y - 4); await page.mouse.move(c.x, c.y, { steps: 4 }); await sleep(250); return c; };
  const tool = async (id) => { await hud(`#sbtn-${id}`).click(); await sleep(700); };
  const reset = async () => { await page.keyboard.press("Escape"); await sleep(150); await page.keyboard.press("Escape"); await sleep(300); };
  const shot = async (name) => { const f = path.join(OUT, name); await page.screenshot({ path: f }); console.log("wrote", path.relative(REPO, f)); };

  let page = await ctx.newPage();
  await page.goto(origin + "/", { waitUntil: "load" });
  await send(page, { action: "show-sidebar" });
  await page.waitForFunction((h) => document.querySelector(h)?.shadowRoot?.querySelector(".sidebar-panel"), HOST);
  await sleep(600);

  // 1. CSS Inspector: lock the headline, then hover the main button.
  await tool("css-inspector");
  const h1 = await moveTo("#headline");
  await page.mouse.click(h1.x, h1.y);
  await sleep(600);
  await moveTo("#cta");
  await sleep(300);
  await shot("1-css-inspector.png");
  await reset();

  // 2. Colors: palette extracted from the page.
  await tool("color-palette");
  await sleep(500);
  await shot("2-color-palette.png");
  await reset();

  // 3. Measure: scroll the product cards into view, anchor on card 1,
  // hold Alt over card 2 to show the gap between them.
  await page.evaluate(() => window.scrollTo(0, 560));
  await sleep(400);
  await tool("page-ruler");
  const a = await moveTo("#card-1");
  await page.mouse.click(a.x, a.y);
  await sleep(300);
  await page.keyboard.down("Alt");
  await moveTo("#card-2");
  await sleep(500);
  await shot("3-page-ruler.png");
  await page.keyboard.up("Alt");
  await reset();
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);

  // 4. Responsive Viewer.
  await tool("responsive-viewer");
  await sleep(2500);
  await shot("4-responsive-viewer.png");
  await reset();

  // 5. SEO Meta.
  await tool("seo-meta");
  await sleep(500);
  await shot("5-seo-meta.png");
  await reset();

  // Promo tiles rendered from HTML with the real icon.
  const icon = "data:image/png;base64," + fs.readFileSync(path.join(REPO, "assets/icon128.png")).toString("base64");
  const tile = (w, h, iconSize, title, line, sub) => `<!doctype html><html><body style="margin:0;width:${w}px;height:${h}px;background:#0b1115;display:flex;align-items:center;gap:${Math.round(w * 0.05)}px;padding:0 ${Math.round(w * 0.08)}px;box-sizing:border-box;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;overflow:hidden;position:relative">
    <div style="position:absolute;inset:0;background:radial-gradient(circle at 18% 50%,rgba(94, 234, 212,.28),transparent 55%),radial-gradient(circle at 95% 10%,rgba(14, 165, 233,.18),transparent 45%)"></div>
    <img src="${icon}" style="width:${iconSize}px;height:${iconSize}px;position:relative;image-rendering:auto">
    <div style="position:relative;color:#f8fafc">
      <div style="font-size:${title}px;font-weight:800;letter-spacing:-.02em;line-height:1">Inspectr</div>
      <div style="font-size:${line}px;color:#99f6e4;margin-top:${Math.round(line * 0.6)}px;font-weight:600;line-height:1.25">52 tools to inspect, measure and tweak any page</div>
      ${sub ? `<div style="font-size:${sub}px;color:#a3afc2;margin-top:${Math.round(sub * 0.8)}px;line-height:1.4">CSS inspector · colors · fonts · ruler · responsive preview · SEO · API tester · scraper</div>` : ""}
    </div></body></html>`;
  const tp = await ctx.newPage();
  await tp.setViewportSize({ width: 440, height: 280 });
  await tp.setContent(tile(440, 280, 104, 40, 17, 0));
  await tp.screenshot({ path: path.join(OUT, "promo-small-440x280.png") });
  console.log("wrote store/images/promo-small-440x280.png");
  await tp.setViewportSize({ width: 1400, height: 560 });
  await tp.setContent(tile(1400, 560, 220, 96, 38, 24));
  await tp.screenshot({ path: path.join(OUT, "promo-marquee-1400x560.png") });
  console.log("wrote store/images/promo-marquee-1400x560.png");

  await ctx.close();
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}

main().catch((e) => { console.error(e); process.exit(1); });
