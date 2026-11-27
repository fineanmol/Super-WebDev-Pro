// Renders the Inspectr icon set (assets/icon16|48|128.png, assets/favicon.png)
// from one SVG. Run: node store/make-icons.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Graphite tile, teal magnifier ring with an inspection crosshair.
// `pad` is the transparent margin (the store asks for 16px on a 128px icon).
const svg = (size, pad, detail) => {
  const s = size - pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5eead4"/><stop offset="1" stop-color="#0ea5e9"/></linearGradient>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2731"/><stop offset="1" stop-color="#0b1115"/></linearGradient>
  </defs>
  <g transform="translate(${pad} ${pad}) scale(${s / 100})">
    <rect width="100" height="100" rx="22" fill="url(#g)"/>
    <rect x="1" y="1" width="98" height="98" rx="21" fill="none" stroke="#ffffff" stroke-opacity=".08" stroke-width="2"/>
    <circle cx="43" cy="43" r="22" fill="none" stroke="url(#t)" stroke-width="${detail ? 9 : 12}"/>
    <line x1="60" y1="60" x2="78" y2="78" stroke="url(#t)" stroke-width="${detail ? 12 : 15}" stroke-linecap="round"/>
    ${detail ? `<g stroke="#5eead4" stroke-width="4" stroke-linecap="round">
      <line x1="43" y1="31" x2="43" y2="37"/><line x1="43" y1="49" x2="43" y2="55"/>
      <line x1="31" y1="43" x2="37" y2="43"/><line x1="49" y1="43" x2="55" y2="43"/></g>
      <circle cx="43" cy="43" r="2.5" fill="#5eead4"/>` : ""}
  </g></svg>`;
};

const targets = [
  { file: "assets/icon128.png", size: 128, pad: 16, detail: true },
  { file: "assets/icon48.png", size: 48, pad: 2, detail: true },
  { file: "assets/icon16.png", size: 16, pad: 0, detail: false },
  { file: "assets/favicon.png", size: 32, pad: 0, detail: false },
];

const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage();
for (const t of targets) {
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(t.size, t.pad, t.detail)}</body></html>`);
  await page.locator("svg").screenshot({ path: path.join(REPO, t.file), omitBackground: true });
  console.log("wrote", t.file);
}
fs.writeFileSync(path.join(REPO, "store/icon.svg"), svg(128, 16, true));
await browser.close();
