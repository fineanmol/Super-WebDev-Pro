// Shared UI pieces for the Developer tools (API Tester, Cookie Editor,
// Storage Inspector, Layout Tools, Code Injection, JSON Formatter, Page
// Toggles). Everything renders inside the HUD's shadow root, so the styles
// below never touch the page. Page-derived strings always go through
// textContent or escapeHTML.
import { state } from "../../state.js";
import { registerCleanup, trackListener } from "../../core/tool-manager.js";
import { showToast } from "../../ui/toast.js";
import { escapeHTML } from "../../utils.js";

export { escapeHTML };

// One stylesheet for every dev tool, included at the top of the drawer.
// Text is never smaller than 12px; colours keep AA contrast on the drawer.
export const DEV_CSS = `
<style>
  .dv { font-size: 12px; color: var(--text-primary); display: flex; flex-direction: column; gap: 10px; }
  .dv * { box-sizing: border-box; }
  .dv-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  .dv-row.nowrap { flex-wrap: nowrap; }
  .dv-grow { flex: 1 1 auto; min-width: 0; }
  .dv-input, .dv-select, .dv-textarea {
    background: rgba(0, 0, 0, 0.38); border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 8px;
    color: var(--text-primary); font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    padding: 6px 8px; min-width: 0; outline: none;
  }
  .dv-select { font-family: inherit; padding: 5px 6px; cursor: pointer; }
  .dv-select option { background: #121b22; color: #f7f7fa; }
  .dv-textarea { width: 100%; resize: vertical; min-height: 90px; tab-size: 2; white-space: pre; overflow: auto; }
  .dv-input:focus, .dv-select:focus, .dv-textarea:focus { border-color: var(--accent-purple); box-shadow: 0 0 0 2px rgba(94, 234, 212, 0.22); }
  .dv-input.invalid, .dv-textarea.invalid { border-color: #f472b6; }
  .dv-input:disabled, .dv-select:disabled, .dv-textarea:disabled { opacity: 0.45; cursor: not-allowed; }
  .dv-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.14); color: var(--text-primary);
    border-radius: 8px; padding: 6px 10px; font-weight: 600; font-size: 12px; line-height: 1.2; font-family: inherit; cursor: pointer; white-space: nowrap;
  }
  .dv-btn:hover { background: rgba(255, 255, 255, 0.13); }
  .dv-btn:focus-visible, .dv-icon-btn:focus-visible, .dv-tab:focus-visible, .dv-switch:focus-visible, .jt-key:focus-visible, .jt-tog:focus-visible, .dv-link:focus-visible {
    outline: 2px solid var(--accent-purple); outline-offset: 1px;
  }
  .dv-btn.primary { background: var(--accent-purple); border-color: transparent; color: #04221d; }
  .dv-btn.primary:hover { background: #7ff0de; }
  .dv-btn.danger { background: rgba(244, 114, 182, 0.12); border-color: rgba(244, 114, 182, 0.4); color: #fbcfe8; }
  .dv-btn.danger:hover { background: rgba(244, 114, 182, 0.22); }
  .dv-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .dv-btn.small { padding: 4px 8px; }
  .dv-icon-btn { background: none; border: 0; color: var(--text-secondary); cursor: pointer; padding: 3px 5px; border-radius: 6px; font-size: 12px; font-family: inherit; }
  .dv-icon-btn:hover { color: var(--text-primary); background: rgba(255, 255, 255, 0.08); }
  .dv-link { background: none; border: 0; padding: 0; color: var(--accent-purple); cursor: pointer; font: inherit; text-decoration: underline; text-underline-offset: 2px; }
  .dv-tabs { display: flex; gap: 2px; padding: 3px; background: rgba(0, 0, 0, 0.3); border-radius: 9px; }
  .dv-tab { flex: 1; background: none; border: 0; border-radius: 7px; padding: 6px 6px; color: var(--text-secondary); font-weight: 600; font-size: 12px; line-height: 1.2; font-family: inherit; cursor: pointer; white-space: nowrap; }
  .dv-tab[aria-selected="true"] { background: rgba(94, 234, 212, 0.2); color: var(--text-primary); }
  .dv-tab .dv-count { margin-left: 4px; color: var(--accent-purple); }
  .dv-label { font-size: 12px; color: var(--text-secondary); font-weight: 600; }
  .dv-muted { font-size: 12px; color: var(--text-secondary); line-height: 1.45; }
  .dv-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .dv-card { background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px; padding: 10px; }
  .dv-empty { text-align: center; padding: 18px 10px; color: var(--text-secondary); font-size: 12px; line-height: 1.5; border: 1px dashed rgba(255, 255, 255, 0.14); border-radius: 10px; }
  .dv-status { font-size: 12px; line-height: 1.45; padding: 7px 9px; border-radius: 8px; background: rgba(255, 255, 255, 0.05); }
  .dv-status:empty { display: none; }
  .dv-status.ok { background: rgba(110, 231, 168, 0.12); color: #a7f3d0; }
  .dv-status.err { background: rgba(244, 114, 182, 0.13); color: #fbcfe8; white-space: pre-wrap; }
  .dv-status.warn { background: rgba(250, 204, 21, 0.12); color: #fde68a; }
  .dv-badge { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 9px; font-size: 12px; font-weight: 700; line-height: 1.5; background: rgba(255, 255, 255, 0.08); color: var(--text-primary); white-space: nowrap; }
  .dv-badge.ok { background: rgba(110, 231, 168, 0.16); color: #a7f3d0; }
  .dv-badge.err { background: rgba(244, 114, 182, 0.18); color: #fbcfe8; }
  .dv-badge.warn { background: rgba(250, 204, 21, 0.16); color: #fde68a; }
  .dv-badge.info { background: rgba(14, 165, 233, 0.2); color: #bae6fd; }
  .dv-badge.teal { background: rgba(94, 234, 212, 0.16); color: #99f6e4; }
  .dv-list { display: flex; flex-direction: column; gap: 4px; }
  .dv-item { border: 1px solid rgba(255, 255, 255, 0.07); background: rgba(255, 255, 255, 0.03); border-radius: 9px; }
  .dv-item-head { display: flex; align-items: center; gap: 6px; width: 100%; padding: 7px 9px; background: none; border: 0; color: inherit; text-align: left; font: inherit; cursor: pointer; border-radius: 9px; }
  .dv-item-head:hover { background: rgba(255, 255, 255, 0.05); }
  .dv-item-head:focus-visible { outline: 2px solid var(--accent-purple); outline-offset: -2px; }
  .dv-item.open { border-color: rgba(94, 234, 212, 0.35); }
  .dv-item-body { padding: 4px 9px 10px; display: flex; flex-direction: column; gap: 8px; }
  .dv-key { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #99f6e4; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 45%; flex-shrink: 0; }
  .dv-val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
  .dv-pre { margin: 0; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; background: rgba(0, 0, 0, 0.32); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 8px; padding: 8px; max-height: 320px; overflow: auto; color: #e5e7eb; }
  .dv-field { display: flex; flex-direction: column; gap: 4px; }
  .dv-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-primary); cursor: pointer; }
  .dv-check input { accent-color: #5eead4; width: 14px; height: 14px; margin: 0; }
  .dv-switch { position: relative; width: 34px; height: 20px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(255, 255, 255, 0.1); cursor: pointer; flex-shrink: 0; padding: 0; transition: background .15s; }
  .dv-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #d1d5db; transition: transform .15s; }
  .dv-switch[aria-checked="true"] { background: var(--accent-purple); border-color: transparent; }
  .dv-switch[aria-checked="true"]::after { transform: translateX(14px); background: #04221d; }
  .dv-kbd { font: 600 12px ui-monospace, monospace; padding: 0 5px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(255, 255, 255, 0.06); color: var(--text-primary); }
  .dv-sep { height: 1px; background: rgba(255, 255, 255, 0.08); margin: 2px 0; }
  .dv-kv { display: grid; grid-template-columns: 18px minmax(0, 1fr) minmax(0, 1.4fr) 24px; gap: 4px; align-items: center; }
  .dv-kv input[type="checkbox"] { accent-color: #5eead4; margin: 0; }
  .dv-table { width: 100%; border-collapse: collapse; font-size: 12px; }
  .dv-table th, .dv-table td { text-align: left; padding: 4px 6px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); vertical-align: top; word-break: break-word; }
  .dv-table th { color: var(--text-secondary); font-weight: 600; }
  .dv-table td.k { color: #99f6e4; font-family: ui-monospace, monospace; white-space: nowrap; }
  .dv-table td.v { font-family: ui-monospace, monospace; color: #e5e7eb; }
  .dv-sticky { position: sticky; top: -20px; z-index: 2; background: #121b22; margin: -4px -4px 0; padding: 4px; border-radius: 8px; }
  /* JSON tree */
  .jt { font: 12px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; color: #e5e7eb; background: rgba(0, 0, 0, 0.32); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 8px; padding: 6px 8px; overflow: auto; max-height: 420px; }
  .jt-row { display: flex; align-items: flex-start; gap: 2px; white-space: nowrap; }
  .jt-kids { padding-left: 14px; border-left: 1px dotted rgba(255, 255, 255, 0.14); margin-left: 6px; }
  .jt-tog { width: 16px; flex-shrink: 0; background: none; border: 0; color: var(--text-secondary); cursor: pointer; padding: 0; font: inherit; line-height: inherit; }
  .jt-tog:hover { color: var(--accent-purple); }
  .jt-sp { width: 16px; flex-shrink: 0; display: inline-block; }
  .jt-key { background: none; border: 0; padding: 0; font: inherit; color: #5eead4; cursor: copy; }
  .jt-key:hover { text-decoration: underline; }
  .jt-idx { color: #b9b9c4; }
  .jt-str { color: #fcd34d; white-space: pre-wrap; word-break: break-all; }
  .jt-num { color: #93c5fd; }
  .jt-bool { color: #f9a8d4; }
  .jt-null { color: #b9b9c4; font-style: italic; }
  .jt-sum { color: #b9b9c4; }
  .jt-hit { background: rgba(250, 204, 21, 0.28); border-radius: 3px; }
  .jt-more { margin: 2px 0 2px 16px; }
</style>`;

// ---------------------------------------------------------------------------
// Small DOM helpers
// ---------------------------------------------------------------------------

// el("button", { class: "dv-btn", text: "Go", onclick }, child, ...)
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k === "class") node.className = v;
    else if (k === "style") node.style.cssText = v;
    else if (k === "value") node.value = v;
    else if (k === "checked") node.checked = !!v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function toast(msg, kind) { showToast(msg, kind); }

export function copy(text, okMsg = "Copied to clipboard") {
  const fail = () => {
    // Clipboard API can be blocked by the page's permissions policy; fall
    // back to a hidden textarea inside our shadow root.
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
      state.shadowRoot.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      showToast(ok ? okMsg : "Clipboard access was blocked on this page", ok ? "ok" : "error");
    } catch (e) {
      showToast("Clipboard access was blocked on this page", "error");
    }
  };
  try {
    return navigator.clipboard.writeText(String(text)).then(() => showToast(okMsg), fail);
  } catch (e) {
    fail();
    return Promise.resolve();
  }
}

// Saves text as a file through a detached link (Inspectr download, no page
// involvement).
export function downloadText(filename, text, mime = "application/json") {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  showToast(`Saved ${filename}`);
}

// Lets the user pick a local file and resolves with its text (or null).
export function pickTextFile(accept = ".json,application/json,text/plain") {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    state.shadowRoot.appendChild(input);
    input.addEventListener("change", () => {
      const f = input.files && input.files[0];
      input.remove();
      if (!f) { resolve(null); return; }
      if (f.size > 20 * 1024 * 1024) { showToast("That file is larger than 20 MB", "error"); resolve(null); return; }
      f.text().then(resolve, () => resolve(null));
    }, { once: true });
    input.click();
  });
}

export function fmtBytes(n) {
  if (!Number.isFinite(n)) return "?";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function byteLength(str) {
  try { return new TextEncoder().encode(String(str)).length; } catch (e) { return String(str).length; }
}

// Wider drawer for tools that need room (restored on cleanup).
export function widenDrawer(px = 460) {
  const d = state.drawerEl;
  if (!d) return;
  const prev = d.style.getPropertyValue("--panel-w");
  d.style.setProperty("--panel-w", `min(${px}px, calc(100vw - 110px))`);
  registerCleanup(() => {
    if (prev) d.style.setProperty("--panel-w", prev);
    else d.style.removeProperty("--panel-w");
  });
}

// Keystrokes typed into the drawer must not reach the page's own shortcuts
// (GitHub's "s", YouTube's "k", ...). Escape still bubbles so it can close
// the tool.
export function isolateKeys(root) {
  const stop = (e) => { if (e.key !== "Escape") e.stopPropagation(); };
  for (const type of ["keydown", "keyup", "keypress"]) trackListener(root, type, stop);
}

// Tab inserts two spaces in code textareas; Shift+Tab leaves the field.
export function codeTextarea(ta) {
  ta.setAttribute("spellcheck", "false");
  ta.setAttribute("autocomplete", "off");
  ta.setAttribute("autocapitalize", "off");
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const s = ta.selectionStart, en = ta.selectionEnd;
      ta.setRangeText("  ", s, en, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
}

// A token that is only "alive" while the same run of the same tool is active,
// so async work never paints into another tool's drawer.
export function runGuard(toolId) {
  const token = {};
  state.__devRunToken = token;
  return () => state.activeTool === toolId && state.__devRunToken === token;
}

// Tab strip with arrow-key navigation. tabs: [{ id, label }].
export function tabStrip(tabs, current, onSelect, label = "Views") {
  const wrap = el("div", { class: "dv-tabs", role: "tablist", "aria-label": label });
  const buttons = tabs.map((t) => el("button", {
    type: "button", class: "dv-tab", role: "tab", "data-tab": t.id,
    "aria-selected": String(t.id === current), tabindex: t.id === current ? "0" : "-1",
    onclick: () => select(t.id, true),
  }, t.label, t.count != null ? el("span", { class: "dv-count", text: String(t.count) }) : null));
  function select(id, focus) {
    buttons.forEach((b) => {
      const on = b.dataset.tab === id;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    onSelect(id);
  }
  wrap.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = buttons.findIndex((b) => b.getAttribute("aria-selected") === "true");
    const n = (i + (e.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
    select(buttons[n].dataset.tab, true);
  });
  wrap.append(...buttons);
  wrap.select = (id) => select(id, false);
  return wrap;
}

export function switchButton(label, on, onChange, id) {
  const b = el("button", { type: "button", class: "dv-switch", role: "switch", "aria-checked": String(!!on), "aria-label": label, id });
  b.addEventListener("click", () => {
    const next = b.getAttribute("aria-checked") !== "true";
    b.setAttribute("aria-checked", String(next));
    onChange(next);
  });
  return b;
}

// ---------------------------------------------------------------------------
// JSON helpers
// ---------------------------------------------------------------------------

// Finds where (and why) JSON text is invalid. JSON.parse's own messages
// differ between Chrome versions and often carry no position, so this small
// scanner walks the grammar and stops at the first error.
function locateJsonError(text) {
  let i = 0;
  const n = text.length;
  const fail = (msg) => { throw { pos: i, msg }; };
  const ws = () => { while (i < n && " \t\n\r".includes(text[i])) i++; };
  const tokenName = () => (i >= n ? "end of input" : `'${text[i]}'`);
  function value() {
    ws();
    const c = text[i];
    if (c === "{") return object();
    if (c === "[") return array();
    if (c === '"') return string();
    if (c === "-" || (c >= "0" && c <= "9")) return number();
    for (const lit of ["true", "false", "null"]) if (text.startsWith(lit, i)) { i += lit.length; return; }
    fail(i >= n ? "Unexpected end of input: a value is missing" : `Unexpected ${tokenName()}: expected a value`);
  }
  function object() {
    i++; ws();
    if (text[i] === "}") { i++; return; }
    for (;;) {
      ws();
      if (text[i] !== '"') fail(text[i] === "}" ? "Trailing comma before '}'" : `Unexpected ${tokenName()}: expected a "quoted" property name`);
      string(); ws();
      if (text[i] !== ":") fail(`Unexpected ${tokenName()}: expected ':' after the property name`);
      i++; value(); ws();
      if (text[i] === ",") { i++; continue; }
      if (text[i] === "}") { i++; return; }
      fail(`Unexpected ${tokenName()}: expected ',' or '}' after a property value`);
    }
  }
  function array() {
    i++; ws();
    if (text[i] === "]") { i++; return; }
    for (;;) {
      ws();
      if (text[i] === "]") fail("Trailing comma before ']'");
      value(); ws();
      if (text[i] === ",") { i++; continue; }
      if (text[i] === "]") { i++; return; }
      fail(`Unexpected ${tokenName()}: expected ',' or ']' after an array item`);
    }
  }
  function string() {
    i++;
    while (i < n) {
      const c = text[i];
      if (c === '"') { i++; return; }
      if (c === "\\") {
        const e = text[i + 1];
        if (e === "u") { if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) { i++; fail("Bad \\u escape: expected 4 hex digits"); } i += 6; continue; }
        if (!'"\\/bfnrt'.includes(e)) { i++; fail(`Bad escape \\${e || ""}`); }
        i += 2; continue;
      }
      if (c < " ") fail(c === "\n" ? "Unterminated string (line break inside a string)" : "Control character inside a string");
      i++;
    }
    fail("Unterminated string");
  }
  function number() {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) fail(`Unexpected ${tokenName()}: invalid number`);
    i += m[0].length;
  }
  try {
    value(); ws();
    if (i < n) fail(`Unexpected ${tokenName()} after the end of the JSON value`);
    return null;
  } catch (e) {
    return e && typeof e.pos === "number" ? e : null;
  }
}

// JSON.parse with a "line X, column Y" message and the offending line.
export function parseJSON(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    const msg = String(e && e.message || e);
    const found = locateJsonError(text);
    const pos = found ? found.pos : text.length;
    const before = text.slice(0, pos);
    const line = before.split("\n").length;
    const col = pos - before.lastIndexOf("\n");
    const clean = found ? found.msg : msg.replace(/^SyntaxError: /, "");
    const srcLine = text.split("\n")[line - 1] || "";
    const start = Math.max(0, col - 40);
    const snippet = srcLine.slice(start, col + 40);
    const caret = " ".repeat(Math.max(0, col - 1 - start)) + "^";
    return { ok: false, error: clean, line, col, pos, snippet, caret };
  }
}

export function jsonPathSeg(key) {
  if (typeof key === "number") return `[${key}]`;
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `['${String(key).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}']`;
}

export function sortKeysDeep(v) {
  if (Array.isArray(v)) return v.map(sortKeysDeep);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort((a, b) => a.localeCompare(b))) out[k] = sortKeysDeep(v[k]);
    return out;
  }
  return v;
}

function typeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

// Does this subtree contain the filter text (in a key or a primitive value)?
function subtreeHas(v, key, q, budget) {
  if (budget.n-- <= 0) return false;
  if (key !== null && String(key).toLowerCase().includes(q)) return true;
  const t = typeOf(v);
  if (t === "array" || t === "object") {
    const entries = t === "array" ? v.map((x, i) => [i, x]) : Object.entries(v);
    return entries.some(([k, x]) => subtreeHas(x, k, q, budget));
  }
  return String(v).toLowerCase().includes(q);
}

function highlight(text, q) {
  const span = document.createDocumentFragment();
  if (!q) { span.append(text); return span; }
  const lower = text.toLowerCase();
  let i = 0;
  for (;;) {
    const j = lower.indexOf(q, i);
    if (j < 0) { span.append(text.slice(i)); break; }
    span.append(text.slice(i, j), el("mark", { class: "jt-hit", text: text.slice(j, j + q.length) }));
    i = j + q.length;
  }
  return span;
}

// Collapsible JSON tree. Clicking a key copies its JSONPath. Children render
// lazily on expand; long arrays/objects render 200 entries at a time.
// Returns { expandAll, collapseAll }.
export function renderJsonTree(container, value, { expandDepth = 1, filter = "", rootLabel = "$", onPath = null } = {}) {
  container.textContent = "";
  container.classList.add("jt");
  container.setAttribute("role", "tree");
  const q = String(filter || "").trim().toLowerCase();
  const PAGE = 200;
  let nodeBudget = 20000;

  const copyPath = (path) => {
    if (onPath) onPath(path);
    copy(path, `Copied ${path.length > 60 ? path.slice(0, 57) + "…" : path}`);
  };

  function primitive(v) {
    const t = typeOf(v);
    if (t === "string") {
      const s = v.length > 5000 ? v.slice(0, 5000) + "…" : v;
      return el("span", { class: "jt-str" }, '"', highlight(s, q), '"');
    }
    if (t === "number") return el("span", { class: "jt-num" }, highlight(String(v), q));
    if (t === "boolean") return el("span", { class: "jt-bool" }, highlight(String(v), q));
    if (t === "null") return el("span", { class: "jt-null", text: "null" });
    return el("span", { class: "jt-null", text: String(v) });
  }

  function keyNode(key, path) {
    if (key === null) return el("span", { class: "jt-sum", text: rootLabel + " " });
    const label = typeof key === "number" ? String(key) : JSON.stringify(key);
    const btn = el("button", { type: "button", class: `jt-key${typeof key === "number" ? " jt-idx" : ""}`, title: `Copy path ${path}`, "data-path": path, onclick: () => copyPath(path) });
    btn.append(highlight(label, q));
    return el("span", {}, btn, el("span", { class: "jt-sum", text: ": " }));
  }

  function node(v, key, path, depth) {
    nodeBudget--;
    const t = typeOf(v);
    const row = el("div", { class: "jt-row", role: "treeitem" });
    const wrap = el("div", { class: "jt-node" }, row);
    if (t !== "array" && t !== "object") {
      row.append(el("span", { class: "jt-sp" }), keyNode(key, path), primitive(v));
      return wrap;
    }
    const entries = t === "array" ? v.map((x, i) => [i, x]) : Object.entries(v);
    const visible = q ? entries.filter(([k, x]) => subtreeHas(x, k, q, { n: 50000 })) : entries;
    const open0 = q ? true : depth < expandDepth;
    const tog = el("button", { type: "button", class: "jt-tog", "aria-label": `Expand ${path}`, "aria-expanded": String(open0), text: open0 ? "▾" : "▸" });
    const summary = t === "array" ? `[${entries.length}]` : `{${entries.length}}`;
    row.append(tog, keyNode(key, path), el("span", { class: "jt-sum", text: summary }));
    row.setAttribute("aria-expanded", String(open0));
    const kids = el("div", { class: "jt-kids", role: "group" });
    let rendered = 0;
    let built = false;
    function renderMore() {
      const more = kids.querySelector(":scope > .jt-more");
      if (more) more.remove();
      const slice = visible.slice(rendered, rendered + PAGE);
      for (const [k, x] of slice) {
        if (nodeBudget <= 0) break;
        kids.append(node(x, k, path + jsonPathSeg(k), depth + 1));
        rendered++;
      }
      if (rendered < visible.length) {
        kids.append(el("button", { type: "button", class: "dv-btn small jt-more", text: `Show ${Math.min(PAGE, visible.length - rendered)} more of ${visible.length - rendered}`, onclick: renderMore }));
      }
    }
    function setOpen(open) {
      tog.textContent = open ? "▾" : "▸";
      tog.setAttribute("aria-expanded", String(open));
      row.setAttribute("aria-expanded", String(open));
      if (open && !built) { built = true; renderMore(); }
      kids.hidden = !open;
    }
    wrap.__setOpen = setOpen;
    tog.addEventListener("click", () => setOpen(tog.getAttribute("aria-expanded") !== "true"));
    if (!entries.length) { tog.style.visibility = "hidden"; }
    wrap.append(kids);
    setOpen(open0 && entries.length > 0);
    if (!open0) kids.hidden = true;
    return wrap;
  }

  const rootNode = node(value, null, rootLabel, 0);
  container.append(rootNode);
  if (q && !subtreeHas(value, null, q, { n: 50000 })) {
    container.textContent = "";
    container.append(el("div", { class: "dv-muted", text: "Nothing in this JSON matches the filter." }));
  }
  return {
    expandAll() {
      let n = 0;
      const walk = (w) => {
        if (n++ > 3000) return;
        if (w.__setOpen) w.__setOpen(true);
        w.querySelectorAll(":scope > .jt-kids > .jt-node").forEach(walk);
      };
      walk(rootNode);
    },
    collapseAll() {
      rootNode.querySelectorAll(".jt-node").forEach((w) => w.__setOpen && w.__setOpen(false));
    },
  };
}

// ---------------------------------------------------------------------------
// Conversions used by the JSON Formatter (and exports)
// ---------------------------------------------------------------------------

function flatten(obj, prefix = "", out = {}) {
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    const keys = Object.keys(obj);
    if (!keys.length && prefix) out[prefix] = "{}";
    for (const k of keys) flatten(obj[k], prefix ? `${prefix}.${k}` : k, out);
  } else if (Array.isArray(obj)) {
    if (obj.every((x) => x === null || typeof x !== "object")) out[prefix] = obj.join("; ");
    else out[prefix] = JSON.stringify(obj);
  } else {
    out[prefix || "value"] = obj;
  }
  return out;
}

function csvCell(v) {
  if (v === null || v === undefined) return "";
  const s = typeof v === "string" ? v : String(v);
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(value) {
  let rows;
  if (Array.isArray(value)) rows = value.map((x) => (x && typeof x === "object" && !Array.isArray(x) ? flatten(x) : { value: Array.isArray(x) ? JSON.stringify(x) : x }));
  else if (value && typeof value === "object") {
    // An object of arrays ({ items: [...] }) converts its first array of rows.
    const arr = Object.values(value).find((x) => Array.isArray(x) && x.length && x.every((y) => y && typeof y === "object"));
    rows = arr ? arr.map((x) => flatten(x)) : [flatten(value)];
  } else rows = [{ value }];
  const cols = [];
  const seen = new Set();
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); cols.push(k); }
  const lines = [cols.map(csvCell).join(",")];
  for (const r of rows) lines.push(cols.map((c) => csvCell(r[c])).join(","));
  return lines.join("\r\n");
}

function yamlScalar(v) {
  if (v === null) return "null";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const s = String(v);
  if (s === "") return '""';
  const plain = /^[A-Za-z_][\w .\/@-]*$/.test(s) && !/^(true|false|null|yes|no|on|off|~)$/i.test(s) && !/\s$/.test(s) && !/:\s|\s#/.test(s);
  return plain ? s : JSON.stringify(s);
}

function yamlKey(k) {
  return /^[A-Za-z_][\w-]*$/.test(k) && !/^(true|false|null|yes|no|on|off)$/i.test(k) ? k : JSON.stringify(k);
}

export function toYAML(v, indent = 0) {
  const pad = "  ".repeat(indent);
  if (Array.isArray(v)) {
    if (!v.length) return "[]";
    return v.map((x) => {
      if (x && typeof x === "object" && (Array.isArray(x) ? x.length : Object.keys(x).length)) {
        const inner = toYAML(x, indent + 1);
        return `${pad}- ${inner.replace(/^\s+/, "")}`;
      }
      return `${pad}- ${x && typeof x === "object" ? (Array.isArray(x) ? "[]" : "{}") : yamlScalar(x)}`;
    }).join("\n");
  }
  if (v && typeof v === "object") {
    const keys = Object.keys(v);
    if (!keys.length) return "{}";
    return keys.map((k) => {
      const x = v[k];
      if (x && typeof x === "object" && (Array.isArray(x) ? x.length : Object.keys(x).length)) {
        return `${pad}${yamlKey(k)}:\n${toYAML(x, indent + 1)}`;
      }
      const scalar = x && typeof x === "object" ? (Array.isArray(x) ? "[]" : "{}") : yamlScalar(x);
      return `${pad}${yamlKey(k)}: ${scalar}`;
    }).join("\n");
  }
  return pad + yamlScalar(v);
}
