import { state } from '../state.js';
import { openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { isHUDElement } from '../ui/highlight.js';
import { showOutlines, hideOutlines } from '../ui/multi-outline.js';
import { registerCleanup } from '../core/tool-manager.js';
import { escapeHTML, formatColor, parseColor, toHex, rgbToHsl, colorTokens, hasOwnText, runInIdleChunks, copyText } from '../utils.js';
import { getSetting } from '../settings-store.js';
import { contrastCardHTML, wireContrastCard } from './contrast-card.js';

// Colour palette from every source on the page: text, backgrounds (including
// gradient stops), borders, outlines, SVG fill/stroke, text decorations and
// box shadows. Colours are normalised to hex, near-duplicates are merged, and
// the scan runs in idle chunks so large pages stay responsive.

const GROUPS = [
  { id: "text", label: "Text" },
  { id: "background", label: "Background" },
  { id: "border", label: "Border" },
  { id: "other", label: "Other (outline, SVG, shadow, decoration)" },
];
const MAX_REFS = 20;

const near = (a, b) => Math.abs(a.r - b.r) < 3 && Math.abs(a.g - b.g) < 3 && Math.abs(a.b - b.b) < 3 && Math.abs((a.a ?? 1) - (b.a ?? 1)) < 0.02;

class ColorBucket {
  constructor() { this.byGroup = { text: [], background: [], border: [], other: [] }; }
  add(group, c, el) {
    if (!c || c.a === 0) return;
    const list = this.byGroup[group];
    let entry = list.find((e) => near(e.c, c));
    if (!entry) {
      entry = { c: { r: c.r, g: c.g, b: c.b, a: c.a ?? 1 }, count: 0, els: [] };
      list.push(entry);
    }
    entry.count++;
    if (el && entry.els.length < MAX_REFS && !entry.els.includes(el)) entry.els.push(el);
  }
}

function collectFrom(el, cs, bucket) {
  const isSvg = el instanceof SVGElement;
  if (hasOwnText(el) || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") {
    bucket.add("text", parseColor(cs.color), el);
  }
  bucket.add("background", parseColor(cs.backgroundColor), el);
  if (cs.backgroundImage && cs.backgroundImage !== "none" && /gradient/.test(cs.backgroundImage)) {
    for (const c of colorTokens(cs.backgroundImage)) bucket.add("background", c, el);
  }
  for (const side of ["Top", "Right", "Bottom", "Left"]) {
    if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== "none") {
      bucket.add("border", parseColor(cs[`border${side}Color`]), el);
    }
  }
  if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) bucket.add("other", parseColor(cs.outlineColor), el);
  if (isSvg) {
    if (cs.fill && cs.fill !== "none") bucket.add("other", parseColor(cs.fill), el);
    if (cs.stroke && cs.stroke !== "none") bucket.add("other", parseColor(cs.stroke), el);
  }
  if (cs.textDecorationLine && cs.textDecorationLine !== "none" && hasOwnText(el)) {
    bucket.add("other", parseColor(cs.textDecorationColor), el);
  }
  if (cs.boxShadow && cs.boxShadow !== "none") {
    for (const c of colorTokens(cs.boxShadow)) bucket.add("other", c, el);
  }
}

// Walks the document in idle slices. Resolves with the filled bucket.
export function scanPageColors(onProgress, signal) {
  const bucket = new ColorBucket();
  const root = document.body || document.documentElement;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (isHUDElement(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let visited = 0;
  // Include the root itself.
  let pending = [root];
  const hiddenRoots = new WeakSet();
  return runInIdleChunks((deadline) => {
    const t0 = performance.now();
    while (performance.now() - t0 < 12 || (deadline && deadline.didTimeout && performance.now() - t0 < 30)) {
      const el = pending.length ? pending.pop() : (walker.nextNode() ? walker.currentNode : null);
      if (!el) return true;
      visited++;
      const parent = el.parentElement;
      if (parent && hiddenRoots.has(parent)) { hiddenRoots.add(el); continue; }
      const cs = getComputedStyle(el);
      if (cs.display === "none") { hiddenRoots.add(el); continue; }
      if (cs.display !== "contents") {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
      }
      if (cs.visibility === "hidden") continue;
      collectFrom(el, cs, bucket);
    }
    if (onProgress) onProgress(visited);
    return false;
  }, { signal }).then(() => bucket);
}

export function setupColorPalette() {
  const abort = new AbortController();
  registerCleanup(() => { abort.abort(); hideOutlines(); });

  let groupByHue = false;
  let fmt = getSetting("colorFormat") || "rgb";
  let bucket = null;
  let contrast = null;

  const shell = `
    <div class="audit-card">
      <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px;">🎨 Page palette</div>
      <p class="sdp-muted" style="margin: 0 0 8px 0;">
        Every colour used on this page, merged and counted. Click a swatch to copy it; hover to outline where it is used.
      </p>
      <div class="sdp-row">
        <label class="sdp-muted" for="cpal-format">Format</label>
        <select id="cpal-format" class="sdp-select">
          <option value="hex">HEX</option><option value="rgb">RGB</option><option value="hsl">HSL</option>
        </select>
        <label class="sdp-muted" style="display:flex; align-items:center; gap:4px; cursor:pointer;">
          <input type="checkbox" id="cpal-hue"> Group by hue
        </label>
      </div>
      <div id="cpal-progress" class="sdp-muted" style="margin-top:6px;" aria-live="polite">Scanning page colours…</div>
    </div>
    <div id="cpal-groups"></div>
    <div class="audit-card" id="cpal-export-card">
      <div class="audit-card-title">Export</div>
      <div class="sdp-row">
        <button type="button" class="hud-btn" id="cpal-export-css">CSS variables</button>
        <button type="button" class="hud-btn" id="cpal-export-json">JSON</button>
        <button type="button" class="hud-btn" id="cpal-export-tw">Tailwind</button>
      </div>
    </div>
    ${contrastCardHTML("cpal")}
  `;

  const allEntries = () => {
    if (!bucket) return [];
    const merged = [];
    for (const g of GROUPS) {
      for (const e of bucket.byGroup[g.id]) {
        const m = merged.find((x) => near(x.c, e.c));
        if (m) m.count += e.count;
        else merged.push({ c: e.c, count: e.count });
      }
    }
    return merged.sort((a, b) => b.count - a.count);
  };

  const swatchHTML = (e, key) => {
    const rgb = formatColor(toHex(e.c), "rgb");
    const primary = formatColor(rgb, fmt);
    const secondary = formatColor(rgb, fmt === "hex" ? "rgb" : "hex");
    return `
      <div class="swatch-card" data-key="${escapeHTML(key)}" data-color="${escapeHTML(rgb)}" data-copy="${escapeHTML(primary)}" role="button" tabindex="0" title="Copy ${escapeHTML(primary)}">
        <div class="swatch-color"></div>
        <div class="swatch-text">${escapeHTML(primary)}</div>
        <div class="swatch-text" style="opacity:0.6;">${escapeHTML(secondary)}</div>
        <div style="font-size: 12px; color: var(--text-secondary);">${e.count} ${e.count === 1 ? "time" : "times"}</div>
      </div>`;
  };

  const entryIndex = new Map();
  const render = (slot) => {
    const host = slot.querySelector("#cpal-groups");
    if (!host || !bucket) return;
    entryIndex.clear();
    let html = "";
    if (groupByHue) {
      const list = allEntries().map((e) => ({ ...e, hsl: rgbToHsl(e.c.r, e.c.g, e.c.b) }));
      // Greys first, then by hue, then lightness.
      list.sort((a, b) => {
        const ga = a.hsl.s < 10 ? -1 : a.hsl.h, gb = b.hsl.s < 10 ? -1 : b.hsl.h;
        return ga - gb || a.hsl.l - b.hsl.l;
      });
      const els = new Map();
      for (const g of GROUPS) for (const e of bucket.byGroup[g.id]) {
        const k = toHex(e.c);
        els.set(k, (els.get(k) || []).concat(e.els).slice(0, MAX_REFS));
      }
      html = `<div style="margin-bottom:12px;"><span class="sdp-muted" style="display:block; margin-bottom:6px; font-weight:700; text-transform:uppercase;">All colours by hue (${list.length})</span>
        <div class="color-swatches-grid">${list.map((e, i) => { const key = `hue-${i}`; entryIndex.set(key, els.get(toHex(e.c)) || []); return swatchHTML(e, key); }).join("")}</div></div>`;
    } else {
      for (const g of GROUPS) {
        const list = bucket.byGroup[g.id].slice().sort((a, b) => b.count - a.count);
        html += `
          <div style="margin-bottom:12px;" data-group="${g.id}">
            <span style="font-size: 12px; text-transform: uppercase; color: var(--text-secondary); display: block; margin-bottom: 6px; font-weight: 700;">${escapeHTML(g.label)} colors (${list.length})</span>
            <div class="color-swatches-grid">
              ${list.length ? list.map((e, i) => { const key = `${g.id}-${i}`; entryIndex.set(key, e.els); return swatchHTML(e, key); }).join("") : `<div class="sdp-muted" style="padding:6px;">None found.</div>`}
            </div>
          </div>`;
      }
    }
    host.innerHTML = html;
    host.querySelectorAll(".swatch-card").forEach((swatch) => {
      swatch.querySelector(".swatch-color").style.backgroundColor = swatch.getAttribute("data-color");
      const copy = () => {
        const colorVal = swatch.getAttribute("data-copy");
        if (contrast && contrast.armed()) {
          contrast.fill(contrast.armed(), toHex(parseColor(swatch.getAttribute("data-color"))));
        }
        navigator.clipboard.writeText(colorVal).then(
          () => showToast(`Copied color: ${colorVal}`),
          () => showToast(`Clipboard blocked on this page: ${colorVal}`)
        );
      };
      swatch.onclick = copy;
      swatch.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); copy(); } };
      const show = () => showOutlines(entryIndex.get(swatch.dataset.key) || [], { color: "#f472b6" });
      swatch.onmouseenter = show;
      swatch.onfocus = show;
      swatch.onmouseleave = hideOutlines;
      swatch.onblur = hideOutlines;
    });
  };

  const exportList = () => allEntries().map((e) => toHex(e.c));

  openDrawer("Color Palette", "Every colour used on the page", shell, (slot) => {
    const sel = slot.querySelector("#cpal-format");
    sel.value = fmt;
    sel.onchange = () => {
      fmt = sel.value;
      try { chrome.storage.local.set({ colorFormat: fmt }); } catch (e) {}
      render(slot);
    };
    slot.querySelector("#cpal-hue").onchange = (e) => { groupByHue = e.target.checked; render(slot); };
    slot.querySelector("#cpal-export-css").onclick = () => {
      const css = `:root {\n${exportList().map((h, i) => `  --color-${i + 1}: ${h};`).join("\n")}\n}`;
      copyText(css, showToast, "Copied palette as CSS custom properties");
    };
    slot.querySelector("#cpal-export-json").onclick = () => {
      const out = {};
      for (const g of GROUPS) out[g.id] = (bucket ? bucket.byGroup[g.id] : []).slice().sort((a, b) => b.count - a.count).map((e) => ({ hex: toHex(e.c), count: e.count }));
      copyText(JSON.stringify(out, null, 2), showToast, "Copied palette as JSON");
    };
    slot.querySelector("#cpal-export-tw").onclick = () => {
      const lines = exportList().map((h, i) => `      'brand-${i + 1}': '${h}',`);
      const tw = `// tailwind.config.js\nmodule.exports = {\n  theme: {\n    extend: {\n      colors: {\n${lines.join("\n")}\n      },\n    },\n  },\n};`;
      copyText(tw, showToast, "Copied palette as a Tailwind colors object");
    };
    contrast = wireContrastCard(slot, "cpal");

    const progress = slot.querySelector("#cpal-progress");
    scanPageColors((n) => { if (progress.isConnected) progress.textContent = `Scanning page colours… ${n} elements`; }, abort.signal).then((b) => {
      if (abort.signal.aborted || state.activeTool !== "color-palette") return;
      bucket = b;
      const total = allEntries().length;
      progress.textContent = `${total} unique colours found.`;
      render(slot);
    });
  });
}
