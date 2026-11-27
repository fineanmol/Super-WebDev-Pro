// Shared UI pieces for the SEO / performance tools (Social Preview, Broken
// Link Checker, Redirect Path, Page Speed, Email Finder). Everything renders
// inside the HUD's shadow root, so these styles never touch the page.
import { state } from "../../state.js";
import { showHighlight, hideHighlight } from "../../ui/highlight.js";
import { formatElementSelector } from "../../utils.js";

export const SEO_CSS = `
<style>
  .seo-wrap { display:flex; flex-direction:column; gap:12px; font-size:12px; color:var(--text-primary); }
  .seo-row { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  .seo-row.tight { gap:6px; }
  .seo-grow { flex:1; min-width:0; }
  .seo-muted { color:var(--text-secondary); font-size:12px; line-height:1.45; }
  .seo-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:12px; }
  .seo-break { word-break:break-all; overflow-wrap:anywhere; }
  .seo-btn { background:rgba(255,255,255,0.07); border:1px solid rgba(255,255,255,0.12); color:var(--text-primary);
    padding:6px 10px; border-radius:8px; font:600 12px/1.2 inherit; font-family:inherit; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
  .seo-btn:hover:not(:disabled) { background:rgba(255,255,255,0.13); }
  .seo-btn:focus-visible, .seo-input:focus-visible, .seo-tab:focus-visible, .seo-item:focus-visible, .seo-chip:focus-visible, .seo-select:focus-visible {
    outline:2px solid var(--accent-purple); outline-offset:2px; }
  .seo-btn.primary { background:var(--accent-purple); color:#062a26; border-color:transparent; }
  .seo-btn.primary:hover:not(:disabled) { background:#8ff2e1; }
  .seo-btn:disabled { opacity:.5; cursor:not-allowed; }
  .seo-input, .seo-select { background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.16); color:var(--text-primary);
    border-radius:8px; padding:7px 9px; font-family:inherit; font-size:12px; min-width:0; }
  .seo-input::placeholder { color:#9a9aa3; }
  .seo-select option { background:#121b22; color:#f7f7fa; }
  .seo-check { display:inline-flex; align-items:center; gap:6px; font-size:12px; color:var(--text-secondary); cursor:pointer; }
  .seo-check input { accent-color: var(--accent-purple); }
  .seo-card { background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:10px 12px; }
  .seo-card h4 { margin:0 0 6px; font-size:12px; font-weight:700; letter-spacing:.02em; color:var(--text-primary); display:flex; align-items:center; gap:6px; }
  .seo-tabs { display:flex; gap:4px; flex-wrap:wrap; }
  .seo-tab, .seo-chip { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:var(--text-secondary);
    border-radius:999px; padding:4px 10px; font:600 12px/1.3 inherit; font-family:inherit; cursor:pointer; }
  .seo-tab[aria-selected="true"], .seo-chip[aria-pressed="true"] { background:rgba(94,234,212,0.16); color:var(--accent-purple); border-color:rgba(94,234,212,0.5); }
  .seo-badge { display:inline-flex; align-items:center; gap:4px; border-radius:6px; padding:1px 7px; font:700 12px/1.5 inherit; font-family:inherit; white-space:nowrap; }
  .seo-good { background:rgba(110,231,168,0.15); color:#86efac; }
  .seo-warn { background:rgba(250,204,21,0.14); color:#fde047; }
  .seo-bad { background:rgba(251,113,133,0.16); color:#fda4af; }
  .seo-info { background:rgba(14,165,233,0.16); color:#7dd3fc; }
  .seo-neutral { background:rgba(255,255,255,0.08); color:#d4d4dc; }
  .seo-list { display:flex; flex-direction:column; gap:6px; }
  .seo-item { background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:8px; padding:7px 9px; display:flex; flex-direction:column; gap:3px; }
  .seo-item[role="button"] { cursor:pointer; }
  .seo-item[role="button"]:hover { border-color:rgba(94,234,212,0.45); }
  .seo-progress { height:6px; border-radius:3px; background:rgba(255,255,255,0.08); overflow:hidden; }
  .seo-progress > div { height:100%; width:0; background:var(--accent-gradient); transition:width .2s ease; }
  .seo-stats { display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; }
  .seo-stat { background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:6px 8px; text-align:left; font-family:inherit; color:var(--text-primary); }
  .seo-stat b { display:block; font-size:16px; line-height:1.2; }
  .seo-stat span { font-size:12px; color:var(--text-secondary); }
  button.seo-stat { cursor:pointer; }
  button.seo-stat[aria-pressed="true"] { border-color:rgba(94,234,212,0.6); background:rgba(94,234,212,0.1); }
  .seo-empty { text-align:center; padding:16px 8px; color:var(--text-secondary); font-size:12px; line-height:1.5; border:1px dashed rgba(255,255,255,0.14); border-radius:10px; }
  .seo-kv { display:grid; grid-template-columns:auto 1fr; gap:4px 10px; font-size:12px; }
  .seo-kv dt { color:var(--text-secondary); }
  .seo-kv dd { margin:0; min-width:0; overflow-wrap:anywhere; }
  .seo-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
</style>`;

// CSV with every field quoted; leading = + - @ are defused so a spreadsheet
// never runs page-derived text as a formula.
export function toCsv(rows) {
  return rows.map((r) => r.map((v) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n") + "\r\n";
}

// Saves text as a file through a detached link (never reaches the page).
export function downloadText(filename, text, type = "text/csv") {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function hostSlug() {
  return (location.hostname || "page").replace(/[^a-z0-9.-]+/gi, "-").slice(0, 60);
}

// Scrolls an element into view and flashes the highlight box on it.
export function locateElement(el, color = "#5eead4", label = null) {
  if (!el || !el.isConnected) return false;
  el.scrollIntoView({ block: "center", behavior: "instant" });
  requestAnimationFrame(() => {
    showHighlight(el.getBoundingClientRect(), label || formatElementSelector(el), color);
    if (state.highlightOverlay && state.highlightOverlay.animate) {
      state.highlightOverlay.animate([{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }], { duration: 420, iterations: 3 });
    }
  });
  return true;
}

export { hideHighlight };

// Arrow-key navigation for a role="tablist" of .seo-tab buttons.
export function wireTabs(list, onSelect) {
  const tabs = () => Array.from(list.querySelectorAll('[role="tab"]'));
  const select = (tab, focus) => {
    for (const t of tabs()) {
      const on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
    }
    if (focus) tab.focus();
    onSelect(tab.dataset.tab);
  };
  list.addEventListener("click", (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) select(tab, false);
  });
  list.addEventListener("keydown", (e) => {
    const all = tabs();
    const i = all.indexOf(e.target.closest('[role="tab"]'));
    if (i < 0) return;
    let j = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % all.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + all.length) % all.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = all.length - 1;
    if (j === null) return;
    e.preventDefault();
    e.stopPropagation();
    select(all[j], true);
  });
  return { select: (id) => { const t = tabs().find((x) => x.dataset.tab === id); if (t) select(t, false); } };
}

// Enter / Space activate a role="button" element.
export function onActivate(el, fn) {
  el.addEventListener("click", fn);
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(e); }
  });
}

export function fmtMs(ms) {
  if (ms == null || !Number.isFinite(ms)) return "–";
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
}

export function fmtBytes(b) {
  if (b == null || !Number.isFinite(b)) return "–";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}
