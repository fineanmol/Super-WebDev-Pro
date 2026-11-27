// Shared UI pieces for the design-group tools (Dark Mode, Pattern Background,
// Design Prompt, Google Fonts, Grid Overlay, Vision Simulator).
//
// Everything here renders inside the HUD's shadow root, so the stylesheet
// below is scoped to the drawer and never leaks into the page.
import { state } from "../../state.js";
import { trackListener, markKeyHandled } from "../../core/tool-manager.js";
import { showHighlight, hideHighlight, isHUDElement } from "../../ui/highlight.js";
import { sendBg } from "../../core/bg.js";
import { formatElementSelector, eventOrigin } from "../../utils.js";

// Drawer styles for the design tools. Text is never below 12px and every
// foreground/background pair meets WCAG AA on the drawer glass (#121b22).
export const DZ_CSS = `
  .dz { font-size: 12px; color: var(--text-primary); line-height: 1.45; }
  .dz *, .dz *::before, .dz *::after { box-sizing: border-box; }
  .dz-card { background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
  .dz-h { font-size: 12px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text-secondary); margin: 0 0 8px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .dz-muted { font-size: 12px; color: var(--text-secondary); line-height: 1.45; margin: 0; }
  .dz-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .dz-row.tight { gap: 6px; }
  .dz-grow { flex: 1; min-width: 0; }
  .dz-field { display: grid; grid-template-columns: 96px 1fr 52px; align-items: center; gap: 8px; margin: 7px 0; }
  .dz-field > label, .dz-label { font-size: 12px; color: var(--text-secondary); }
  .dz-range { width: 100%; accent-color: var(--accent-purple); margin: 0; }
  .dz-val { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; text-align: right; color: var(--text-primary); }
  .dz-btn { font: 600 12px/1.2 inherit; font-family: inherit; padding: 7px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.06); color: var(--text-primary); cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
  .dz-btn:hover { background: rgba(255,255,255,0.12); }
  .dz-btn:disabled { opacity: 0.45; cursor: default; }
  .dz-btn.primary { background: var(--accent-purple); color: #04211c; border-color: transparent; }
  .dz-btn.primary:hover { background: #99f6e4; }
  .dz-btn.danger { color: #fbcfe8; border-color: rgba(244,114,182,0.4); background: rgba(244,114,182,0.12); }
  .dz-btn.small { padding: 5px 9px; border-radius: 8px; }
  .dz-btn[aria-pressed="true"] { background: rgba(94,234,212,0.2); border-color: rgba(94,234,212,0.55); }
  .dz-seg { display: flex; gap: 2px; padding: 3px; background: rgba(0,0,0,0.28); border-radius: 10px; margin-bottom: 10px; }
  .dz-seg button { flex: 1; background: none; border: 0; border-radius: 8px; padding: 6px 4px; color: var(--text-secondary); font-family: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
  .dz-seg button[aria-pressed="true"], .dz-seg button[aria-checked="true"] { background: rgba(94,234,212,0.22); color: var(--text-primary); }
  .dz-input, .dz-select { background: rgba(0,0,0,0.32); border: 1px solid rgba(255,255,255,0.14); border-radius: 8px; color: var(--text-primary); padding: 6px 8px; font-family: inherit; font-size: 12px; min-width: 0; }
  .dz-input.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .dz-num { width: 64px; }
  .dz-color { width: 30px; height: 28px; padding: 0; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; background: none; cursor: pointer; flex-shrink: 0; }
  .dz-check { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-primary); cursor: pointer; margin: 6px 0; }
  .dz-check input { accent-color: var(--accent-purple); width: 14px; height: 14px; margin: 0; }
  .dz-switch { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; background: none; border: 0; padding: 0; color: var(--text-primary); font-family: inherit; font-size: 13px; font-weight: 600; cursor: pointer; text-align: left; }
  .dz-switch .dz-track { width: 38px; height: 22px; border-radius: 11px; background: rgba(255,255,255,0.18); position: relative; flex-shrink: 0; transition: background .15s; }
  .dz-switch .dz-track::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #e5e7eb; transition: transform .15s; }
  .dz-switch[aria-checked="true"] .dz-track { background: var(--accent-purple); }
  .dz-switch[aria-checked="true"] .dz-track::after { transform: translateX(16px); background: #04211c; }
  .dz-code { font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; background: rgba(0,0,0,0.38); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 10px; margin: 0; color: #d8f7f1; white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow: auto; user-select: text; }
  .dz-kbd { font: 600 12px ui-monospace, SFMono-Regular, Menlo, monospace; padding: 1px 5px; border-radius: 5px; border: 1px solid rgba(255,255,255,0.22); background: rgba(255,255,255,0.06); color: var(--text-primary); }
  .dz-note { font-size: 12px; padding: 8px 10px; border-radius: 10px; background: rgba(250,204,21,0.1); border: 1px solid rgba(250,204,21,0.3); color: #fde68a; margin-bottom: 10px; }
  .dz-note.info { background: rgba(14,165,233,0.1); border-color: rgba(14,165,233,0.35); color: #bae6fd; }
  .dz-empty { text-align: center; padding: 18px 10px; color: var(--text-secondary); font-size: 12px; }
  .dz-tag { display: inline-block; font-size: 12px; padding: 1px 7px; border-radius: 8px; background: rgba(255,255,255,0.08); color: var(--text-secondary); }
  .dz-list { display: flex; flex-direction: column; gap: 4px; }
  .dz-sw { width: 18px; height: 18px; border-radius: 5px; border: 1px solid rgba(255,255,255,0.25); flex-shrink: 0; display: inline-block; vertical-align: middle; }
  .dz-sep { height: 1px; background: rgba(255,255,255,0.08); margin: 10px 0; border: 0; }
`;

export function dzStyle() {
  return `<style>${DZ_CSS}</style>`;
}

// chrome.storage.local wrappers that never throw (the extension context can be
// invalidated under a long-lived page).
export function storageGet(key) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(key, (res) => {
        if (chrome.runtime.lastError || !res) resolve(undefined);
        else resolve(res[key]);
      });
    } catch (e) {
      resolve(undefined);
    }
  });
}

export function storageSet(key, value) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set({ [key]: value }, () => resolve(!chrome.runtime.lastError));
    } catch (e) {
      resolve(false);
    }
  });
}

// Saves a text file through the service worker (design:downloadText).
export async function downloadText(text, filename, mime = "text/plain") {
  return sendBg("design:downloadText", { text, filename, mime });
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Lets the user pick a page element: hover highlights it, click picks it,
// Escape cancels. Returns a function that stops picking.
export function startElementPicker({ onPick, onCancel, label = "Click an element" } = {}) {
  let active = true;
  let hovered = null;
  const stop = () => {
    if (!active) return;
    active = false;
    hovered = null;
    hideHighlight();
    document.documentElement.style.removeProperty("cursor");
  };
  const isPickable = (el) => el && el.nodeType === 1 && !isHUDElement(el) && el !== document.documentElement;
  trackListener(document, "mouseover", (e) => {
    if (!active) return;
    const el = e.target;
    if (!isPickable(el)) { hideHighlight(); hovered = null; return; }
    hovered = el;
    showHighlight(el.getBoundingClientRect(), `${label}: ${formatElementSelector(el)}`);
  }, true);
  trackListener(document, "click", (e) => {
    if (!active) return;
    const el = e.target;
    if (!isPickable(el)) return;
    e.preventDefault();
    e.stopPropagation();
    stop();
    onPick && onPick(el);
  }, true);
  trackListener(document, "keydown", (e) => {
    if (!active || e.key !== "Escape") return;
    markKeyHandled(e);
    e.preventDefault();
    stop();
    onCancel && onCancel();
  }, true);
  return stop;
}

// True when the active tool is still `id` (async work must not touch a drawer
// that now belongs to another tool).
export function stillActive(id) {
  return state.activeTool === id;
}

// Roving keyboard focus for a list/grid of buttons: arrow keys move, Home/End
// jump. `cols` > 1 makes Up/Down move by a row.
export function rovingKeys(container, itemSelector, { cols = 1 } = {}) {
  container.addEventListener("keydown", (e) => {
    const items = Array.from(container.querySelectorAll(itemSelector));
    const i = items.indexOf(e.target.closest(itemSelector));
    if (i < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = i + 1;
    else if (e.key === "ArrowLeft") next = i - 1;
    else if (e.key === "ArrowDown") next = i + cols;
    else if (e.key === "ArrowUp") next = i - cols;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    else return;
    e.preventDefault();
    next = clamp(next, 0, items.length - 1);
    items.forEach((it, j) => it.setAttribute("tabindex", j === next ? "0" : "-1"));
    items[next].focus();
  });
}

// True when a key event is typing into a text field (page or HUD). Unlike
// isTypingTarget, checkboxes, radios, sliders and buttons do not count, so a
// tool shortcut still works while one of the panel's controls has focus.
const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "range", "button", "submit", "reset", "color", "file", "image"]);
export function isTextEntry(e) {
  const t = eventOrigin(e);
  if (!t || t.nodeType !== 1) return false;
  if (t.tagName === "TEXTAREA" || t.tagName === "SELECT") return true;
  if (t.tagName === "INPUT") return !NON_TEXT_INPUTS.has((t.type || "text").toLowerCase());
  return !!t.isContentEditable;
}
