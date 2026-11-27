// Shared drawer UI for the utility and productivity tools (QR Code, Encoder /
// Decoder, Regex Tester, Form Filler, UTM Builder, Todo Tasks, Sticky Notes,
// Tab Manager, Open Multiple URLs, Clear Browsing Data).
//
// UT_CSS is included at the top of each tool's drawer HTML. It lives in the
// HUD's shadow root, so nothing here touches the page. Text is at least 12px
// and colours keep WCAG AA contrast on the drawer's dark glass.
import { showToast } from "../../ui/toast.js";
import { copyText, escapeHTML } from "../../utils.js";

export const h = escapeHTML;

export const UT_CSS = `
  .ut { display: flex; flex-direction: column; gap: 12px; font-size: 12px; color: var(--text-primary); }
  .ut * { box-sizing: border-box; }
  .ut [hidden] { display: none !important; }
  .ut-card { background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .ut-card-title { font-size: 12px; font-weight: 700; letter-spacing: .02em; color: var(--text-primary); display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .ut-label { font-size: 12px; font-weight: 600; color: var(--text-secondary); display: flex; flex-direction: column; gap: 4px; }
  .ut-label.inline { flex-direction: row; align-items: center; gap: 6px; font-weight: 500; color: var(--text-primary); cursor: pointer; }
  .ut-input, .ut-select, .ut-textarea {
    width: 100%; min-width: 0; background: rgba(0,0,0,0.32); border: 1px solid rgba(255,255,255,0.14);
    border-radius: 8px; color: var(--text-primary); padding: 7px 9px; font-size: 12px; line-height: 1.4; font-family: inherit;
  }
  .ut-input:focus, .ut-select:focus, .ut-textarea:focus { border-color: var(--accent-purple); outline: none; box-shadow: 0 0 0 2px rgba(94,234,212,0.25); }
  .ut-input[aria-invalid="true"], .ut-textarea[aria-invalid="true"] { border-color: #f9a8d4; }
  .ut-input::placeholder, .ut-textarea::placeholder { color: #8f8f9a; }
  .ut-select option { background: #121b22; color: #f7f7fa; }
  .ut-textarea { resize: vertical; min-height: 64px; }
  .ut-mono, .ut-input.mono, .ut-textarea.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .ut-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .ut-row > .grow { flex: 1; min-width: 0; }
  .ut-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .ut-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 7px 11px; border-radius: 9px;
    border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.07); color: var(--text-primary);
    font-size: 12px; font-weight: 600; line-height: 1.2; font-family: inherit; cursor: pointer; white-space: nowrap; transition: background .15s;
  }
  .ut-btn:hover:not(:disabled) { background: rgba(255,255,255,0.14); }
  .ut-btn.primary { background: var(--accent-purple); color: #04201b; border-color: transparent; }
  .ut-btn.primary:hover:not(:disabled) { background: #99f6e4; }
  .ut-btn.danger { background: rgba(244,114,182,0.16); color: #fbcfe8; border-color: rgba(244,114,182,0.35); }
  .ut-btn.danger:hover:not(:disabled) { background: rgba(244,114,182,0.28); }
  .ut-btn.small { padding: 4px 8px; border-radius: 7px; }
  .ut-btn.icon { padding: 4px 7px; min-width: 26px; }
  .ut-btn:disabled { opacity: .45; cursor: not-allowed; }
  .ut-seg { display: flex; gap: 2px; padding: 3px; background: rgba(0,0,0,0.3); border-radius: 10px; flex-wrap: wrap; }
  .ut-seg button { flex: 1; background: none; border: 0; border-radius: 7px; padding: 6px 6px; color: var(--text-secondary); font-size: 12px; font-weight: 600; line-height: 1.2; font-family: inherit; cursor: pointer; white-space: nowrap; }
  .ut-seg button:hover { color: var(--text-primary); }
  .ut-seg button[aria-selected="true"], .ut-seg button[aria-pressed="true"] { background: rgba(94,234,212,0.2); color: #f7f7fa; box-shadow: inset 0 0 0 1px rgba(94,234,212,0.4); }
  .ut-muted { font-size: 12px; color: var(--text-secondary); line-height: 1.45; }
  .ut-empty { font-size: 12px; color: var(--text-secondary); text-align: center; padding: 14px 8px; border: 1px dashed rgba(255,255,255,0.14); border-radius: 10px; line-height: 1.5; }
  .ut-error { font-size: 12px; color: #fbcfe8; background: rgba(244,114,182,0.1); border: 1px solid rgba(244,114,182,0.3); border-radius: 8px; padding: 7px 9px; line-height: 1.45; }
  .ut-ok { font-size: 12px; color: #bbf7d0; background: rgba(110,231,168,0.1); border: 1px solid rgba(110,231,168,0.3); border-radius: 8px; padding: 7px 9px; line-height: 1.45; }
  .ut-warn { font-size: 12px; color: #fef08a; background: rgba(250,204,21,0.08); border: 1px solid rgba(250,204,21,0.3); border-radius: 8px; padding: 7px 9px; line-height: 1.45; }
  .ut-error:empty, .ut-ok:empty, .ut-warn:empty { display: none; }
  .ut-badge { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 8px; font-size: 12px; font-weight: 700; background: rgba(255,255,255,0.1); color: var(--text-primary); white-space: nowrap; }
  .ut-badge.teal { background: rgba(94,234,212,0.16); color: #99f6e4; }
  .ut-badge.rose { background: rgba(244,114,182,0.18); color: #fbcfe8; }
  .ut-badge.amber { background: rgba(250,204,21,0.16); color: #fde68a; }
  .ut-badge.blue { background: rgba(14,165,233,0.2); color: #bae6fd; }
  .ut-list { display: flex; flex-direction: column; gap: 4px; }
  .ut-item { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 9px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); min-width: 0; }
  .ut-item:hover, .ut-item:focus-within { background: rgba(255,255,255,0.06); }
  .ut-item .main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .ut-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ut-break { word-break: break-all; overflow-wrap: anywhere; }
  .ut-out { background: rgba(0,0,0,0.32); border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 8px 9px; font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: pre-wrap; word-break: break-all; max-height: 220px; overflow: auto; color: #e6fffa; }
  .ut-kbd { font: 600 12px ui-monospace, monospace; padding: 0 5px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.06); color: var(--text-primary); }
  .ut-table { width: 100%; border-collapse: collapse; font-size: 12px; }
  .ut-table th { text-align: left; color: var(--text-secondary); font-weight: 600; padding: 4px 6px; border-bottom: 1px solid rgba(255,255,255,0.1); }
  .ut-table td { padding: 5px 6px; border-bottom: 1px solid rgba(255,255,255,0.05); vertical-align: top; word-break: break-all; }
  .ut input[type="checkbox"], .ut input[type="radio"] { accent-color: #5eead4; width: 15px; height: 15px; margin: 0; flex-shrink: 0; }
  .ut-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .ut details.ut-card { display: block; }
  .ut details.ut-card > * + * { margin-top: 8px; }
  .ut details > summary { cursor: pointer; font-weight: 700; font-size: 12px; list-style: none; display: flex; align-items: center; gap: 6px; }
  .ut details > summary::-webkit-details-marker { display: none; }
  .ut details > summary::before { content: "▸"; color: var(--text-secondary); }
  .ut details[open] > summary::before { content: "▾"; }
`;

// Wraps tool markup with the shared stylesheet and container.
export function utShell(inner, extraCss = "") {
  return `<style>${UT_CSS}${extraCss}</style><div class="ut">${inner}</div>`;
}

export function copy(text, okMsg) {
  return copyText(String(text), showToast, okMsg);
}

// Saves a file through a temporary anchor (works for page-origin blob: URLs
// from the content script, without touching the page DOM for longer than the
// click).
export function downloadFile(data, filename, mime = "application/octet-stream") {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  (document.body || document.documentElement).appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function storageGet(key, fallback) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(key, (res) => {
        if (chrome.runtime.lastError || !res) { resolve(fallback); return; }
        resolve(res[key] === undefined ? fallback : res[key]);
      });
    } catch (e) {
      resolve(fallback);
    }
  });
}

export function storageSet(key, value) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set({ [key]: value }, () => { void chrome.runtime.lastError; resolve(); });
    } catch (e) {
      resolve();
    }
  });
}

// Segmented control keyboard support: Left/Right/Home/End move the selection.
export function segKeys(seg, onPick) {
  seg.addEventListener("keydown", (e) => {
    const btns = Array.from(seg.querySelectorAll("button"));
    const i = btns.indexOf(e.target);
    if (i < 0) return;
    let j = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % btns.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + btns.length) % btns.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = btns.length - 1;
    if (j < 0) return;
    e.preventDefault();
    btns[j].focus();
    onPick(btns[j]);
  });
}

// Marks one button of a segmented control as selected.
export function selectSeg(seg, btn, attr = "aria-selected") {
  seg.querySelectorAll("button").forEach((b) => {
    const on = b === btn;
    b.setAttribute(attr, on ? "true" : "false");
    if (attr === "aria-selected") b.tabIndex = on ? 0 : -1;
  });
}

export function debounce(fn, ms) {
  let t = null;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function relTime(ms) {
  const diff = ms - Date.now();
  const abs = Math.abs(diff);
  const units = [["year", 31536e6], ["month", 2592e6], ["day", 864e5], ["hour", 36e5], ["minute", 6e4], ["second", 1e3]];
  for (const [u, n] of units) {
    if (abs >= n || u === "second") {
      const v = Math.round(diff / n);
      try { return new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(v, u); } catch (e) { return `${v} ${u}s`; }
    }
  }
  return "";
}

export function uid() {
  try { return crypto.randomUUID(); } catch (e) { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; }
}
