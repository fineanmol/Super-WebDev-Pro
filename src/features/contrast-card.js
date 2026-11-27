import { showToast } from '../ui/toast.js';
import { parseAnyColor, contrastRatio, blendOver, rgbToHsl, hslToRgb, toHex, escapeHTML } from '../utils.js';

// WCAG contrast checker card, shared by the Color Picker and Color Palette.
// Two slots (text and background). A slot is filled by typing, by the
// eyedropper, or by clicking any swatch while the slot is armed.

export const CONTRAST_LEVELS = [
  { id: "aa", label: "AA normal", min: 4.5 },
  { id: "aa-large", label: "AA large", min: 3 },
  { id: "aaa", label: "AAA normal", min: 7 },
  { id: "aaa-large", label: "AAA large", min: 4.5 },
  { id: "ui", label: "UI components", min: 3 },
];

// Ratio of fg over bg, compositing translucent colours first.
export function contrastOf(fgStr, bgStr) {
  const fg = parseAnyColor(fgStr), bg0 = parseAnyColor(bgStr);
  if (!fg || !bg0) return null;
  const bg = bg0.a < 1 ? blendOver(bg0, { r: 255, g: 255, b: 255, a: 1 }) : bg0;
  const f = fg.a < 1 ? blendOver(fg, bg) : fg;
  return { ratio: contrastRatio(f, bg), fg: f, bg };
}

// Nearest foreground (by HSL lightness) that reaches `target` against bg.
export function suggestForeground(fgStr, bgStr, target = 4.5) {
  const res = contrastOf(fgStr, bgStr);
  if (!res) return null;
  if (res.ratio >= target) return toHex(res.fg);
  const { h, s, l } = rgbToHsl(res.fg.r, res.fg.g, res.fg.b);
  for (let d = 1; d <= 100; d++) {
    for (const cand of [l - d, l + d]) {
      if (cand < 0 || cand > 100) continue;
      const rgb = hslToRgb(h, s, cand);
      if (contrastRatio(rgb, res.bg) >= target) return toHex({ ...rgb, a: 1 });
    }
  }
  return null;
}

export function contrastCardHTML(prefix, fg = "#111827", bg = "#FFFFFF") {
  const p = escapeHTML(prefix);
  return `
    <div class="audit-card" id="${p}-contrast-card">
      <div class="audit-card-title">🌓 Contrast checker (WCAG 2.1)</div>
      <div class="sdp-muted" style="margin-bottom:8px;">Click a slot, then a swatch or the eyedropper to fill it. You can also type any CSS colour.</div>
      <div class="sdp-row" style="flex-wrap:nowrap; align-items:stretch;">
        <div class="contrast-slot" data-slot="fg" tabindex="0" role="button" aria-label="Text colour slot">
          <span class="sdp-muted">Text</span>
          <div class="sdp-row" style="flex-wrap:nowrap;">
            <span class="sdp-mini-swatch" data-role="sw"></span>
            <input class="sdp-input" id="${p}-contrast-fg" value="${escapeHTML(fg)}" aria-label="Text colour" style="flex:1; width:100%;">
          </div>
        </div>
        <div class="contrast-slot" data-slot="bg" tabindex="0" role="button" aria-label="Background colour slot">
          <span class="sdp-muted">Background</span>
          <div class="sdp-row" style="flex-wrap:nowrap;">
            <span class="sdp-mini-swatch" data-role="sw"></span>
            <input class="sdp-input" id="${p}-contrast-bg" value="${escapeHTML(bg)}" aria-label="Background colour" style="flex:1; width:100%;">
          </div>
        </div>
      </div>
      <div class="sdp-row" style="margin-top:10px; flex-wrap:nowrap;">
        <div id="${p}-contrast-sample" style="flex-shrink:0; width:64px; height:48px; border-radius:8px; display:flex; align-items:center; justify-content:center; font:700 22px/1 system-ui, sans-serif; border:1px solid rgba(255,255,255,0.12);">Aa</div>
        <div style="flex:1; min-width:0;">
          <div id="${p}-contrast-ratio" class="sdp-mono" style="font-size:18px; font-weight:700;">–</div>
          <div id="${p}-contrast-badges" class="sdp-row" style="margin-top:4px; gap:4px;"></div>
        </div>
      </div>
      <div id="${p}-contrast-suggest" class="sdp-muted" style="margin-top:8px;"></div>
    </div>
  `;
}

// Wires the card; returns { fill(slot, color), armed() } so swatch clicks can
// feed it.
export function wireContrastCard(slotRoot, prefix, { onPickRequest } = {}) {
  const card = slotRoot.querySelector(`#${CSS.escape(prefix)}-contrast-card`);
  if (!card) return { fill() {}, armed: () => null, disarm() {} };
  const fgIn = card.querySelector(`#${CSS.escape(prefix)}-contrast-fg`);
  const bgIn = card.querySelector(`#${CSS.escape(prefix)}-contrast-bg`);
  const ratioEl = card.querySelector(`#${CSS.escape(prefix)}-contrast-ratio`);
  const badges = card.querySelector(`#${CSS.escape(prefix)}-contrast-badges`);
  const sample = card.querySelector(`#${CSS.escape(prefix)}-contrast-sample`);
  const suggest = card.querySelector(`#${CSS.escape(prefix)}-contrast-suggest`);
  let armedSlot = null;

  const update = () => {
    card.querySelectorAll(".contrast-slot").forEach((s) => {
      const input = s.dataset.slot === "fg" ? fgIn : bgIn;
      const c = parseAnyColor(input.value);
      s.querySelector("[data-role=sw]").style.background = c ? input.value : "transparent";
      input.setAttribute("aria-invalid", c ? "false" : "true");
      s.classList.toggle("armed", armedSlot === s.dataset.slot);
    });
    const res = contrastOf(fgIn.value, bgIn.value);
    badges.textContent = "";
    suggest.textContent = "";
    if (!res) {
      ratioEl.textContent = "Enter two valid colours";
      return;
    }
    sample.style.color = toHex(res.fg);
    sample.style.background = toHex(res.bg);
    const ratio = Math.floor(res.ratio * 100) / 100;
    ratioEl.textContent = `${ratio.toFixed(2)}:1`;
    for (const lvl of CONTRAST_LEVELS) {
      const ok = ratio >= lvl.min;
      const b = document.createElement("span");
      b.className = `sdp-badge ${ok ? "pass" : "fail"}`;
      b.dataset.level = lvl.id;
      b.textContent = `${ok ? "✓" : "✗"} ${lvl.label}`;
      b.title = `Needs ${lvl.min}:1`;
      badges.appendChild(b);
    }
    if (ratio < 4.5) {
      const hex = suggestForeground(fgIn.value, bgIn.value, 4.5);
      if (hex) {
        suggest.append("Nearest text colour that passes AA: ");
        const btn = document.createElement("button");
        btn.className = "hud-btn";
        btn.id = `${prefix}-contrast-apply`;
        btn.style.cssText = "display:inline-flex; padding:2px 8px; font-size:12px;";
        btn.textContent = hex;
        const sw = document.createElement("span");
        sw.className = "sdp-mini-swatch";
        sw.style.cssText = "width:12px; height:12px; border-radius:3px; cursor:inherit;";
        sw.style.background = hex;
        btn.prepend(sw);
        btn.onclick = () => { fgIn.value = hex; update(); };
        suggest.appendChild(btn);
      }
    }
  };

  const fill = (slot, color) => {
    const input = slot === "bg" ? bgIn : fgIn;
    input.value = color;
    armedSlot = null;
    update();
  };

  card.querySelectorAll(".contrast-slot").forEach((s) => {
    const arm = (e) => {
      if (e && e.target && e.target.tagName === "INPUT") { armedSlot = s.dataset.slot; update(); return; }
      armedSlot = armedSlot === s.dataset.slot ? null : s.dataset.slot;
      update();
      if (armedSlot && onPickRequest) onPickRequest(armedSlot);
      else if (armedSlot) showToast(`Click a swatch to set the ${armedSlot === "fg" ? "text" : "background"} colour`);
    };
    s.addEventListener("click", arm);
    s.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && e.target === s) { e.preventDefault(); arm(); }
    });
  });
  fgIn.addEventListener("input", update);
  bgIn.addEventListener("input", update);
  update();

  return {
    fill,
    armed: () => armedSlot,
    disarm: () => { armedSlot = null; update(); },
  };
}
