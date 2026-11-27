import { state } from '../state.js';
import { openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { isHUDElement } from '../ui/highlight.js';
import { showOutlines, hideOutlines } from '../ui/multi-outline.js';
import { trackListener, registerCleanup } from '../core/tool-manager.js';
import { escapeHTML, parseColor, toHex, hasOwnText, fmtPx, copyText, formatElementSelector } from '../utils.js';

// Typography inspector: which families are used and which one actually
// renders (and where it comes from), the page's type scale, and a
// WhatFont-style hover identifier.

const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "math", "emoji", "fangsong", "-apple-system", "blinkmacsystemfont"]);
const ICON_FONT_RE = /awesome|material\s*(icons|symbols)|icomoon|glyphicons|ionicons|bootstrap-icons|dashicons|feather|remixicon|tabler-icons|boxicons|lineicons|fontello|\bicons?\b/i;
const PUA_RE = /[\uE000-\uF8FF]/;

function splitFamilies(stack) {
  return String(stack || "").split(",").map((f) => f.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean);
}

// Canvas text metrics tell whether a locally installed family exists: an
// unavailable family renders with the fallback, so its width matches the
// generic baseline for every probe.
function makeSystemChecker() {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const sample = "mmmmmmmmmmlli1WQ@#&gGy";
  const bases = ["monospace", "serif", "sans-serif"];
  const baseWidth = {};
  if (ctx) {
    for (const b of bases) {
      ctx.font = `72px ${b}`;
      baseWidth[b] = ctx.measureText(sample).width;
    }
  }
  const cache = new Map();
  return (family) => {
    const key = family.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    let ok = false;
    if (ctx) {
      const quoted = `"${family.replace(/["\\]/g, "")}"`;
      for (const b of bases) {
        ctx.font = `72px ${quoted}, ${b}`;
        if (ctx.measureText(sample).width !== baseWidth[b]) { ok = true; break; }
      }
    }
    cache.set(key, ok);
    return ok;
  };
}

// FontFace objects the page declared, by lower-case family.
function fontFaceIndex() {
  const map = new Map();
  try {
    for (const f of document.fonts) {
      const fam = f.family.replace(/^['"]|['"]$/g, "").toLowerCase();
      if (!map.has(fam)) map.set(fam, []);
      map.get(fam).push(f);
    }
  } catch (e) {}
  return map;
}

function googleFontsHrefs() {
  return Array.from(document.querySelectorAll("link[href*='fonts.googleapis.com']")).map((l) => {
    try { return decodeURIComponent(l.href).replace(/\+/g, " ").toLowerCase(); } catch (e) { return l.href.toLowerCase(); }
  });
}

// Works out the family that actually renders for a stack, and its source.
function makeResolver() {
  const faces = fontFaceIndex();
  const gHrefs = googleFontsHrefs();
  const isSystem = makeSystemChecker();
  const cache = new Map();
  return (stack, weight = "400") => {
    const key = `${stack}|${weight}`;
    if (cache.has(key)) return cache.get(key);
    const families = splitFamilies(stack);
    let out = null;
    for (const fam of families) {
      const lower = fam.toLowerCase();
      if (GENERIC_FAMILIES.has(lower)) {
        out = { family: fam, source: "generic", label: "Generic family (browser default)" };
        break;
      }
      const ff = faces.get(lower);
      if (ff && ff.length) {
        const loaded = ff.some((f) => f.status === "loaded");
        let checked = false;
        try { checked = document.fonts.check(`${weight} 16px "${fam.replace(/"/g, "")}"`); } catch (e) {}
        if (loaded && checked) {
          const google = gHrefs.some((h) => h.includes(`family=${lower}`));
          out = { family: fam, source: google ? "google" : "webfont", label: google ? "Google Fonts" : "Self-hosted @font-face" };
          break;
        }
        continue;
      }
      if (isSystem(fam)) {
        out = { family: fam, source: "system", label: "Installed system font" };
        break;
      }
    }
    if (!out) out = { family: "browser default", source: "fallback", label: "Browser default fallback" };
    out.declared = families[0] || "";
    out.isFallback = out.family.toLowerCase() !== out.declared.toLowerCase();
    cache.set(key, out);
    return out;
  };
}

function isIconFont(stack, el) {
  const first = splitFamilies(stack)[0] || "";
  if (ICON_FONT_RE.test(first)) return true;
  const txt = el.textContent || "";
  return txt.length < 6 && PUA_RE.test(txt);
}

// Elements with their own visible text.
function collectTextElements(limit = 20000) {
  const out = [];
  const root = document.body || document.documentElement;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => {
      if (isHUDElement(n)) return NodeFilter.FILTER_REJECT;
      const t = n.tagName;
      if (t === "SCRIPT" || t === "STYLE" || t === "NOSCRIPT" || t === "TEMPLATE") return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const consider = (el) => {
    if (!hasOwnText(el)) return;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    out.push({ el, cs });
  };
  consider(root);
  while (walker.nextNode() && out.length < limit) consider(walker.currentNode);
  return out;
}

function fontShorthand(cs) {
  const style = cs.fontStyle !== "normal" ? `${cs.fontStyle} ` : "";
  return `font: ${style}${cs.fontWeight} ${cs.fontSize}/${cs.lineHeight} ${cs.fontFamily};`;
}

export function setupListFonts() {
  const resolve = makeResolver();
  const textEls = collectTextElements();
  const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

  // --- overview data: one card per declared stack
  const stacks = new Map();
  const icons = new Map();
  for (const { el, cs } of textEls) {
    const stack = cs.fontFamily || "";
    const target = isIconFont(stack, el) ? icons : stacks;
    let s = target.get(stack);
    if (!s) { s = { stack, count: 0, weights: new Set(), styles: new Set(), els: [] }; target.set(stack, s); }
    s.count++;
    s.weights.add(cs.fontWeight);
    s.styles.add(cs.fontStyle);
    if (s.els.length < 20) s.els.push(el);
  }
  const fontList = Array.from(stacks.values()).map((s) => ({ ...s, info: resolve(s.stack, Array.from(s.weights)[0] || "400") }))
    .sort((a, b) => b.count - a.count);
  const iconList = Array.from(icons.values()).sort((a, b) => b.count - a.count);

  // --- type scale
  const scaleMap = new Map();
  for (const { el, cs } of textEls) {
    if (isIconFont(cs.fontFamily, el)) continue;
    const fam = resolve(cs.fontFamily, cs.fontWeight).family;
    const key = `${cs.fontSize}|${cs.lineHeight}|${cs.fontWeight}|${fam}`;
    let s = scaleMap.get(key);
    if (!s) { s = { size: parseFloat(cs.fontSize) || 0, lineHeight: cs.lineHeight, weight: cs.fontWeight, family: fam, stack: cs.fontFamily, count: 0, els: [] }; scaleMap.set(key, s); }
    s.count++;
    if (s.els.length < 20) s.els.push(el);
  }
  const scale = Array.from(scaleMap.values()).sort((a, b) => b.size - a.size || b.count - a.count);

  let tab = "overview";
  let pinned = null;
  let tip = null;

  const sourceBadge = (info) => {
    const cls = info.source === "fallback" ? "fail" : info.source === "generic" ? "warn" : "pass";
    return `<span class="sdp-badge ${cls}">${escapeHTML(info.label)}</span>`;
  };

  const overviewHTML = () => `
    <div class="fonts-grid" style="grid-template-columns:minmax(0, 1fr);">
      ${fontList.map((f, i) => `
        <div class="font-card" data-idx="${i}" style="cursor:default;">
          <div class="font-card-name">${escapeHTML(f.info.declared)}</div>
          <div class="font-card-preview" style="white-space:normal;">Used on ${f.count} element(s) · weights ${escapeHTML(Array.from(f.weights).sort().join(", "))}${f.styles.has("italic") ? " · italic" : ""}</div>
          <div class="font-card-preview" style="white-space:normal; margin:4px 0;">${f.info.isFallback
            ? `Not available, actually rendered with fallback: <b>${escapeHTML(f.info.family)}</b> `
            : `Rendered as declared · `}${sourceBadge(f.info)}</div>
          <div class="font-sample" style="font-size:16px; line-height:1.3; color:var(--text-primary); margin:6px 0;">The quick brown fox jumps over 0123456789</div>
          <div class="font-card-preview sdp-mono" style="opacity:0.55; font-size:12px;" title="${escapeHTML(f.stack)}">${escapeHTML(f.stack.length > 70 ? f.stack.slice(0, 70) + "…" : f.stack)}</div>
        </div>`).join("") || '<div class="sdp-muted" style="text-align:center; padding:20px;">No fonts detected.</div>'}
    </div>
    ${iconList.length ? `
      <div class="audit-card" style="margin-top:12px;">
        <div class="audit-card-title">Icon fonts (${iconList.length})</div>
        ${iconList.map((f) => `<div class="sdp-muted">${escapeHTML(splitFamilies(f.stack)[0] || f.stack)} · ${f.count} element(s)</div>`).join("")}
      </div>` : ""}
  `;

  const scaleHTML = () => `
    <div class="sdp-muted" style="margin-bottom:8px;">${scale.length} text styles, largest first. Root font size ${fmtPx(rootSize)}px. Click a row to outline where it is used.</div>
    <div id="lf-scale-list">
      ${scale.map((s, i) => `
        <div class="sdp-list-row lf-scale-row" data-idx="${i}" tabindex="0" role="button" style="flex-direction:column; align-items:stretch; border-bottom:1px solid rgba(255,255,255,0.05);">
          <div class="lf-scale-sample" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--text-primary);">Aa Quick brown fox</div>
          <div class="sdp-row sdp-mono" style="font-size:12px; color:var(--text-secondary); justify-content:space-between;">
            <span>${fmtPx(s.size)}px · ${+(s.size / rootSize).toFixed(3)}rem · ${escapeHTML(s.weight)} · lh ${escapeHTML(s.lineHeight)}</span>
            <span>${escapeHTML(s.family)} · ×${s.count}</span>
          </div>
        </div>`).join("") || '<div class="sdp-muted">No text found.</div>'}
    </div>`;

  const pinnedHTML = () => {
    if (!pinned) return '<div class="sdp-muted">Hover text on the page to identify its font. Click to pin the details here.</div>';
    const d = pinned;
    return `
      <div class="audit-card" id="lf-pinned">
        <div class="audit-card-title">${escapeHTML(d.selector)}</div>
        <div class="font-sample" style="font-size:20px; margin-bottom:8px;">Aa Quick brown fox</div>
        <div class="sdp-mono" style="font-size:12px; line-height:1.7;">
          <div>family: <b>${escapeHTML(d.info.family)}</b> ${sourceBadge(d.info)}</div>
          <div>declared: ${escapeHTML(d.stack)}</div>
          <div>size: ${escapeHTML(d.size)} · weight: ${escapeHTML(d.weight)} · style: ${escapeHTML(d.style)}</div>
          <div>line-height: ${escapeHTML(d.lineHeight)} · letter-spacing: ${escapeHTML(d.letterSpacing)}</div>
          <div class="sdp-row">color: <span class="sdp-mini-swatch" id="lf-pinned-swatch" style="width:12px; height:12px; cursor:default;"></span> ${escapeHTML(d.hex)}</div>
        </div>
        <button type="button" class="hud-btn primary" id="lf-copy-css" style="margin-top:8px;">Copy CSS</button>
      </div>`;
  };

  const shell = () => `
    <div class="sdp-seg" role="tablist" aria-label="Typography views">
      <button type="button" role="tab" id="lf-tab-overview" data-tab="overview" aria-selected="${tab === "overview"}">Fonts</button>
      <button type="button" role="tab" id="lf-tab-scale" data-tab="scale" aria-selected="${tab === "scale"}">Type scale</button>
      <button type="button" role="tab" id="lf-tab-identify" data-tab="identify" aria-selected="${tab === "identify"}">Identify</button>
    </div>
    <div id="lf-panel" role="tabpanel">${tab === "overview" ? overviewHTML() : tab === "scale" ? scaleHTML() : pinnedHTML()}</div>
  `;

  const ensureTip = () => {
    if (tip && tip.isConnected) return tip;
    tip = document.createElement("div");
    tip.id = "lf-identify-tip";
    tip.setAttribute("role", "tooltip");
    tip.style.cssText = "position:fixed; z-index:2147483645; pointer-events:none; display:none; max-width:260px; padding:8px 10px; border-radius:8px; background:rgba(18,18,24,0.96); color:#f7f7fa; font:12px/1.5 ui-monospace, Menlo, monospace; box-shadow:0 8px 24px rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.12);";
    state.shadowRoot.appendChild(tip);
    return tip;
  };
  const hideTip = () => { if (tip) tip.style.display = "none"; };

  const describe = (el) => {
    const cs = getComputedStyle(el);
    const c = parseColor(cs.color);
    return {
      el,
      selector: formatElementSelector(el),
      stack: cs.fontFamily,
      info: resolve(cs.fontFamily, cs.fontWeight),
      size: cs.fontSize, weight: cs.fontWeight, style: cs.fontStyle,
      lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing,
      hex: c ? toHex(c) : cs.color,
      css: `${fontShorthand(cs)}\nletter-spacing: ${cs.letterSpacing};\ncolor: ${c ? toHex(c) : cs.color};`,
    };
  };

  const render = () => {
    openDrawer("List Fonts", "Typography inspector", shell(), (slot) => {
      slot.querySelectorAll(".sdp-seg button").forEach((b) => {
        b.onclick = () => { tab = b.dataset.tab; hideOutlines(); hideTip(); render(); };
      });
      slot.querySelectorAll(".font-card[data-idx]").forEach((card) => {
        const f = fontList[parseInt(card.getAttribute("data-idx"), 10)];
        if (!f) return;
        card.querySelector(".font-card-name").style.fontFamily = f.stack;
        card.querySelector(".font-sample").style.fontFamily = f.stack;
        card.onmouseenter = () => showOutlines(f.els, { color: "#5eead4" });
        card.onmouseleave = hideOutlines;
      });
      slot.querySelectorAll(".lf-scale-row").forEach((row) => {
        const s = scale[parseInt(row.dataset.idx, 10)];
        const sample = row.querySelector(".lf-scale-sample");
        sample.style.fontFamily = s.stack;
        sample.style.fontWeight = s.weight;
        sample.style.fontSize = `${Math.min(s.size, 40)}px`;
        sample.style.lineHeight = "1.25";
        const go = () => {
          const first = s.els.find((e) => e.isConnected);
          if (!first) return;
          first.scrollIntoView({ block: "center", behavior: "instant" });
          requestAnimationFrame(() => showOutlines(s.els, { color: "#5eead4", numbered: true }));
        };
        row.onclick = go;
        row.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
      });
      if (pinned) {
        const sw = slot.querySelector("#lf-pinned-swatch");
        if (sw) sw.style.background = pinned.hex;
        const sample = slot.querySelector("#lf-pinned .font-sample");
        if (sample) { sample.style.fontFamily = pinned.stack; sample.style.fontWeight = pinned.weight; sample.style.fontStyle = pinned.style; }
        const copy = slot.querySelector("#lf-copy-css");
        if (copy) copy.onclick = () => copyText(pinned.css, showToast, "Copied font CSS");
      }
    });
  };

  // Identify: hover tooltip + click to pin (only while that tab is open).
  trackListener(document, "mousemove", (e) => {
    if (tab !== "identify" || state.activeTool !== "list-fonts") return;
    const el = e.target;
    if (!el || el.nodeType !== 1 || isHUDElement(el) || !(el.textContent || "").trim()) { hideTip(); return; }
    const d = describe(el);
    const t = ensureTip();
    t.textContent = "";
    const line = (txt, bold) => { const div = document.createElement("div"); div.textContent = txt; if (bold) div.style.fontWeight = "700"; t.appendChild(div); };
    line(d.info.family + (d.info.isFallback ? ` (fallback for ${d.info.declared})` : ""), true);
    line(`${d.size} · ${d.weight}${d.style !== "normal" ? " " + d.style : ""} · lh ${d.lineHeight}`);
    line(`letter-spacing ${d.letterSpacing}`);
    const colorRow = document.createElement("div");
    colorRow.style.cssText = "display:flex; align-items:center; gap:6px;";
    const sw = document.createElement("span");
    sw.style.cssText = "width:10px; height:10px; border-radius:2px; border:1px solid rgba(255,255,255,0.3); display:inline-block;";
    sw.style.background = d.hex;
    colorRow.append(sw, document.createTextNode(d.hex));
    t.appendChild(colorRow);
    t.style.display = "block";
    const w = t.offsetWidth || 220, h = t.offsetHeight || 80;
    let x = e.clientX + 14, y = e.clientY + 14;
    if (x + w > window.innerWidth) x = e.clientX - w - 14;
    if (y + h > window.innerHeight) y = e.clientY - h - 14;
    t.style.left = `${Math.max(4, x)}px`;
    t.style.top = `${Math.max(4, y)}px`;
  }, true);

  trackListener(document, "click", (e) => {
    if (tab !== "identify" || isHUDElement(e.target) || e.target.nodeType !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    pinned = describe(e.target);
    render();
    showToast(`Pinned font details for ${pinned.selector}`);
  }, true);

  registerCleanup(() => {
    hideOutlines();
    if (tip) tip.remove();
    tip = null;
  });

  render();
}
