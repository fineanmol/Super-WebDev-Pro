// Shared helpers for the data/content/media tools (Table Capture, Web
// Scraper, Page to Markdown, Reader Mode, Save as PDF, Picture-in-Picture).
import { state } from "../../state.js";
import { showToast } from "../../ui/toast.js";
import { showHighlight, hideHighlight, isHUDElement } from "../../ui/highlight.js";
import { trackListener, markKeyHandled, registerCleanup } from "../../core/tool-manager.js";
import { isTypingTarget } from "../../utils.js";

// Styles for the drawer UIs of these tools. Injected as a <style> inside the
// drawer content (shadow root), so nothing leaks into the page.
export const DATA_CSS = `
  .dt { display:flex; flex-direction:column; gap:12px; font-size:12px; color:var(--text-primary); }
  .dt * { box-sizing:border-box; }
  .dt-section { background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:12px; display:flex; flex-direction:column; gap:10px; }
  .dt-h { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:12px; font-weight:700; letter-spacing:.02em; color:var(--text-primary); margin:0; }
  .dt-h .dt-count { font-weight:600; color:var(--accent-purple); }
  .dt-muted { font-size:12px; color:var(--text-secondary); line-height:1.45; margin:0; }
  .dt-row { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
  .dt-grow { flex:1; min-width:0; }
  .dt-btn { font:inherit; font-size:12px; font-weight:600; color:var(--text-primary); background:rgba(255,255,255,0.07); border:1px solid rgba(255,255,255,0.12); border-radius:10px; padding:7px 10px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:32px; transition:background .15s ease, border-color .15s ease; }
  .dt-btn:hover:not([disabled]) { background:rgba(255,255,255,0.13); }
  .dt-btn:focus-visible, .dt-input:focus-visible, .dt-select:focus-visible, .dt-item:focus-visible, .dt-seg button:focus-visible, .dt-check input:focus-visible { outline:2px solid var(--accent-purple); outline-offset:2px; }
  .dt-btn.primary { background:var(--accent-purple); color:#062925; border-color:transparent; }
  .dt-btn.primary:hover:not([disabled]) { background:#99f6e4; }
  .dt-btn.danger { color:#fda4af; border-color:rgba(244,114,182,0.35); }
  .dt-btn[disabled] { opacity:.45; cursor:not-allowed; }
  .dt-btn.on { border-color:var(--accent-purple); color:var(--accent-purple); background:rgba(94,234,212,0.12); }
  .dt-btns { display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; }
  .dt-btns.two { grid-template-columns:repeat(2, 1fr); }
  .dt-input, .dt-select, .dt-textarea { font:inherit; font-size:12px; color:var(--text-primary); background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.14); border-radius:8px; padding:6px 8px; min-height:30px; width:100%; }
  .dt-select { appearance:auto; }
  .dt-select option { background:#0b1115; color:#f7f7fa; }
  .dt-input.mono, .dt-textarea { font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .dt-input.bad { border-color:#fb7185; }
  .dt-textarea { min-height:220px; resize:vertical; line-height:1.5; white-space:pre-wrap; overflow-wrap:anywhere; }
  .dt-label { font-size:12px; color:var(--text-secondary); display:flex; flex-direction:column; gap:4px; }
  .dt-check { display:flex; align-items:flex-start; gap:8px; font-size:12px; color:var(--text-primary); cursor:pointer; line-height:1.35; }
  .dt-check input { margin:1px 0 0; accent-color:var(--accent-purple); width:14px; height:14px; flex-shrink:0; }
  .dt-seg { display:flex; background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1); border-radius:10px; padding:3px; gap:3px; }
  .dt-seg button { flex:1; font:inherit; font-size:12px; font-weight:600; color:var(--text-secondary); background:none; border:0; border-radius:7px; padding:6px 4px; cursor:pointer; }
  .dt-seg button[aria-pressed="true"] { background:rgba(94,234,212,0.16); color:var(--accent-purple); }
  .dt-list { display:flex; flex-direction:column; gap:6px; }
  .dt-item { text-align:left; width:100%; font:inherit; color:var(--text-primary); background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.09); border-radius:10px; padding:9px 10px; cursor:pointer; display:flex; flex-direction:column; gap:3px; }
  .dt-item:hover { background:rgba(255,255,255,0.08); }
  .dt-item[aria-selected="true"], .dt-item.sel { border-color:var(--accent-purple); background:rgba(94,234,212,0.1); }
  .dt-item-title { font-size:12px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .dt-item-meta { font-size:12px; color:var(--text-secondary); display:flex; gap:6px; flex-wrap:wrap; align-items:center; }
  .dt-badge { font-size:12px; font-weight:600; padding:1px 7px; border-radius:999px; background:rgba(14,165,233,0.18); color:#7dd3fc; }
  .dt-badge.warn { background:rgba(251,191,36,0.16); color:#fcd34d; }
  .dt-badge.ok { background:rgba(110,231,168,0.15); color:#86efac; }
  .dt-table-wrap { overflow:auto; max-height:260px; border:1px solid rgba(255,255,255,0.1); border-radius:8px; background:rgba(0,0,0,0.25); }
  .dt-table { border-collapse:collapse; font-size:12px; min-width:100%; }
  .dt-table th, .dt-table td { border-bottom:1px solid rgba(255,255,255,0.07); border-right:1px solid rgba(255,255,255,0.05); padding:5px 7px; text-align:left; vertical-align:top; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-primary); }
  .dt-table th { position:sticky; top:0; background:#15232b; color:var(--accent-purple); font-weight:700; }
  .dt-table td.num { text-align:right; font-variant-numeric:tabular-nums; }
  .dt-empty { text-align:center; padding:18px 12px; border:1px dashed rgba(255,255,255,0.16); border-radius:12px; display:flex; flex-direction:column; gap:6px; align-items:center; }
  .dt-empty-title { font-size:13px; font-weight:700; color:var(--text-primary); }
  .dt-error { font-size:12px; color:#fecdd3; background:rgba(244,63,94,0.12); border:1px solid rgba(244,63,94,0.3); border-radius:8px; padding:7px 9px; }
  .dt-kbd { font-family:ui-monospace, Menlo, Consolas, monospace; font-size:12px; padding:0 5px; border-radius:4px; border:1px solid rgba(255,255,255,0.2); background:rgba(255,255,255,0.06); color:var(--text-primary); }
  .dt-status { font-size:12px; color:var(--accent-purple); min-height:16px; }
  .dt-field { display:grid; grid-template-columns:1fr 1fr auto; gap:6px; align-items:center; padding:8px; border-radius:10px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); }
  .dt-field .dt-input, .dt-field .dt-select { min-height:28px; }
  .dt-field .full { grid-column:1 / -1; }
  .dt-x { font:inherit; font-size:14px; line-height:1; width:28px; height:28px; border-radius:8px; border:1px solid rgba(255,255,255,0.12); background:none; color:#fda4af; cursor:pointer; }
  .dt-x:focus-visible { outline:2px solid var(--accent-purple); outline-offset:2px; }
  .dt-thumb { width:72px; height:42px; border-radius:6px; background:#000 center/cover no-repeat; flex-shrink:0; display:flex; align-items:center; justify-content:center; color:var(--text-secondary); border:1px solid rgba(255,255,255,0.1); overflow:hidden; }
  .dt-thumb img { width:100%; height:100%; object-fit:cover; }
`;

export function styleTag() {
  return `<style>${DATA_CSS}</style>`;
}

// Saves text or bytes as a file through a detached <a download>: the click
// never reaches the page.
export function downloadBlob(data, filename, mime) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime || "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

// Copies plain text, and an HTML flavour too when given (spreadsheets paste
// that as real cells). Resolves true on success.
export async function copyRich(text, html) {
  try {
    if (html && window.ClipboardItem && navigator.clipboard.write) {
      await navigator.clipboard.write([new ClipboardItem({
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      })]);
      return true;
    }
  } catch (e) { /* fall back to plain text */ }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    return false;
  }
}

export async function copyWithToast(text, html, okMsg) {
  const ok = await copyRich(text, html);
  showToast(ok ? okMsg : "Clipboard access was blocked on this page", ok ? "ok" : "error");
  return ok;
}

// A filename-safe slug of a title.
export function slug(s, fallback = "page") {
  const out = String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return out || fallback;
}

export function plural(n, one, many) {
  return `${n.toLocaleString()} ${n === 1 ? one : (many || one + "s")}`;
}

// chrome.storage.local helpers that never throw (the extension can be
// reloaded under a page, invalidating the context).
export function storageGet(key, fallback) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(key, (res) => {
        if (chrome.runtime.lastError) return resolve(fallback);
        resolve(res && res[key] !== undefined ? res[key] : fallback);
      });
    } catch (e) {
      resolve(fallback);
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

// Short human label of an element: tag#id.class
export function describeEl(el) {
  if (!el || el.nodeType !== 1) return "";
  let s = el.localName;
  if (el.id) s += `#${el.id}`;
  const cls = Array.from(el.classList || []).filter((c) => !c.startsWith("super-webdev-")).slice(0, 2);
  if (cls.length) s += "." + cls.join(".");
  return s.length > 48 ? s.slice(0, 47) + "…" : s;
}

// The page element under an event, looking through open shadow roots but
// never into our own HUD.
function eventTarget(e) {
  const path = e.composedPath ? e.composedPath() : [];
  const t = path[0] || e.target;
  if (!t || t.nodeType !== 1) return null;
  if (isHUDElement(t) || (state.hostEl && path.includes(state.hostEl))) return null;
  return t;
}

// Element picker shared by several tools. Registers its listeners once (via
// trackListener, so they go away with the tool) and stays idle until
// start() is called.
//
//   const picker = createPicker();
//   picker.start({ label: (el) => "Pick", filter: (el) => el, onPick(el) {}, onCancel() {} });
//
// While picking: hover highlights, click picks, Arrow Up widens to the parent,
// Arrow Down narrows back, Enter picks the highlighted element, Escape cancels.
export function createPicker() {
  let opts = null;
  let current = null;
  const trail = [];

  const show = (el) => {
    current = el;
    if (!el) { hideHighlight(); return; }
    const label = opts.label ? opts.label(el) : describeEl(el);
    showHighlight(el.getBoundingClientRect(), label, opts.color || "#5eead4");
    if (opts.onHover) opts.onHover(el);
  };

  const resolve = (el) => {
    if (!el || el === document.documentElement || el === document.body) return null;
    return opts.filter ? opts.filter(el) : el;
  };

  trackListener(document, "mouseover", (e) => {
    if (!opts) return;
    const t = eventTarget(e);
    if (!t) return;
    trail.length = 0;
    show(resolve(t));
  }, true);

  for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup"]) {
    trackListener(document, type, (e) => {
      if (!opts || !e.isTrusted || !eventTarget(e)) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  }

  trackListener(document, "click", (e) => {
    if (!opts || !e.isTrusted) return;
    const t = eventTarget(e);
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    const el = current && (current === t || current.contains(t)) ? current : resolve(t);
    if (el) pick(el, e);
  }, true);

  trackListener(document, "keydown", (e) => {
    if (!opts) return;
    if (e.key === "Escape") {
      markKeyHandled(e);
      e.preventDefault();
      const cb = opts.onCancel;
      stop();
      if (cb) cb();
      return;
    }
    if (isTypingTarget(e) || !current) return;
    if (e.key === "ArrowUp") {
      const p = current.parentElement;
      if (p && p !== document.body && p !== document.documentElement) {
        e.preventDefault();
        trail.push(current);
        show(p);
      }
    } else if (e.key === "ArrowDown") {
      if (trail.length) { e.preventDefault(); show(trail.pop()); }
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(current, e);
    }
  }, true);

  function pick(el, e) {
    const cb = opts.onPick;
    const keep = opts.keepOpen;
    if (!keep) stop();
    cb(el, e);
  }

  function start(o) {
    opts = o;
    current = null;
    trail.length = 0;
  }

  function stop() {
    opts = null;
    current = null;
    hideHighlight();
  }

  registerCleanup(stop);
  return { start, stop, get active() { return !!opts; } };
}

// Visible on screen enough to matter for extraction.
export function isRendered(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
  return true;
}

// Collapses whitespace in text taken from the page.
export function cleanText(s) {
  return String(s == null ? "" : s).replace(/[\u00a0\t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
