import { state } from '../state.js';

// Draws outlines (optionally numbered badges) around several page elements at
// once, inside the HUD shadow root. Used by the palette (elements using a
// colour), the type scale (elements using a style) and the a11y audit.

const LAYER_ID = "sdp-multi-outline-layer";

function layer() {
  if (!state.shadowRoot) return null;
  let el = state.shadowRoot.getElementById(LAYER_ID);
  if (!el) {
    el = document.createElement("div");
    el.id = LAYER_ID;
    el.style.cssText = "position:fixed; inset:0; pointer-events:none; z-index:2147483640;";
    state.shadowRoot.appendChild(el);
  }
  return el;
}

// items: [{ el, label?, color? }]
export function showOutlines(items, { color = "#f472b6", numbered = false } = {}) {
  const root = layer();
  if (!root) return;
  root.textContent = "";
  const vw = window.innerWidth, vh = window.innerHeight;
  items.forEach((item, i) => {
    const el = item.el || item;
    if (!el || !el.isConnected || !el.getBoundingClientRect) return;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) return;
    const c = item.color || color;
    const box = document.createElement("div");
    box.className = "sdp-outline-box";
    box.style.cssText = "position:fixed; box-sizing:border-box; pointer-events:none; border:2px solid; border-radius:2px;";
    box.style.left = `${r.left}px`;
    box.style.top = `${r.top}px`;
    box.style.width = `${Math.max(r.width, 2)}px`;
    box.style.height = `${Math.max(r.height, 2)}px`;
    box.style.borderColor = c;
    if (numbered) {
      const badge = document.createElement("div");
      badge.className = "sdp-outline-badge";
      badge.textContent = item.label != null ? String(item.label) : String(i + 1);
      badge.style.cssText = "position:absolute; top:-10px; left:-10px; min-width:18px; height:18px; padding:0 4px; border-radius:9px; font:700 10px/18px system-ui, sans-serif; color:#fff; text-align:center; box-shadow:0 1px 4px rgba(0,0,0,0.4);";
      badge.style.backgroundColor = c;
      box.appendChild(badge);
    }
    root.appendChild(box);
  });
}

export function hideOutlines() {
  const el = state.shadowRoot && state.shadowRoot.getElementById(LAYER_ID);
  if (el) el.remove();
}
