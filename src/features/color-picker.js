import { state } from '../state.js';
import { openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { registerCleanup } from '../core/tool-manager.js';
import { hexToRgb, rgbToHsl, escapeHTML, formatColor, parseAnyColor, toHex, copyText } from '../utils.js';
import { getSetting } from '../settings-store.js';
import { contrastCardHTML, wireContrastCard } from './contrast-card.js';

// EyeDropper picker with a remembered history (last 24 colours, stored in
// chrome.storage.local under "colorHistory") and a WCAG contrast checker.

export const HISTORY_KEY = "colorHistory";
const HISTORY_MAX = 24;

function loadHistory() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(HISTORY_KEY, (res) => {
        const list = res && Array.isArray(res[HISTORY_KEY]) ? res[HISTORY_KEY] : [];
        resolve(list.filter((h) => typeof h === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)).slice(0, HISTORY_MAX));
      });
    } catch (e) {
      resolve([]);
    }
  });
}
function saveHistory(list) {
  try { chrome.storage.local.set({ [HISTORY_KEY]: list.slice(0, HISTORY_MAX) }); } catch (e) {}
}

export function setupColorPicker() {
  const supported = typeof window.EyeDropper === "function";
  let history = [];
  let picked = null;
  let contrast = null;
  let abort = null;

  registerCleanup(() => {
    if (abort) abort.abort();
    state.eyeDropperOpen = false;
  });

  const valueRow = (label, value) => `
    <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(0,0,0,0.25); padding:6px 10px; border-radius:6px; font-family:monospace; font-size:12px;">
      <span>${label}: <b style="color:var(--accent-emerald);">${escapeHTML(value)}</b></span>
      <button class="hud-btn cp-val-copy" data-val="${escapeHTML(value)}" style="padding:2px 6px; font-size:12px;">Copy</button>
    </div>`;

  const resultHTML = (hex) => {
    if (!hex) return "";
    const rgb = hexToRgb(hex);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    return `
      <div class="audit-card" style="display:flex; flex-direction:column; gap:10px; align-items:center;">
        <div id="cp-picked-swatch" style="width:60px; height:60px; border-radius:50%; border:2px solid rgba(255,255,255,0.15); box-shadow:0 4px 10px rgba(0,0,0,0.3);"></div>
        <div style="width:100%; display:flex; flex-direction:column; gap:6px;">
          ${valueRow("HEX", hex.toUpperCase())}
          ${valueRow("RGB", `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`)}
          ${valueRow("HSL", `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`)}
        </div>
      </div>`;
  };

  const historyHTML = () => `
    <div class="audit-card" id="cp-history-card">
      <div class="audit-card-title" style="justify-content:space-between;">
        <span>🕘 History (${history.length})</span>
        <button type="button" class="hud-btn" id="cp-history-clear" style="padding:2px 8px; font-size:12px;" ${history.length ? "" : "disabled"}>Clear</button>
      </div>
      <div class="sdp-row" id="cp-history-strip" style="gap:5px;">
        ${history.length
          ? history.map((h) => `<button type="button" class="sdp-mini-swatch cp-history-swatch" data-hex="${escapeHTML(h)}" title="Copy ${escapeHTML(h)}" aria-label="Copy ${escapeHTML(h)}"></button>`).join("")
          : `<span class="sdp-muted">Colours you pick appear here.</span>`}
      </div>
    </div>`;

  const render = () => {
    // Keep what the user typed into the contrast checker across re-renders.
    const prevFg = state.shadowRoot && state.shadowRoot.getElementById("cp-contrast-fg");
    const prevBg = state.shadowRoot && state.shadowRoot.getElementById("cp-contrast-bg");
    const fgVal = prevFg ? prevFg.value : (picked || "#111827");
    const bgVal = prevBg ? prevBg.value : "#FFFFFF";
    const contentHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
          <span>🎨</span> EyeDropper
        </div>
        <p class="sdp-muted" style="margin: 0 0 10px 0;">
          Pick any pixel on screen. The value is copied in your chosen format${getSetting("colorAutoCopy") ? "" : " when you click Copy"}.
        </p>
        <button id="cp-start-picker-btn" class="hud-btn primary" style="width:100%; justify-content:center;"
          ${supported ? "" : 'disabled title="The EyeDropper API is not available in this browser (Chrome/Edge 95+ only)"'}>🚀 Pick a colour</button>
        ${supported ? "" : '<div class="sdp-muted" style="margin-top:6px;">EyeDropper is not supported in this browser. You can still type colours into the contrast checker.</div>'}
      </div>
      <div id="cp-picked-results">${resultHTML(picked)}</div>
      ${historyHTML()}
      ${contrastCardHTML("cp", fgVal, bgVal)}
    `;

    openDrawer("Color Picker", "Pick, remember and check contrast", contentHTML, (slot) => {
      const sw = slot.querySelector("#cp-picked-swatch");
      if (sw && picked) sw.style.background = picked;
      contrast = wireContrastCard(slot, "cp");

      const btn = slot.querySelector("#cp-start-picker-btn");
      btn.onclick = () => {
        if (!supported) {
          showToast("EyeDropper not supported in this browser!");
          return;
        }
        const target = contrast.armed();
        const eyeDropper = new window.EyeDropper();
        abort = new AbortController();
        state.eyeDropperOpen = true;
        eyeDropper.open({ signal: abort.signal }).then((res) => {
          state.eyeDropperOpen = false;
          if (state.activeTool !== "color-picker") return;
          onPicked(res.sRGBHex, target);
        }).catch(() => {
          // Cancelled (Escape) or aborted when the tool closed.
          state.eyeDropperOpen = false;
        });
      };

      slot.querySelectorAll(".cp-val-copy").forEach((b) => {
        b.onclick = () => copyText(b.getAttribute("data-val"), showToast, "Copied value to clipboard!");
      });
      slot.querySelectorAll(".cp-history-swatch").forEach((b) => {
        const hex = b.getAttribute("data-hex");
        b.style.background = hex;
        b.onclick = () => {
          if (contrast.armed()) {
            contrast.fill(contrast.armed(), hex);
            return;
          }
          const value = formatColor(hex, getSetting("colorFormat"));
          copyText(value, showToast, `Copied ${value}`);
        };
      });
      const clear = slot.querySelector("#cp-history-clear");
      if (clear) clear.onclick = () => { history = []; saveHistory(history); render(); showToast("Colour history cleared"); };
    });
  };

  const onPicked = (rawHex, targetSlot) => {
    const c = parseAnyColor(rawHex);
    if (!c) return;
    const hex = toHex({ ...c, a: 1 });
    picked = hex;
    history = [hex, ...history.filter((h) => h.toUpperCase() !== hex)].slice(0, HISTORY_MAX);
    saveHistory(history);
    render();
    if (targetSlot && contrast) contrast.fill(targetSlot, hex);
    if (getSetting("colorAutoCopy")) {
      const value = formatColor(hex, getSetting("colorFormat"));
      copyText(value, showToast, `Copied picked color: ${value}`);
    } else {
      showToast(`Picked color: ${hex}`);
    }
  };

  render();
  loadHistory().then((list) => {
    if (state.activeTool !== "color-picker") return;
    history = list;
    render();
  });
}
