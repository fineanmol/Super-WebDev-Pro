// Layout Tools: live layout overlays.
//  - Hover any element to see its box model (margin, border, padding,
//    content) with the sizes of each ring.
//  - Flex overlays: every flex container gets an outline, a main-axis arrow
//    and hatched gaps between its items.
//  - Grid overlays: track lines with positive and negative line numbers,
//    hatched gaps and named areas.
//  - The drawer lists every flex and grid container with its key properties;
//    click one to scroll to it, toggle its own overlay, or copy its selector.
// Everything is drawn in the HUD's shadow root; the page is never changed.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup, trackListener } from "../core/tool-manager.js";
import { isTypingTarget, uniqueSelector } from "../utils.js";
import { DEV_CSS, el, isolateKeys, copy, switchButton, tabStrip, toast } from "./dev/ui.js";

const ID = "layout-tools";
const MAX_CONTAINERS = 400;
const COLORS = {
  flex: "#5eead4",
  grid: "#c084fc",
  margin: "rgba(246, 178, 107, 0.5)",
  border: "rgba(253, 224, 71, 0.55)",
  padding: "rgba(110, 231, 168, 0.45)",
  content: "rgba(14, 165, 233, 0.35)",
};

const px = (v) => parseFloat(v) || 0;
const r1 = (n) => Math.round(n * 10) / 10;

function describe(node) {
  let s = node.localName;
  if (node.id) s += `#${node.id}`;
  const cls = Array.from(node.classList || []).filter((c) => !c.startsWith("super-webdev-")).slice(0, 2);
  if (cls.length) s += `.${cls.join(".")}`;
  return s;
}

function isHud(node) {
  return !!node && (node === state.hostEl || (state.hostEl && node.getRootNode && node.getRootNode() === state.shadowRoot));
}

function layoutKind(cs) {
  if (cs.display === "flex" || cs.display === "inline-flex") return "flex";
  if (cs.display === "grid" || cs.display === "inline-grid") return "grid";
  return null;
}

function scanContainers() {
  const out = { flex: [], grid: [] };
  if (!document.body) return out;
  for (const node of document.body.querySelectorAll("*")) {
    if (isHud(node)) continue;
    const cs = getComputedStyle(node);
    const kind = layoutKind(cs);
    if (!kind) continue;
    const r = node.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    out[kind].push(node);
    if (out.flex.length + out.grid.length >= MAX_CONTAINERS) break;
  }
  return out;
}

function flexProps(node) {
  const cs = getComputedStyle(node);
  return [
    ["flex-direction", cs.flexDirection], ["flex-wrap", cs.flexWrap], ["justify-content", cs.justifyContent],
    ["align-items", cs.alignItems], ["align-content", cs.alignContent],
    ["gap", cs.rowGap === cs.columnGap ? cs.columnGap : `${cs.rowGap} ${cs.columnGap}`],
    ["items", String(node.children.length)],
  ];
}

function gridProps(node) {
  const cs = getComputedStyle(node);
  const rows = [
    ["grid-template-columns", cs.gridTemplateColumns], ["grid-template-rows", cs.gridTemplateRows],
    ["gap", cs.rowGap === cs.columnGap ? cs.columnGap : `${cs.rowGap} ${cs.columnGap}`],
    ["grid-auto-flow", cs.gridAutoFlow], ["justify-items", cs.justifyItems], ["align-items", cs.alignItems],
    ["justify-content", cs.justifyContent], ["align-content", cs.alignContent],
  ];
  if (cs.gridTemplateAreas && cs.gridTemplateAreas !== "none") rows.splice(2, 0, ["grid-template-areas", cs.gridTemplateAreas]);
  rows.push(["items", String(node.children.length)]);
  return rows;
}

function trackList(value) {
  if (!value || value === "none") return [];
  // Computed values are resolved px lengths, sometimes with [line names].
  return value.replace(/\[[^\]]*\]/g, " ").trim().split(/\s+/).map(px).filter((n) => Number.isFinite(n));
}

// Start offset and extra spacing from justify/align-content distribution.
function distribute(free, n, mode) {
  if (free <= 0 || n === 0) return { start: 0, extra: 0 };
  if (/center/.test(mode)) return { start: free / 2, extra: 0 };
  if (/(^|\s)(end|flex-end|right|bottom)$/.test(mode)) return { start: free, extra: 0 };
  if (mode === "space-between") return n > 1 ? { start: 0, extra: free / (n - 1) } : { start: 0, extra: 0 };
  if (mode === "space-around") return { start: free / n / 2, extra: free / n };
  if (mode === "space-evenly") return { start: free / (n + 1), extra: free / (n + 1) };
  return { start: 0, extra: 0 };
}

// Edges [start, end] of each track along one axis, in viewport px.
function trackEdges(origin, size, tracks, gap, mode) {
  const total = tracks.reduce((a, b) => a + b, 0) + gap * Math.max(0, tracks.length - 1);
  const { start, extra } = distribute(size - total, tracks.length, mode);
  const edges = [];
  let pos = origin + start;
  tracks.forEach((t, i) => {
    edges.push([pos, pos + t]);
    pos += t + (i < tracks.length - 1 ? gap + extra : 0);
  });
  return edges;
}

function contentBox(node, cs) {
  const r = node.getBoundingClientRect();
  const left = r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft);
  const top = r.top + px(cs.borderTopWidth) + px(cs.paddingTop);
  return {
    left, top,
    width: Math.max(0, node.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight)),
    height: Math.max(0, node.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom)),
  };
}

const hatch = (color) => `repeating-linear-gradient(45deg, ${color} 0 2px, transparent 2px 6px)`;

function box(layer, l, t, w, h, css = "") {
  const d = document.createElement("div");
  d.style.cssText = `position:fixed;left:${l}px;top:${t}px;width:${Math.max(0, w)}px;height:${Math.max(0, h)}px;box-sizing:border-box;pointer-events:none;${css}`;
  layer.appendChild(d);
  return d;
}

function tag(layer, l, t, text, color, dark = "#04221d") {
  const d = box(layer, l, t, 0, 0, "");
  d.style.cssText += `width:auto;height:auto;padding:1px 5px;border-radius:4px;font:700 12px/1.35 ui-monospace,Menlo,monospace;background:${color};color:${dark};white-space:nowrap;`;
  d.textContent = text;
  return d;
}

function drawFlex(layer, node) {
  const cs = getComputedStyle(node);
  const r = node.getBoundingClientRect();
  box(layer, r.left, r.top, r.width, r.height, `border:2px dashed ${COLORS.flex};`);
  const dir = cs.flexDirection;
  const row = dir.startsWith("row");
  const rev = dir.endsWith("reverse");
  const arrow = row ? (rev ? "←" : "→") : (rev ? "↑" : "↓");
  tag(layer, r.left, Math.max(0, r.top - 19), `flex ${arrow}${cs.flexWrap !== "nowrap" ? " wrap" : ""}`, COLORS.flex).className = "lt-flex-tag";
  // Main-axis line through the middle.
  const mid = row ? r.top + r.height / 2 : r.left + r.width / 2;
  if (row) box(layer, r.left + 4, mid - 1, r.width - 8, 2, `background:${COLORS.flex};opacity:.55;`);
  else box(layer, mid - 1, r.top + 4, 2, r.height - 8, `background:${COLORS.flex};opacity:.55;`);
  const head = row ? (rev ? r.left + 4 : r.right - 16) : mid - 6;
  const headTop = row ? mid - 9 : (rev ? r.top + 2 : r.bottom - 20);
  const h = box(layer, row ? head : head, headTop, 14, 18, `color:${COLORS.flex};font:700 14px/18px system-ui;text-align:center;`);
  h.textContent = arrow;
  // Items and the gaps between neighbours on the same line.
  const items = Array.from(node.children).filter((c) => {
    if (isHud(c)) return false;
    const ccs = getComputedStyle(c);
    return ccs.position !== "absolute" && ccs.position !== "fixed" && ccs.display !== "none";
  }).map((c) => ({ c, r: c.getBoundingClientRect() }));
  for (const it of items) box(layer, it.r.left, it.r.top, it.r.width, it.r.height, `border:1px dotted ${COLORS.flex};`);
  const gapMain = row ? px(cs.columnGap) : px(cs.rowGap);
  if (gapMain > 0) {
    const sorted = items.slice().sort((a, b) => (row ? a.r.left - b.r.left : a.r.top - b.r.top));
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i].r, b = sorted[i + 1].r;
      if (row) {
        const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        const g = b.left - a.right;
        // The gap itself is hatched; extra free space (space-between ...) stays clear.
        if (overlap > 0 && g > 0.5) box(layer, a.right, Math.min(a.top, b.top), Math.min(g, gapMain), Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top), `background:${hatch("rgba(94,234,212,0.55)")};`).className = "lt-gap";
      } else {
        const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const g = b.top - a.bottom;
        if (overlap > 0 && g > 0.5) box(layer, Math.min(a.left, b.left), a.bottom, Math.max(a.right, b.right) - Math.min(a.left, b.left), Math.min(g, gapMain), `background:${hatch("rgba(94,234,212,0.55)")};`).className = "lt-gap";
      }
    }
  }
}

function parseAreas(value) {
  if (!value || value === "none") return [];
  const rows = (value.match(/"[^"]*"/g) || []).map((s) => s.slice(1, -1).trim().split(/\s+/));
  const areas = new Map();
  rows.forEach((cells, ri) => cells.forEach((name, ci) => {
    if (!name || /^\.+$/.test(name)) return;
    const a = areas.get(name) || { name, r0: ri, r1: ri, c0: ci, c1: ci };
    a.r0 = Math.min(a.r0, ri); a.r1 = Math.max(a.r1, ri); a.c0 = Math.min(a.c0, ci); a.c1 = Math.max(a.c1, ci);
    areas.set(name, a);
  }));
  return [...areas.values()];
}

function drawGrid(layer, node) {
  const cs = getComputedStyle(node);
  const r = node.getBoundingClientRect();
  const cb = contentBox(node, cs);
  box(layer, r.left, r.top, r.width, r.height, `border:2px dashed ${COLORS.grid};`);
  const cols = trackList(cs.gridTemplateColumns);
  const rows = trackList(cs.gridTemplateRows);
  // Above the column numbers, so the two never overlap.
  tag(layer, r.left, Math.max(0, r.top - 40), `grid ${cols.length}×${rows.length}`, COLORS.grid, "#1e0a2e").className = "lt-grid-tag";
  if (!cols.length || !rows.length) return;
  const cg = px(cs.columnGap), rg = px(cs.rowGap);
  const cx = trackEdges(cb.left, cb.width, cols, cg, cs.justifyContent);
  const ry = trackEdges(cb.top, cb.height, rows, rg, cs.alignContent);
  const top = ry[0][0], bottom = ry[ry.length - 1][1];
  const left = cx[0][0], right = cx[cx.length - 1][1];
  const line = `background:${COLORS.grid};opacity:.8;`;
  // Gaps (hatched), then lines at every track edge.
  if (cg > 0) for (let i = 0; i < cx.length - 1; i++) box(layer, cx[i][1], top, cx[i + 1][0] - cx[i][1], bottom - top, `background:${hatch("rgba(192,132,252,0.45)")};`).className = "lt-gap";
  if (rg > 0) for (let i = 0; i < ry.length - 1; i++) box(layer, left, ry[i][1], right - left, ry[i + 1][0] - ry[i][1], `background:${hatch("rgba(192,132,252,0.45)")};`).className = "lt-gap";
  const xLines = [cx[0][0], ...cx.map((e, i) => (i < cx.length - 1 ? [e[1], cx[i + 1][0]] : [e[1]])).flat()];
  const yLines = [ry[0][0], ...ry.map((e, i) => (i < ry.length - 1 ? [e[1], ry[i + 1][0]] : [e[1]])).flat()];
  for (const x of new Set(xLines.map(r1))) box(layer, x - 0.5, top, 1, bottom - top, line).className = "lt-line";
  for (const y of new Set(yLines.map(r1))) box(layer, left, y - 0.5, right - left, 1, line).className = "lt-line";
  // Line numbers: positive along the top / left, negative along the bottom / right.
  const nC = cols.length + 1, nR = rows.length + 1;
  for (let i = 0; i < nC; i++) {
    const x = i === 0 ? cx[0][0] : cx[i - 1][1];
    tag(layer, x - 6, top - 18, String(i + 1), COLORS.grid, "#1e0a2e").className = "lt-num lt-num-col";
    if (r.height > 120) tag(layer, x - 8, bottom + 2, String(i - nC), "rgba(192,132,252,0.75)", "#1e0a2e").className = "lt-num";
  }
  for (let i = 0; i < nR; i++) {
    const y = i === 0 ? ry[0][0] : ry[i - 1][1];
    tag(layer, left - 22, y - 9, String(i + 1), COLORS.grid, "#1e0a2e").className = "lt-num lt-num-row";
    if (r.width > 160) tag(layer, right + 3, y - 9, String(i - nR), "rgba(192,132,252,0.75)", "#1e0a2e").className = "lt-num";
  }
  // Named areas.
  for (const a of parseAreas(cs.gridTemplateAreas)) {
    if (!cx[a.c1] || !ry[a.r1]) continue;
    const l = cx[a.c0][0], t = ry[a.r0][0];
    const w = cx[a.c1][1] - l, h = ry[a.r1][1] - t;
    const d = box(layer, l, t, w, h, "background:rgba(192,132,252,0.10);display:flex;align-items:center;justify-content:center;");
    d.className = "lt-area";
    const name = document.createElement("span");
    name.style.cssText = "padding:2px 8px;border-radius:6px;background:rgba(30,10,46,0.88);color:#f3e8ff;font:700 12px/1.4 ui-monospace,Menlo,monospace;";
    name.textContent = a.name;
    d.appendChild(name);
  }
}

export function setupLayoutTools() {
  const opts = { box: true, flex: false, grid: false };
  const pinned = new Set(); // containers whose own overlay is on
  let containers = { flex: [], grid: [] };
  let hoverEl = null;
  let flashEl = null;
  let flashTimer = 0;
  let raf = 0;

  const layer = document.createElement("div");
  layer.className = "lt-layer";
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483638;";
  const boxLayer = document.createElement("div");
  boxLayer.className = "lt-box-layer";
  boxLayer.style.cssText = layer.style.cssText;
  state.shadowRoot.append(layer, boxLayer);

  function inView(node) {
    const r = node.getBoundingClientRect();
    return r.bottom > -40 && r.right > -40 && r.top < innerHeight + 40 && r.left < innerWidth + 40 && (r.width || r.height);
  }

  function drawOverlays() {
    raf = 0;
    layer.textContent = "";
    const draw = (node, kind) => {
      if (!node.isConnected || !inView(node)) return;
      try { (kind === "flex" ? drawFlex : drawGrid)(layer, node); } catch (e) {}
    };
    if (opts.flex) containers.flex.forEach((n) => draw(n, "flex"));
    if (opts.grid) containers.grid.forEach((n) => draw(n, "grid"));
    for (const n of pinned) {
      const kind = containers.flex.includes(n) ? "flex" : "grid";
      if ((kind === "flex" && opts.flex) || (kind === "grid" && opts.grid)) continue;
      draw(n, kind);
    }
    if (flashEl && flashEl.isConnected) {
      const r = flashEl.getBoundingClientRect();
      box(layer, r.left - 3, r.top - 3, r.width + 6, r.height + 6, "border:3px solid #fde047;border-radius:4px;box-shadow:0 0 0 9999px rgba(0,0,0,0.25);").className = "lt-flash";
    }
    drawBox();
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(drawOverlays); };

  // ---- Box model on hover ----
  function drawBox() {
    boxLayer.textContent = "";
    if (!opts.box || !hoverEl || !hoverEl.isConnected) return;
    const cs = getComputedStyle(hoverEl);
    const r = hoverEl.getBoundingClientRect();
    const m = { t: px(cs.marginTop), r: px(cs.marginRight), b: px(cs.marginBottom), l: px(cs.marginLeft) };
    const b = { t: px(cs.borderTopWidth), r: px(cs.borderRightWidth), b: px(cs.borderBottomWidth), l: px(cs.borderLeftWidth) };
    const p = { t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom), l: px(cs.paddingLeft) };
    const pos = (v) => Math.max(0, v);
    const ring = (l, t, w, h, e, color, cls) => {
      const d = box(boxLayer, l, t, w, h, `border-style:solid;border-color:${color};border-width:${pos(e.t)}px ${pos(e.r)}px ${pos(e.b)}px ${pos(e.l)}px;`);
      d.className = cls;
      return d;
    };
    ring(r.left - pos(m.l), r.top - pos(m.t), r.width + pos(m.l) + pos(m.r), r.height + pos(m.t) + pos(m.b), m, COLORS.margin, "lt-margin");
    ring(r.left, r.top, r.width, r.height, b, COLORS.border, "lt-border");
    ring(r.left + b.l, r.top + b.t, r.width - b.l - b.r, r.height - b.t - b.b, p, COLORS.padding, "lt-padding");
    const cw = r.width - b.l - b.r - p.l - p.r, ch = r.height - b.t - b.b - p.t - p.b;
    box(boxLayer, r.left + b.l + p.l, r.top + b.t + p.t, cw, ch, `background:${COLORS.content};`).className = "lt-content";
    // Label card.
    const card = document.createElement("div");
    card.className = "lt-card";
    card.style.cssText = "position:fixed;max-width:300px;padding:8px 10px;border-radius:10px;background:rgba(11,17,21,0.96);border:1px solid rgba(94,234,212,0.4);color:#f7f7fa;font:12px/1.5 ui-monospace,Menlo,monospace;box-shadow:0 8px 24px rgba(0,0,0,0.4);";
    const title = document.createElement("div");
    title.style.cssText = "color:#5eead4;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
    title.textContent = `${describe(hoverEl)}  ${r1(r.width)} × ${r1(r.height)}`;
    card.appendChild(title);
    const line = (label, color, e) => {
      const d = document.createElement("div");
      const sw = document.createElement("span");
      sw.style.cssText = `display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${color};vertical-align:-1px;`;
      d.append(sw, `${label} ${[e.t, e.r, e.b, e.l].map(r1).join(" ")}`);
      card.appendChild(d);
    };
    line("margin ", COLORS.margin, m);
    line("border ", COLORS.border, b);
    line("padding", COLORS.padding, p);
    const c = document.createElement("div");
    const sw = document.createElement("span");
    sw.style.cssText = `display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${COLORS.content};vertical-align:-1px;`;
    c.append(sw, `content ${r1(cw)} × ${r1(ch)} · ${cs.display}${cs.boxSizing === "border-box" ? " · border-box" : ""}`);
    card.appendChild(c);
    boxLayer.appendChild(card);
    const cr = card.getBoundingClientRect();
    let top = r.bottom + pos(m.b) + 8;
    if (top + cr.height > innerHeight - 8) top = Math.max(8, r.top - pos(m.t) - cr.height - 8);
    const left = Math.min(Math.max(8, r.left), innerWidth - cr.width - 8);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  trackListener(document, "mousemove", (e) => {
    if (!opts.box) return;
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    if (!t || t.nodeType !== 1 || isHud(t) || isHud(e.target)) {
      if (hoverEl) { hoverEl = null; boxLayer.textContent = ""; }
      return;
    }
    if (t === hoverEl) return;
    hoverEl = t;
    drawBox();
  }, true);
  trackListener(document, "mouseleave", () => { hoverEl = null; boxLayer.textContent = ""; });
  trackListener(window, "scroll", schedule, true);
  trackListener(window, "resize", () => { schedule(); });

  // ---- Drawer ----
  let tab = "flex";
  let listBox, tabsWrap, countFlex, countGrid;
  const switches = {};

  function rescan() {
    containers = scanContainers();
    for (const n of [...pinned]) if (!n.isConnected) pinned.delete(n);
    renderTabs();
    renderList();
    schedule();
  }

  function setOpt(key, on) {
    opts[key] = on;
    if (switches[key]) switches[key].setAttribute("aria-checked", String(on));
    if (key === "box" && !on) { hoverEl = null; boxLayer.textContent = ""; }
    schedule();
  }

  function flash(node) {
    flashEl = node;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flashEl = null; schedule(); }, 1600);
    schedule();
  }

  function renderTabs() {
    const fresh = tabStrip([
      { id: "flex", label: "Flex", count: containers.flex.length },
      { id: "grid", label: "Grid", count: containers.grid.length },
    ], tab, (id) => { tab = id; renderList(); }, "Container type");
    fresh.id = "lt-tabs";
    tabsWrap.replaceWith(fresh);
    tabsWrap = fresh;
  }

  function renderList() {
    listBox.textContent = "";
    const items = containers[tab];
    if (!items.length) {
      listBox.append(el("div", { class: "dv-empty", id: "lt-empty", text: tab === "flex" ? "No flex containers on this page." : "No grid containers on this page." }));
      return;
    }
    items.forEach((node, i) => {
      const props = tab === "flex" ? flexProps(node) : gridProps(node);
      const summary = tab === "flex"
        ? `${props[0][1]}${props[1][1] !== "nowrap" ? " · wrap" : ""} · gap ${props[5][1]}`
        : `${trackList(getComputedStyle(node).gridTemplateColumns).length} cols × ${trackList(getComputedStyle(node).gridTemplateRows).length} rows · gap ${props.find((p) => p[0] === "gap")[1]}`;
      const item = el("div", { class: "dv-item lt-item", "data-index": String(i) });
      const head = el("button", { type: "button", class: "dv-item-head", "aria-expanded": "false", style: "width:auto;flex:1;min-width:0" },
        el("span", { class: "dv-key", style: "max-width:55%", text: describe(node) }),
        el("span", { class: "dv-val", text: summary }));
      const pinSw = switchButton(`Overlay for ${describe(node)}`, pinned.has(node), (on) => {
        if (on) pinned.add(node); else pinned.delete(node);
        schedule();
      });
      pinSw.classList.add("lt-pin");
      const body = el("div", { class: "dv-item-body", hidden: true });
      const table = el("table", { class: "dv-table" }, ...props.map(([k, v]) => el("tr", {}, el("td", { class: "k", text: k }), el("td", { class: "v", text: v }))));
      body.append(table, el("div", { class: "dv-row" },
        el("button", { type: "button", class: "dv-btn small", text: "Scroll to", onclick: () => { node.scrollIntoView({ block: "center", behavior: "instant" }); flash(node); } }),
        el("button", { type: "button", class: "dv-btn small", text: "Copy selector", onclick: () => copy(uniqueSelector(node), "Selector copied") }),
        el("button", { type: "button", class: "dv-btn small", text: "Copy CSS", onclick: () => copy(props.filter(([k]) => k !== "items").map(([k, v]) => `${k}: ${v};`).join("\n"), "CSS copied") })));
      head.addEventListener("click", () => {
        const open = body.hidden;
        body.hidden = !open;
        head.setAttribute("aria-expanded", String(open));
        item.classList.toggle("open", open);
        if (open) { node.scrollIntoView({ block: "nearest", behavior: "instant" }); flash(node); }
      });
      head.addEventListener("mouseenter", () => flash(node));
      item.append(el("div", { class: "dv-row nowrap", style: "padding-right:8px" }, head, pinSw), body);
      listBox.append(item);
    });
  }

  openDrawer(toolName(ID), "Box model, flexbox and grid overlays", `${DEV_CSS}<div class="dv" id="lt-root"></div>`, (slot) => {
    isolateKeys(slot);
    const root = slot.querySelector("#lt-root");
    const row = (key, label, desc, kbd) => {
      const sw = switchButton(label, opts[key], (on) => setOpt(key, on), `lt-opt-${key}`);
      switches[key] = sw;
      return el("div", { class: "dv-row nowrap", style: "gap:10px" }, sw,
        el("div", { class: "dv-grow" }, el("div", { style: "font-weight:600", text: label }), el("div", { class: "dv-muted", text: desc })),
        el("span", { class: "dv-kbd", title: `Press ${kbd}`, text: kbd }));
    };
    const legend = el("div", { class: "dv-row dv-muted", style: "gap:10px" },
      ...[["margin", COLORS.margin], ["border", COLORS.border], ["padding", COLORS.padding], ["content", COLORS.content]].map(([n, c]) =>
        el("span", {}, el("span", { style: `display:inline-block;width:10px;height:10px;border-radius:2px;background:${c};margin-right:4px;vertical-align:-1px` }), n)));
    listBox = el("div", { class: "dv-list", id: "lt-list" });
    tabsWrap = el("div");
    root.append(
      el("div", { class: "dv-card", style: "display:flex;flex-direction:column;gap:10px" },
        row("box", "Box model on hover", "Margin, border, padding and content with sizes", "B"),
        legend,
        el("div", { class: "dv-sep" }),
        row("flex", "Flex overlays", "Outline, main-axis arrow and gaps on every flex container", "F"),
        row("grid", "Grid overlays", "Track lines, line numbers, gaps and named areas", "G")),
      el("div", { class: "dv-row" },
        el("span", { class: "dv-label dv-grow", text: "Containers on this page" }),
        el("button", { type: "button", class: "dv-btn small", id: "lt-rescan", text: "Rescan", onclick: () => { rescan(); toast("Layout rescanned"); } })),
      tabsWrap,
      listBox);
    rescan();
  });

  trackListener(document, "keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTypingTarget(e)) return;
    const key = { b: "box", f: "flex", g: "grid" }[(e.key || "").toLowerCase()];
    if (!key) return;
    e.preventDefault();
    setOpt(key, !opts[key]);
  });

  // Keep overlays in step with layout changes (lazy loading, animations).
  const ticker = setInterval(() => { if (opts.flex || opts.grid || pinned.size) schedule(); }, 700);

  registerCleanup(() => {
    clearInterval(ticker);
    clearTimeout(flashTimer);
    cancelAnimationFrame(raf);
    layer.remove();
    boxLayer.remove();
    pinned.clear();
  });
}
