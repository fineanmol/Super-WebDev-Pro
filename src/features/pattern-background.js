// Pattern Background: generate pure-CSS background patterns (gradients only,
// no images), preview them on the page body or a picked element, and copy
// the CSS. The preview stays off until the user picks a pattern (or switches
// it on), so opening the tool never repaints a light page dark by itself.
//
// The page is changed only through inline background-* properties on the
// target; their original values (and priorities) are restored when the
// preview is switched off, the target changes, or the tool is closed.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { parseAnyColor, formatElementSelector, copyText, uniqueSelector } from "../utils.js";
import { dzStyle, storageGet, storageSet, clamp, startElementPicker, rovingKeys } from "./design/common.js";

const ID = "pattern-background";
const STORE_KEY = "patternBackgroundPrefs";
const PROPS = ["background-color", "background-image", "background-size", "background-position", "background-repeat"];

const T = "transparent";
const px = (n) => `${Math.round(n * 100) / 100}px`;

// Each pattern: (f = foreground rgba, f2 = fainter foreground, s = size, t = line/dot size)
// -> { image, size, position }. Layers are comma-separated in image order.
export const PATTERNS = [
  { id: "dots", name: "Dots", t: 3, build: (f, f2, s, t) => ({ image: `radial-gradient(circle, ${f} ${px(t)}, ${T} ${px(t + 0.5)})`, size: `${px(s)} ${px(s)}`, position: "0 0" }) },
  { id: "polka", name: "Polka", t: 3, build: (f, f2, s, t) => ({ image: `radial-gradient(circle, ${f} ${px(t)}, ${T} ${px(t + 0.5)}), radial-gradient(circle, ${f} ${px(t)}, ${T} ${px(t + 0.5)})`, size: `${px(s)} ${px(s)}`, position: `0 0, ${px(s / 2)} ${px(s / 2)}` }) },
  { id: "grid", name: "Grid", t: 1, build: (f, f2, s, t) => ({ image: `linear-gradient(${f} ${px(t)}, ${T} ${px(t)}), linear-gradient(90deg, ${f} ${px(t)}, ${T} ${px(t)})`, size: `${px(s)} ${px(s)}`, position: "0 0" }) },
  { id: "graph", name: "Graph paper", t: 2, build: (f, f2, s, t) => ({ image: `linear-gradient(${f} ${px(t)}, ${T} ${px(t)}), linear-gradient(90deg, ${f} ${px(t)}, ${T} ${px(t)}), linear-gradient(${f2} 1px, ${T} 1px), linear-gradient(90deg, ${f2} 1px, ${T} 1px)`, size: `${px(s * 5)} ${px(s * 5)}, ${px(s * 5)} ${px(s * 5)}, ${px(s)} ${px(s)}, ${px(s)} ${px(s)}`, position: `${px(-t / 2)} ${px(-t / 2)}, ${px(-t / 2)} ${px(-t / 2)}, -0.5px -0.5px, -0.5px -0.5px` }) },
  { id: "diagonal", name: "Diagonal stripes", t: 6, build: (f, f2, s, t) => ({ image: `repeating-linear-gradient(45deg, ${f} 0 ${px(t)}, ${T} ${px(t)} ${px(s)})`, size: "auto", position: "0 0" }) },
  { id: "horizontal", name: "Horizontal lines", t: 2, build: (f, f2, s, t) => ({ image: `repeating-linear-gradient(0deg, ${f} 0 ${px(t)}, ${T} ${px(t)} ${px(s)})`, size: "auto", position: "0 0" }) },
  { id: "vertical", name: "Vertical lines", t: 2, build: (f, f2, s, t) => ({ image: `repeating-linear-gradient(90deg, ${f} 0 ${px(t)}, ${T} ${px(t)} ${px(s)})`, size: "auto", position: "0 0" }) },
  { id: "checker", name: "Checkerboard", t: 0, build: (f, f2, s) => ({ image: `repeating-conic-gradient(${f} 0 25%, ${T} 0 50%)`, size: `${px(s)} ${px(s)}`, position: "0 0" }) },
  { id: "zigzag", name: "Zigzag", t: 0, build: (f, f2, s) => ({ image: `linear-gradient(135deg, ${f} 25%, ${T} 25%), linear-gradient(225deg, ${f} 25%, ${T} 25%), linear-gradient(315deg, ${f} 25%, ${T} 25%), linear-gradient(45deg, ${f} 25%, ${T} 25%)`, size: `${px(s)} ${px(s)}`, position: `${px(-s / 2)} 0, ${px(-s / 2)} 0, 0 0, 0 0` }) },
  { id: "waves", name: "Waves", t: 0, build: (f, f2, s) => ({ image: `radial-gradient(circle at 100% 50%, ${T} 20%, ${f} 21%, ${f} 34%, ${T} 35%, ${T}), radial-gradient(circle at 0% 50%, ${T} 20%, ${f} 21%, ${f} 34%, ${T} 35%, ${T})`, size: `${px(s * 0.75)} ${px(s)}`, position: `0 0, 0 ${px(s / 2)}` }) },
  { id: "crosshatch", name: "Crosshatch", t: 1, build: (f, f2, s, t) => ({ image: `repeating-linear-gradient(45deg, ${f} 0 ${px(t)}, ${T} ${px(t)} ${px(s)}), repeating-linear-gradient(-45deg, ${f} 0 ${px(t)}, ${T} ${px(t)} ${px(s)})`, size: "auto", position: "0 0" }) },
  { id: "isometric", name: "Isometric", t: 0, build: (f, f2, s) => {
    const a = `${f} 12%, ${T} 12.5%, ${T} 87%, ${f} 87.5%, ${f}`;
    const b = `${f2} 25%, ${T} 25.5%, ${T} 75%, ${f2} 75%, ${f2}`;
    const h = s * 1.732;
    return {
      image: `linear-gradient(30deg, ${a}), linear-gradient(150deg, ${a}), linear-gradient(30deg, ${a}), linear-gradient(150deg, ${a}), linear-gradient(60deg, ${b}), linear-gradient(60deg, ${b})`,
      size: `${px(s)} ${px(h)}`,
      position: `0 0, 0 0, ${px(s / 2)} ${px(h / 2)}, ${px(s / 2)} ${px(h / 2)}, 0 0, ${px(s / 2)} ${px(h / 2)}`,
    };
  } },
  { id: "diamonds", name: "Diamonds", t: 0, build: (f, f2, s) => ({ image: `linear-gradient(45deg, ${f} 25%, ${T} 25%, ${T} 75%, ${f} 75%), linear-gradient(-45deg, ${f} 25%, ${T} 25%, ${T} 75%, ${f} 75%)`, size: `${px(s)} ${px(s)}`, position: "0 0" }) },
  { id: "triangles", name: "Triangles", t: 0, build: (f, f2, s) => ({ image: `linear-gradient(45deg, ${f} 50%, ${T} 50%)`, size: `${px(s)} ${px(s)}`, position: "0 0" }) },
  { id: "rings", name: "Rings", t: 3, build: (f, f2, s, t) => ({ image: `repeating-radial-gradient(circle, ${T} 0 ${px(Math.max(0, s - t))}, ${f} ${px(Math.max(0, s - t))} ${px(s)})`, size: "auto", position: "center" }) },
  { id: "blueprint", name: "Blueprint", t: 1, build: (f, f2, s, t) => ({ image: `linear-gradient(${f} ${px(t + 1)}, ${T} ${px(t + 1)}), linear-gradient(90deg, ${f} ${px(t + 1)}, ${T} ${px(t + 1)}), linear-gradient(${f2} ${px(t)}, ${T} ${px(t)}), linear-gradient(90deg, ${f2} ${px(t)}, ${T} ${px(t)})`, size: `${px(s * 4)} ${px(s * 4)}, ${px(s * 4)} ${px(s * 4)}, ${px(s)} ${px(s)}, ${px(s)} ${px(s)}`, position: "-1px -1px" }) },
];

export const PATTERN_DEFAULTS = Object.freeze({ pattern: "dots", fg: "#5eead4", bg: "#0b1115", size: 24, thickness: 3, opacity: 60, useBg: true });

const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

export function normalizePattern(raw) {
  const p = { ...PATTERN_DEFAULTS };
  if (!raw || typeof raw !== "object") return p;
  if (PATTERNS.some((x) => x.id === raw.pattern)) p.pattern = raw.pattern;
  if (isHex(raw.fg)) p.fg = raw.fg.toLowerCase();
  if (isHex(raw.bg)) p.bg = raw.bg.toLowerCase();
  const num = (k, lo, hi) => { const n = Number(raw[k]); if (Number.isFinite(n)) p[k] = Math.round(clamp(n, lo, hi)); };
  num("size", 6, 160); num("thickness", 1, 30); num("opacity", 5, 100);
  if (typeof raw.useBg === "boolean") p.useBg = raw.useBg;
  return p;
}

const rgba = (hex, a) => {
  const c = parseAnyColor(hex) || { r: 0, g: 0, b: 0 };
  return a >= 1 ? hex : `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.round(a * 100) / 100})`;
};

// { image, size, position, color } for prefs (pattern overridable for thumbnails).
export function buildPattern(prefs, patternId = prefs.pattern, sizeOverride = null) {
  const pat = PATTERNS.find((x) => x.id === patternId) || PATTERNS[0];
  const s = sizeOverride || prefs.size;
  const t = Math.min(prefs.thickness, Math.max(1, s / 2 - 1));
  const out = pat.build(rgba(prefs.fg, prefs.opacity / 100), rgba(prefs.fg, (prefs.opacity / 100) * 0.45), s, t);
  return { ...out, color: prefs.useBg ? prefs.bg : null };
}

export function patternCSS(prefs, selector = ".pattern") {
  const b = buildPattern(prefs);
  const pat = PATTERNS.find((x) => x.id === prefs.pattern);
  const lines = [`/* ${pat.name} pattern, made with Inspectr */`, `${selector} {`];
  if (b.color) lines.push(`  background-color: ${b.color};`);
  lines.push(`  background-image: ${b.image.replace(/\), (?=(repeating-)?(linear|radial|conic))/g, "),\n    ")};`);
  if (b.size !== "auto") lines.push(`  background-size: ${b.size};`);
  if (b.position !== "0 0") lines.push(`  background-position: ${b.position};`);
  lines.push("}");
  return lines.join("\n");
}

export async function setupPatternBackground() {
  let prefs = normalizePattern(await storageGet(STORE_KEY));
  if (state.activeTool !== ID) return;
  let target = document.body || document.documentElement;
  let live = false; // switched on by the first pattern choice or the toggle
  let saved = null; // { el, values: {prop: [value, priority]} }
  let stopPicker = null;

  const restore = () => {
    if (!saved) return;
    const { el, values, hadStyle } = saved;
    for (const p of PROPS) {
      const [v, pr] = values[p];
      if (v) el.style.setProperty(p, v, pr);
      else el.style.removeProperty(p);
    }
    if (!hadStyle && !el.getAttribute("style")) el.removeAttribute("style");
    saved = null;
  };

  const paint = () => {
    if (!live || !target || !target.isConnected) { restore(); return; }
    if (!saved || saved.el !== target) {
      restore();
      const hadStyle = target.hasAttribute("style");
      const values = {};
      for (const p of PROPS) values[p] = [target.style.getPropertyValue(p), target.style.getPropertyPriority(p)];
      saved = { el: target, values, hadStyle };
    }
    const b = buildPattern(prefs);
    if (b.color) target.style.setProperty("background-color", b.color, "important");
    else {
      const [v, pr] = saved.values["background-color"];
      if (v) target.style.setProperty("background-color", v, pr); else target.style.removeProperty("background-color");
    }
    target.style.setProperty("background-image", b.image, "important");
    target.style.setProperty("background-size", b.size, "important");
    target.style.setProperty("background-position", b.position, "important");
    target.style.setProperty("background-repeat", "repeat", "important");
  };

  registerCleanup(() => {
    if (stopPicker) stopPicker();
    restore();
  });

  let saveTimer = null;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => storageSet(STORE_KEY, prefs), 250); };
  registerCleanup(() => { if (saveTimer) { clearTimeout(saveTimer); storageSet(STORE_KEY, prefs); } });

  const tile = (p) => `
    <button type="button" class="pb-tile" data-pattern="${p.id}" role="radio" aria-checked="false" tabindex="-1" title="${p.name}">
      <span class="pb-swatch" aria-hidden="true"></span>
      <span class="pb-name">${p.name}</span>
    </button>`;

  const html = `${dzStyle()}
    <style>
      .pb-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
      .pb-tile { display: flex; flex-direction: column; gap: 4px; padding: 4px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.03); cursor: pointer; color: var(--text-primary); font-family: inherit; font-size: 12px; text-align: left; }
      .pb-tile:hover { background: rgba(255,255,255,0.08); }
      .pb-tile[aria-checked="true"] { border-color: var(--accent-purple); box-shadow: 0 0 0 1px var(--accent-purple); }
      .pb-swatch { display: block; height: 44px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.08); }
      .pb-name { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 2px; }
      .pb-colors { display: grid; grid-template-columns: auto 1fr auto auto 1fr; gap: 6px; align-items: center; }
    </style>
    <div class="dz" id="pb-root">
      <div class="dz-card">
        <button type="button" class="dz-switch" id="pb-live" role="switch" aria-checked="false">
          <span>Preview on <span id="pb-target" class="sdp-mono"></span></span>
          <span class="dz-track" aria-hidden="true"></span>
        </button>
        <div class="dz-row" style="margin-top:10px;">
          <button type="button" class="dz-btn small" id="pb-pick">Pick element…</button>
          <button type="button" class="dz-btn small" id="pb-body">Use page body</button>
        </div>
      </div>

      <div class="dz-card">
        <div class="dz-h">Pattern <button type="button" class="dz-btn small" id="pb-random" title="Random pattern and colours">Surprise me</button></div>
        <div class="pb-grid" role="radiogroup" aria-label="Pattern" id="pb-grid">${PATTERNS.map(tile).join("")}</div>
      </div>

      <div class="dz-card">
        <div class="dz-h">Colours <button type="button" class="dz-btn small" id="pb-swap">Swap</button></div>
        <div class="pb-colors">
          <input type="color" class="dz-color" id="pb-fg" aria-label="Pattern colour">
          <input type="text" class="dz-input mono" id="pb-fg-hex" aria-label="Pattern colour hex" maxlength="7" spellcheck="false">
          <span></span>
          <input type="color" class="dz-color" id="pb-bg" aria-label="Background colour">
          <input type="text" class="dz-input mono" id="pb-bg-hex" aria-label="Background colour hex" maxlength="7" spellcheck="false">
        </div>
        <label class="dz-check"><input type="checkbox" id="pb-usebg"> Set a background colour (off: keep the element's own)</label>
        <div class="dz-field"><label for="pb-size">Size</label><input type="range" class="dz-range" id="pb-size" data-key="size" min="6" max="160" step="1"><output class="dz-val" id="pb-size-val"></output></div>
        <div class="dz-field" id="pb-thick-row"><label for="pb-thickness">Line / dot</label><input type="range" class="dz-range" id="pb-thickness" data-key="thickness" min="1" max="30" step="1"><output class="dz-val" id="pb-thickness-val"></output></div>
        <div class="dz-field"><label for="pb-opacity">Opacity</label><input type="range" class="dz-range" id="pb-opacity" data-key="opacity" min="5" max="100" step="1"><output class="dz-val" id="pb-opacity-val"></output></div>
      </div>

      <div class="dz-card">
        <div class="dz-h">CSS
          <span class="dz-row tight">
            <button type="button" class="dz-btn small primary" id="pb-copy">Copy CSS</button>
            <button type="button" class="dz-btn small" id="pb-copy-sel" title="Copy with a selector for the previewed element">Copy for element</button>
          </span>
        </div>
        <pre class="dz-code" id="pb-code" tabindex="0" aria-label="Generated CSS"></pre>
      </div>
      <p class="dz-muted">Pure CSS gradients: no images, no requests. Arrow keys move through the patterns. Closing the tool puts the page back as it was.</p>
    </div>`;

  openDrawer(toolName(ID), "CSS background pattern generator", html, (slot) => {
    const $ = (sel) => slot.querySelector(sel);

    const renderTiles = () => {
      slot.querySelectorAll(".pb-tile").forEach((b) => {
        const t = buildPattern({ ...prefs, useBg: true }, b.dataset.pattern, Math.min(prefs.size, 22));
        const sw = b.querySelector(".pb-swatch");
        sw.style.backgroundColor = t.color;
        sw.style.backgroundImage = t.image;
        sw.style.backgroundSize = t.size;
        sw.style.backgroundPosition = t.position;
        const sel = b.dataset.pattern === prefs.pattern;
        b.setAttribute("aria-checked", sel ? "true" : "false");
        b.setAttribute("tabindex", sel ? "0" : "-1");
      });
    };

    const targetLabel = () => (target === document.body ? "page body" : formatElementSelector(target));

    const render = () => {
      $("#pb-live").setAttribute("aria-checked", live ? "true" : "false");
      $("#pb-target").textContent = targetLabel();
      $("#pb-fg").value = prefs.fg;
      $("#pb-bg").value = prefs.bg;
      if (state.shadowRoot.activeElement !== $("#pb-fg-hex")) $("#pb-fg-hex").value = prefs.fg;
      if (state.shadowRoot.activeElement !== $("#pb-bg-hex")) $("#pb-bg-hex").value = prefs.bg;
      $("#pb-bg").disabled = !prefs.useBg;
      $("#pb-bg-hex").disabled = !prefs.useBg;
      $("#pb-usebg").checked = prefs.useBg;
      for (const k of ["size", "thickness", "opacity"]) {
        $(`#pb-${k}`).value = String(prefs[k]);
        $(`#pb-${k}-val`).textContent = k === "opacity" ? `${prefs[k]}%` : `${prefs[k]}px`;
      }
      const pat = PATTERNS.find((x) => x.id === prefs.pattern);
      $("#pb-thick-row").style.display = pat.t ? "" : "none";
      $("#pb-code").textContent = patternCSS(prefs);
      renderTiles();
    };

    const update = (patch, { show = false } = {}) => {
      prefs = normalizePattern({ ...prefs, ...patch });
      if (show && !live) { live = true; showToast("Pattern preview on", "ok"); }
      paint();
      render();
      save();
    };

    $("#pb-grid").onclick = (e) => {
      const b = e.target.closest(".pb-tile");
      if (!b) return;
      const pat = PATTERNS.find((x) => x.id === b.dataset.pattern);
      update({ pattern: pat.id, thickness: pat.t || prefs.thickness }, { show: true });
      b.focus();
    };
    rovingKeys($("#pb-grid"), ".pb-tile", { cols: 3 });
    $("#pb-grid").addEventListener("focusin", (e) => {
      // Arrow-key focus moves the selection too, like a radio group.
      const b = e.target.closest(".pb-tile");
      if (b && b.dataset.pattern !== prefs.pattern && b.matches(":focus-visible")) {
        const pat = PATTERNS.find((x) => x.id === b.dataset.pattern);
        update({ pattern: pat.id, thickness: pat.t || prefs.thickness }, { show: true });
      }
    });
    slot.addEventListener("input", (e) => {
      const k = e.target.dataset && e.target.dataset.key;
      if (k) update({ [k]: Number(e.target.value) });
    });
    $("#pb-fg").oninput = (e) => update({ fg: e.target.value });
    $("#pb-bg").oninput = (e) => update({ bg: e.target.value });
    const hexInput = (key) => (e) => {
      const c = parseAnyColor(e.target.value.trim());
      if (!c) { e.target.setAttribute("aria-invalid", "true"); showToast("Enter a colour like #5eead4 or teal", "error"); return; }
      e.target.removeAttribute("aria-invalid");
      update({ [key]: `#${[c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, "0")).join("")}` });
      e.target.value = prefs[key];
    };
    $("#pb-fg-hex").onchange = hexInput("fg");
    $("#pb-bg-hex").onchange = hexInput("bg");
    $("#pb-usebg").onchange = (e) => update({ useBg: e.target.checked });
    $("#pb-swap").onclick = () => update({ fg: prefs.bg, bg: prefs.fg });
    $("#pb-random").onclick = () => {
      const pat = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
      const h = Math.floor(Math.random() * 360);
      const hsl = (l, sat) => {
        const c = parseAnyColor(`hsl(${h}, ${sat}%, ${l}%)`);
        return `#${[c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
      };
      const dark = Math.random() < 0.5;
      update({ pattern: pat.id, thickness: pat.t || prefs.thickness, fg: hsl(dark ? 70 : 45, 70), bg: hsl(dark ? 10 : 96, dark ? 30 : 40), size: 12 + Math.floor(Math.random() * 40) }, { show: true });
      showToast(`${pat.name} pattern`);
    };
    $("#pb-live").onclick = () => {
      live = !live;
      paint();
      render();
      showToast(live ? "Pattern preview on" : "Page restored", live ? "ok" : "off");
    };
    $("#pb-body").onclick = () => {
      restore();
      target = document.body || document.documentElement;
      paint();
      render();
    };
    $("#pb-pick").onclick = () => {
      if (stopPicker) stopPicker();
      $("#pb-pick").setAttribute("aria-pressed", "true");
      $("#pb-pick").textContent = "Click an element… (Esc cancels)";
      stopPicker = startElementPicker({
        label: "Pattern target",
        onPick: (el) => {
          stopPicker = null;
          restore();
          target = el;
          paint();
          if (!slot.isConnected) return;
          $("#pb-pick").setAttribute("aria-pressed", "false");
          $("#pb-pick").textContent = "Pick element…";
          render();
          showToast(`Pattern on ${formatElementSelector(el)}`);
        },
        onCancel: () => {
          stopPicker = null;
          if (!slot.isConnected) return;
          $("#pb-pick").setAttribute("aria-pressed", "false");
          $("#pb-pick").textContent = "Pick element…";
        },
      });
    };
    $("#pb-copy").onclick = () => copyText(patternCSS(prefs), showToast, "Pattern CSS copied");
    $("#pb-copy-sel").onclick = () => {
      const sel = target === document.body ? "body" : (uniqueSelector(target) || ".pattern");
      copyText(patternCSS(prefs, sel), showToast, `CSS for ${sel} copied`);
    };

    paint();
    render();
  });
}
