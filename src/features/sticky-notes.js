// Sticky Notes: coloured notes pinned to a spot on the page. Each note is
// anchored to the element under it (CSS selector + offset), falling back to
// page coordinates, so it stays next to the right content when the layout
// shifts. Notes are draggable (mouse or arrow keys), resizable, support a
// little markdown, and are saved per page in chrome.storage.local. The drawer
// lists every note across sites.
//
// Notes live in the HUD's shadow root, so the page DOM is never touched.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup, trackListener, markKeyHandled } from "../core/tool-manager.js";
import { uniqueSelector } from "../utils.js";
import { utShell, h, storageGet, storageSet, uid, downloadFile, debounce } from "./util/ui.js";

const KEY = "stickyNotes";
const COLORS = [
  ["yellow", "#fde68a", "#1c1917"], ["teal", "#99f6e4", "#042f2e"], ["pink", "#fbcfe8", "#3b0a24"],
  ["blue", "#bae6fd", "#0c2a3d"], ["green", "#bbf7d0", "#052e16"], ["lilac", "#ddd6fe", "#1e1238"],
];
const colorOf = (id) => COLORS.find((c) => c[0] === id) || COLORS[0];

export function pageKey(loc = location) {
  return `${loc.origin === "null" ? loc.protocol : loc.origin}${loc.pathname}${loc.search}`;
}

// Escaped, then a small markdown subset: # heading, - list, [ ] / [x]
// tasks, **bold**, *italic*, ~~strike~~, `code`, [text](https://link) and
// bare https:// links.
export function renderMarkdownLite(src) {
  const inline = (s) => {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = s
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`)
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (m, pre, u) => `${pre}<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
      .replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, "$1<em>$2</em>")
      .replace(/~~([^~]+)~~/g, "<s>$1</s>");
    return s.replace(/\u0000(\d+)\u0000/g, (m, i) => `<code>${codes[+i]}</code>`);
  };
  const lines = h(src).split("\n");
  let out = "", inList = false;
  for (const line of lines) {
    const li = /^\s*[-*]\s+(.*)$/.exec(line);
    if (li) {
      if (!inList) { out += "<ul>"; inList = true; }
      const task = /^\[( |x|X)\]\s*(.*)$/.exec(li[1]);
      out += task ? `<li class="task">${task[1].trim() ? "☑" : "☐"} ${inline(task[2])}</li>` : `<li>${inline(li[1])}</li>`;
      continue;
    }
    if (inList) { out += "</ul>"; inList = false; }
    const hd = /^#{1,3}\s+(.*)$/.exec(line);
    if (hd) out += `<div class="sn-h">${inline(hd[1])}</div>`;
    else if (line.trim()) out += `<div>${inline(line)}</div>`;
    else out += `<div class="sn-gap"></div>`;
  }
  if (inList) out += "</ul>";
  return out;
}

function cleanNote(n) {
  if (!n || typeof n !== "object" || typeof n.id !== "string") return null;
  const num = (v, d) => (Number.isFinite(v) ? v : d);
  return {
    id: n.id.slice(0, 80),
    text: typeof n.text === "string" ? n.text.slice(0, 5000) : "",
    color: colorOf(n.color)[0],
    anchor: n.anchor && typeof n.anchor.sel === "string" ? { sel: n.anchor.sel.slice(0, 500), dx: num(n.anchor.dx, 0), dy: num(n.anchor.dy, 0) } : null,
    x: num(n.x, 40), y: num(n.y, 40),
    w: Math.min(600, Math.max(160, num(n.w, 220))), h: Math.min(600, Math.max(90, num(n.h, 150))),
    collapsed: n.collapsed === true,
    created: num(n.created, Date.now()), updated: num(n.updated, Date.now()),
  };
}

function cleanStore(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!v || !Array.isArray(v.notes)) continue;
    const notes = v.notes.map(cleanNote).filter(Boolean);
    if (notes.length) out[k] = { title: typeof v.title === "string" ? v.title.slice(0, 200) : "", notes };
  }
  return out;
}

const LAYER_CSS = `
  .sn-layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483600; font-family: 'Outfit', system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .sn-note { position: absolute; pointer-events: auto; display: flex; flex-direction: column; border-radius: 10px; background: var(--c); color: var(--ink); box-shadow: 0 10px 28px rgba(0,0,0,0.28), 0 2px 6px rgba(0,0,0,0.18); overflow: hidden; font-size: 13px; line-height: 1.45; transition: box-shadow .15s; }
  .sn-note.dragging { box-shadow: 0 18px 40px rgba(0,0,0,0.35); opacity: .96; }
  .sn-note.flash { animation: sn-flash 1s ease 2; }
  @keyframes sn-flash { 50% { box-shadow: 0 0 0 4px #0ea5e9, 0 10px 28px rgba(0,0,0,0.3); } }
  .sn-head { display: flex; align-items: center; gap: 4px; padding: 5px 6px; cursor: grab; background: rgba(0,0,0,0.07); user-select: none; touch-action: none; }
  .sn-head:focus-visible { outline: 2px solid #0ea5e9; outline-offset: -2px; }
  .sn-dot { width: 14px; height: 14px; border-radius: 50%; border: 1.5px solid rgba(0,0,0,0.3); cursor: pointer; padding: 0; }
  .sn-dot[aria-pressed="true"] { box-shadow: 0 0 0 2px var(--ink); }
  .sn-sp { flex: 1; }
  .sn-btn { background: none; border: 0; color: var(--ink); font-size: 15px; line-height: 1; width: 22px; height: 22px; border-radius: 6px; cursor: pointer; opacity: .75; }
  .sn-btn:hover, .sn-btn:focus-visible { opacity: 1; background: rgba(0,0,0,0.1); }
  .sn-view { flex: 1; overflow: auto; padding: 8px 10px; cursor: text; word-break: break-word; }
  .sn-view:empty::before { content: "Click to write…"; opacity: .6; }
  .sn-view a { color: inherit; text-decoration: underline; font-weight: 600; }
  .sn-view code { font-family: ui-monospace, Menlo, monospace; font-size: 12px; background: rgba(0,0,0,0.1); padding: 0 3px; border-radius: 3px; }
  .sn-view ul { margin: 2px 0; padding-left: 18px; }
  .sn-view li.task { list-style: none; margin-left: -16px; }
  .sn-view .sn-h { font-weight: 800; font-size: 14px; }
  .sn-view .sn-gap { height: 6px; }
  .sn-edit { flex: 1; border: 0; resize: none; background: rgba(255,255,255,0.45); color: var(--ink); padding: 8px 10px; font: 13px/1.45 ui-monospace, Menlo, monospace; outline: none; }
  .sn-edit[hidden], .sn-view[hidden] { display: none; }
  .sn-note.collapsed { height: auto !important; }
  .sn-note.collapsed .sn-view, .sn-note.collapsed .sn-edit, .sn-note.collapsed .sn-resize { display: none; }
  .sn-resize { position: absolute; right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize; background: linear-gradient(135deg, transparent 50%, rgba(0,0,0,0.25) 50%, rgba(0,0,0,0.25) 60%, transparent 60%, transparent 72%, rgba(0,0,0,0.25) 72%, rgba(0,0,0,0.25) 82%, transparent 82%); touch-action: none; }
  .sn-place { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; background: rgba(14,165,233,0.06); }
  .sn-place-hint { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); background: #0b1115; color: #f7f7fa; border: 1px solid rgba(94,234,212,0.5); padding: 8px 14px; border-radius: 10px; font-size: 13px; pointer-events: none; box-shadow: 0 8px 24px rgba(0,0,0,0.4); }
`;

const DRAWER_CSS = `
  .sn-swatch { width: 12px; height: 12px; border-radius: 4px; flex-shrink: 0; border: 1px solid rgba(255,255,255,0.3); }
  .sn-group { display: flex; flex-direction: column; gap: 4px; }
  .sn-group-head { display: flex; flex-direction: column; gap: 1px; padding: 4px 2px; }
  .sn-group-head a { color: #99f6e4; font-weight: 600; text-decoration: none; font-size: 12px; }
  .sn-group-head a:hover { text-decoration: underline; }
  .sn-snip { font-size: 12px; color: var(--text-primary); }
`;

export async function setupStickyNotes() {
  let store = cleanStore(await storageGet(KEY, {}));
  if (state.activeTool !== "sticky-notes" || !state.shadowRoot) return;
  const key = pageKey();
  let lastWrite = 0;

  // ---- Page layer -------------------------------------------------------
  const layer = document.createElement("div");
  layer.className = "sn-layer";
  layer.id = "sn-layer";
  const style = document.createElement("style");
  style.textContent = LAYER_CSS;
  layer.appendChild(style);
  state.shadowRoot.appendChild(layer);
  registerCleanup(() => layer.remove());

  const notes = () => (store[key] ? store[key].notes : []);
  const setNotes = (arr) => {
    if (arr.length) store[key] = { title: document.title.slice(0, 200), notes: arr };
    else delete store[key];
  };
  const persist = () => { lastWrite = Date.now(); return storageSet(KEY, store); };
  const persistSoon = debounce(persist, 400);
  const noteEls = new Map();

  function anchorEl(n) {
    if (!n.anchor) return null;
    try { return document.querySelector(n.anchor.sel); } catch (e) { return null; }
  }
  // Document coordinates of a note.
  function docPos(n) {
    const el = anchorEl(n);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width || r.height) return { x: r.left + window.scrollX + n.anchor.dx, y: r.top + window.scrollY + n.anchor.dy, anchored: true };
    }
    return { x: n.x, y: n.y, anchored: false };
  }
  // Anchor a note to whatever page element is under (clientX, clientY).
  function anchorAt(clientX, clientY) {
    const hidden = [];
    // Shadow content hit-tests as the host; step it out of the way.
    const host = state.hostEl;
    const prev = host.style.pointerEvents;
    host.style.pointerEvents = "none";
    layer.querySelectorAll(".sn-note, .sn-place").forEach((n) => { hidden.push([n, n.style.pointerEvents]); n.style.pointerEvents = "none"; });
    let el = document.elementFromPoint(clientX, clientY);
    hidden.forEach(([n, v]) => { n.style.pointerEvents = v; });
    host.style.pointerEvents = prev;
    const px = clientX + window.scrollX, py = clientY + window.scrollY;
    if (!el || el === document.documentElement || el === document.body || el === host) return { anchor: null, x: px, y: py };
    const sel = uniqueSelector(el);
    let ok = false;
    try { ok = sel && document.querySelector(sel) === el; } catch (e) {}
    if (!ok) return { anchor: null, x: px, y: py };
    const r = el.getBoundingClientRect();
    return { anchor: { sel, dx: Math.round(clientX - r.left), dy: Math.round(clientY - r.top) }, x: px, y: py };
  }

  function position() {
    for (const n of notes()) {
      const el = noteEls.get(n.id);
      if (!el || el.classList.contains("dragging")) continue;
      const p = docPos(n);
      el.style.left = `${Math.round(p.x - window.scrollX)}px`;
      el.style.top = `${Math.round(p.y - window.scrollY)}px`;
      el.dataset.anchored = String(p.anchored);
    }
  }
  let raf = 0;
  const positionSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; position(); }); };
  trackListener(window, "scroll", positionSoon, true);
  trackListener(window, "resize", positionSoon);
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(positionSoon) : null;
  if (ro && document.body) ro.observe(document.body);
  registerCleanup(() => { if (ro) ro.disconnect(); cancelAnimationFrame(raf); persistSoon.cancel(); });

  function updateNote(id, patch, { now = false } = {}) {
    setNotes(notes().map((n) => (n.id === id ? { ...n, ...patch, updated: Date.now() } : n)));
    if (now) persist(); else persistSoon();
    renderList();
  }

  function buildNote(n) {
    const [, bg, ink] = colorOf(n.color);
    const el = document.createElement("div");
    el.className = `sn-note${n.collapsed ? " collapsed" : ""}`;
    el.dataset.id = n.id;
    el.setAttribute("role", "note");
    el.style.cssText = `--c:${bg}; --ink:${ink}; width:${n.w}px; height:${n.h}px;`;
    el.innerHTML = `
      <div class="sn-head" tabindex="0" aria-label="Sticky note. Drag, or use the arrow keys, to move it">
        ${COLORS.map(([cid, c]) => `<button type="button" class="sn-dot" data-color="${cid}" style="background:${c}" aria-label="${cid} note" aria-pressed="${cid === n.color}"></button>`).join("")}
        <span class="sn-sp"></span>
        <button type="button" class="sn-btn" data-act="collapse" aria-label="${n.collapsed ? "Expand" : "Collapse"} note" title="${n.collapsed ? "Expand" : "Collapse"}">${n.collapsed ? "▸" : "▾"}</button>
        <button type="button" class="sn-btn" data-act="delete" aria-label="Delete note" title="Delete">×</button>
      </div>
      <div class="sn-view" tabindex="0" aria-label="Note text, press Enter to edit"></div>
      <textarea class="sn-edit" hidden aria-label="Edit note (markdown: **bold**, *italic*, - list, [ ] task, \`code\`)" maxlength="5000"></textarea>
      <div class="sn-resize" aria-hidden="true"></div>`;
    const view = el.querySelector(".sn-view"), edit = el.querySelector(".sn-edit");
    view.innerHTML = renderMarkdownLite(n.text);
    edit.value = n.text;

    const startEdit = () => {
      view.hidden = true; edit.hidden = false;
      edit.focus();
      edit.setSelectionRange(edit.value.length, edit.value.length);
    };
    const endEdit = () => {
      if (edit.hidden) return;
      const text = edit.value;
      view.innerHTML = renderMarkdownLite(text);
      edit.hidden = true; view.hidden = false;
      const cur = notes().find((x) => x.id === n.id);
      if (cur && cur.text !== text) updateNote(n.id, { text }, { now: true });
    };
    view.addEventListener("click", (e) => { if (!e.target.closest("a")) startEdit(); });
    view.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); startEdit(); } });
    edit.addEventListener("input", () => updateNote(n.id, { text: edit.value }));
    edit.addEventListener("blur", endEdit);
    edit.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault(); markKeyHandled(e); endEdit(); view.focus();
      }
    });

    el.querySelector(".sn-head").addEventListener("click", (e) => {
      const dot = e.target.closest("[data-color]"), act = e.target.closest("[data-act]");
      if (dot) {
        const [, c2, ink2] = colorOf(dot.dataset.color);
        el.style.setProperty("--c", c2); el.style.setProperty("--ink", ink2);
        el.querySelectorAll(".sn-dot").forEach((d) => d.setAttribute("aria-pressed", String(d === dot)));
        updateNote(n.id, { color: dot.dataset.color }, { now: true });
      }
      if (act && act.dataset.act === "delete") removeNote(n.id);
      if (act && act.dataset.act === "collapse") {
        const c = !el.classList.contains("collapsed");
        el.classList.toggle("collapsed", c);
        act.textContent = c ? "▸" : "▾";
        act.setAttribute("aria-label", `${c ? "Expand" : "Collapse"} note`);
        updateNote(n.id, { collapsed: c }, { now: true });
      }
    });

    // Drag by the header.
    const head = el.querySelector(".sn-head");
    head.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY;
      const left0 = parseFloat(el.style.left) || 0, top0 = parseFloat(el.style.top) || 0;
      el.classList.add("dragging");
      head.setPointerCapture(e.pointerId);
      const mv = (ev) => {
        el.style.left = `${left0 + ev.clientX - sx}px`;
        el.style.top = `${top0 + ev.clientY - sy}px`;
      };
      const up = () => {
        head.removeEventListener("pointermove", mv);
        head.removeEventListener("pointerup", up);
        head.removeEventListener("pointercancel", up);
        el.classList.remove("dragging");
        const r = el.getBoundingClientRect();
        if (Math.abs(r.left - left0) > 1 || Math.abs(r.top - top0) > 1) reanchor(n.id, r.left, r.top);
      };
      head.addEventListener("pointermove", mv);
      head.addEventListener("pointerup", up);
      head.addEventListener("pointercancel", up);
    });
    // Keyboard move: arrows (Shift for 1px steps).
    head.addEventListener("keydown", (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d || e.target !== head) return;
      e.preventDefault();
      const step = e.shiftKey ? 1 : 10;
      const r = el.getBoundingClientRect();
      reanchor(n.id, r.left + d[0] * step, r.top + d[1] * step);
    });
    // Resize from the corner.
    const grip = el.querySelector(".sn-resize");
    grip.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY, w0 = el.offsetWidth, h0 = el.offsetHeight;
      grip.setPointerCapture(e.pointerId);
      const mv = (ev) => {
        el.style.width = `${Math.min(600, Math.max(160, w0 + ev.clientX - sx))}px`;
        el.style.height = `${Math.min(600, Math.max(90, h0 + ev.clientY - sy))}px`;
      };
      const up = () => {
        grip.removeEventListener("pointermove", mv);
        grip.removeEventListener("pointerup", up);
        updateNote(n.id, { w: el.offsetWidth, h: el.offsetHeight }, { now: true });
      };
      grip.addEventListener("pointermove", mv);
      grip.addEventListener("pointerup", up);
    });
    return el;
  }

  // Re-anchor a note whose top-left corner is now at (clientX, clientY).
  function reanchor(id, clientX, clientY) {
    const a = anchorAt(clientX + 1, clientY + 1);
    if (a.anchor) { a.anchor.dx -= 1; a.anchor.dy -= 1; }
    updateNote(id, { anchor: a.anchor, x: a.x - 1, y: a.y - 1 }, { now: true });
    position();
  }

  function renderNotes() {
    const keep = new Set(notes().map((n) => n.id));
    for (const [id, el] of noteEls) if (!keep.has(id)) { el.remove(); noteEls.delete(id); }
    for (const n of notes()) {
      if (!noteEls.has(n.id)) {
        const el = buildNote(n);
        layer.appendChild(el);
        noteEls.set(n.id, el);
      }
    }
    position();
  }

  function addNoteAt(clientX, clientY) {
    const a = anchorAt(clientX, clientY);
    const n = cleanNote({ id: uid(), text: "", color: lastColor, anchor: a.anchor, x: a.x, y: a.y, w: 220, h: 150, created: Date.now() });
    setNotes([...notes(), n]);
    persist();
    renderNotes();
    renderList();
    const el = noteEls.get(n.id);
    if (el) { el.querySelector(".sn-view").hidden = true; const ta = el.querySelector(".sn-edit"); ta.hidden = false; ta.focus(); }
    showToast(a.anchor ? "Note pinned to the element under it" : "Note pinned to this spot on the page");
  }

  function removeNote(id, pk = key) {
    if (pk === key) {
      setNotes(notes().filter((n) => n.id !== id));
      const el = noteEls.get(id);
      if (el) { el.remove(); noteEls.delete(id); }
    } else if (store[pk]) {
      store[pk].notes = store[pk].notes.filter((n) => n.id !== id);
      if (!store[pk].notes.length) delete store[pk];
    }
    persist();
    renderList();
    showToast("Note deleted");
  }

  // ---- Placement mode -------------------------------------------------
  let placing = null;
  let lastColor = "yellow";
  function startPlacing() {
    if (placing) return;
    placing = document.createElement("div");
    placing.className = "sn-place";
    placing.id = "sn-place";
    placing.innerHTML = `<div class="sn-place-hint">Click where the note should go · Enter for the middle of the screen · Esc to cancel</div>`;
    placing.addEventListener("click", (e) => { const x = e.clientX, y = e.clientY; stopPlacing(); addNoteAt(x, y); });
    layer.appendChild(placing);
  }
  function stopPlacing() {
    if (placing) { placing.remove(); placing = null; }
  }
  trackListener(window, "keydown", (e) => {
    if (!placing) return;
    if (e.key === "Escape") { e.preventDefault(); markKeyHandled(e); stopPlacing(); showToast("Placing cancelled", "off"); }
    else if (e.key === "Enter") { e.preventDefault(); stopPlacing(); addNoteAt(Math.round(innerWidth / 2 - 110), Math.round(innerHeight / 2 - 75)); }
  }, true);

  // ---- Drawer ---------------------------------------------------------
  const html = utShell(`
    <div class="ut-card">
      <div class="ut-row">
        <button type="button" class="ut-btn primary grow" id="sn-add">+ Add note</button>
        <select class="ut-select" id="sn-color" aria-label="Colour for new notes" style="width:auto">${COLORS.map(([c]) => `<option value="${c}">${c[0].toUpperCase() + c.slice(1)}</option>`).join("")}</select>
      </div>
      <div class="ut-muted">Notes stick to the element you click on and come back when you open Sticky Notes on this page again. Markdown: <span class="ut-kbd">**bold**</span> <span class="ut-kbd">*italic*</span> <span class="ut-kbd">- list</span> <span class="ut-kbd">[ ] task</span></div>
    </div>
    <div class="ut-card">
      <div class="ut-card-title"><span>On this page</span><span class="ut-badge teal" id="sn-count-page">0</span></div>
      <div class="ut-list" id="sn-page-list"></div>
    </div>
    <div class="ut-card">
      <div class="ut-card-title"><span>All notes</span><span class="ut-badge" id="sn-count-all">0</span></div>
      <input class="ut-input" id="sn-search" type="search" placeholder="Search notes and pages" aria-label="Search all notes">
      <div class="ut-list" id="sn-all-list"></div>
      <button type="button" class="ut-btn small" id="sn-export">Export all as JSON</button>
    </div>
  `, DRAWER_CSS);

  let slotEl = null;
  const snippet = (t) => (t.trim().split("\n").find((l) => l.trim()) || "(empty note)").replace(/[#*_`~[\]]/g, "").slice(0, 90);

  function renderList() {
    if (!slotEl) return;
    const $ = (s) => slotEl.querySelector(s);
    const here = notes();
    $("#sn-count-page").textContent = String(here.length);
    $("#sn-page-list").innerHTML = here.length
      ? here.map((n) => `<div class="ut-item"><span class="sn-swatch" style="background:${colorOf(n.color)[1]}"></span><div class="main"><span class="sn-snip ut-ellipsis">${h(snippet(n.text))}</span><span class="ut-muted">${n.anchor ? "Pinned to an element" : "Pinned to a page position"}</span></div><button type="button" class="ut-btn small" data-show="${h(n.id)}">Show</button><button type="button" class="ut-btn small danger" data-del="${h(n.id)}" data-page="${h(key)}" aria-label="Delete note ${h(snippet(n.text))}">Delete</button></div>`).join("")
      : `<div class="ut-empty">No notes on this page yet.</div>`;
    const q = $("#sn-search").value.trim().toLowerCase();
    const pages = Object.entries(store).filter(([k, v]) => !q || k.toLowerCase().includes(q) || (v.title || "").toLowerCase().includes(q) || v.notes.some((n) => n.text.toLowerCase().includes(q)));
    const total = Object.values(store).reduce((s, v) => s + v.notes.length, 0);
    $("#sn-count-all").textContent = `${total} on ${Object.keys(store).length} page${Object.keys(store).length === 1 ? "" : "s"}`;
    $("#sn-export").disabled = !total;
    $("#sn-all-list").innerHTML = pages.length
      ? pages.map(([k, v]) => {
        const safe = /^https?:\/\//.test(k);
        const label = v.title || k;
        return `<div class="sn-group"><div class="sn-group-head">${safe ? `<a href="${h(k)}" target="_blank" rel="noopener noreferrer" class="ut-ellipsis">${h(label)}</a>` : `<span class="ut-ellipsis">${h(label)}</span>`}<span class="ut-muted ut-ellipsis">${h(k)}${k === key ? " · this page" : ""}</span></div>
          ${v.notes.filter((n) => !q || n.text.toLowerCase().includes(q) || k.toLowerCase().includes(q) || (v.title || "").toLowerCase().includes(q)).map((n) => `<div class="ut-item"><span class="sn-swatch" style="background:${colorOf(n.color)[1]}"></span><div class="main"><span class="sn-snip ut-ellipsis">${h(snippet(n.text))}</span><span class="ut-muted">${h(new Date(n.updated).toLocaleString())}</span></div><button type="button" class="ut-btn small danger" data-del="${h(n.id)}" data-page="${h(k)}" aria-label="Delete note ${h(snippet(n.text))}">Delete</button></div>`).join("")}</div>`;
      }).join("")
      : `<div class="ut-empty">${q ? "No notes match." : "No notes on any page yet."}</div>`;
  }

  openDrawer(toolName("sticky-notes"), "Notes pinned to this page", html, (slot) => {
    slotEl = slot;
    const $ = (s) => slot.querySelector(s);
    $("#sn-add").addEventListener("click", startPlacing);
    $("#sn-color").addEventListener("change", (e) => { lastColor = e.target.value; });
    $("#sn-search").addEventListener("input", renderList);
    slot.addEventListener("click", (e) => {
      const show = e.target.closest("[data-show]"), del = e.target.closest("[data-del]");
      if (show) {
        const n = notes().find((x) => x.id === show.dataset.show);
        if (!n) return;
        const p = docPos(n);
        window.scrollTo({ left: Math.max(0, p.x - innerWidth / 3), top: Math.max(0, p.y - innerHeight / 3), behavior: "instant" });
        position();
        const el = noteEls.get(n.id);
        if (el) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); el.querySelector(".sn-head").focus(); }
      }
      if (del) removeNote(del.dataset.del, del.dataset.page);
    });
    $("#sn-export").addEventListener("click", () => {
      downloadFile(JSON.stringify({ app: "Inspectr Sticky Notes", version: 1, exported: new Date().toISOString(), pages: store }, null, 2), "sticky-notes.json", "application/json");
      showToast("Notes exported");
    });
    renderList();
  });

  // Other tabs may add or delete notes.
  const onChanged = (changes, area) => {
    if (area !== "local" || !changes[KEY] || Date.now() - lastWrite < 600) return;
    store = cleanStore(changes[KEY].newValue);
    for (const [, el] of noteEls) el.remove();
    noteEls.clear();
    renderNotes();
    renderList();
  };
  chrome.storage.onChanged.addListener(onChanged);
  registerCleanup(() => {
    try { chrome.storage.onChanged.removeListener(onChanged); } catch (e) {}
    // Save an edit in progress before the notes go away.
    for (const [id, el] of noteEls) {
      const ta = el.querySelector(".sn-edit");
      if (ta && !ta.hidden) {
        const cur = notes().find((x) => x.id === id);
        if (cur && cur.text !== ta.value) { setNotes(notes().map((x) => (x.id === id ? { ...x, text: ta.value } : x))); persist(); }
      }
    }
    stopPlacing();
  });

  renderNotes();
}
