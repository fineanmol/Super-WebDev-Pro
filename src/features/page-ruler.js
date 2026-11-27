import { state } from '../state.js';
import { openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { isHUDElement } from '../ui/highlight.js';
import { trackListener, markKeyHandled, registerCleanup } from '../core/tool-manager.js';
import { fmtPx, isTypingTarget, formatElementSelector, copyText } from '../utils.js';

// Smart Measure: element box model on hover, redline distances between two
// elements, a free-draw ruler with edge snapping, and draggable guides.
//
// Modes: "element" (default), "distance", "free". In every mode a drag draws
// a free measurement box, so a quick drag always measures.

const COLORS = {
  cross: "rgba(184, 163, 252, 0.4)",
  box: "rgba(110, 231, 168, 0.85)",
  boxFill: "rgba(110, 231, 168, 0.08)",
  el: "rgba(96, 165, 250, 0.95)",
  padding: "rgba(110, 231, 168, 0.28)",
  margin: "rgba(251, 146, 60, 0.28)",
  anchor: "rgba(244, 114, 182, 0.95)",
  red: "#f43f5e",
  guide: "rgba(34, 211, 238, 0.9)",
  snap: "rgba(250, 204, 21, 0.95)",
};
const SNAP_PX = 4;
const HANDLE_PX = 6;

// Elements we measure: skip the HUD, <html>, and the inside of inline SVGs
// (use the outermost <svg> instead).
function measurable(el) {
  if (!el || el.nodeType !== 1 || isHUDElement(el)) return null;
  while (el && el.ownerSVGElement) el = el.ownerSVGElement;
  if (!el || el === document.documentElement) return null;
  return el;
}

// Distances between two rects. Returns redline segments plus a readable
// summary. Separate boxes: the gap on each separated axis. Nested boxes: the
// inset to each side. Overlapping boxes: the overlap on each axis, negative.
export function measureBetween(a, b) {
  const lines = [];
  const parts = [];
  const contains = (o, i) => i.left >= o.left && i.right <= o.right && i.top >= o.top && i.bottom <= o.bottom;
  if (contains(a, b) || contains(b, a)) {
    const outer = contains(a, b) ? a : b;
    const inner = outer === a ? b : a;
    const cx = inner.left + inner.width / 2, cy = inner.top + inner.height / 2;
    const ins = {
      top: inner.top - outer.top, right: outer.right - inner.right,
      bottom: outer.bottom - inner.bottom, left: inner.left - outer.left,
    };
    lines.push({ x1: cx, y1: outer.top, x2: cx, y2: inner.top, v: ins.top });
    lines.push({ x1: inner.right, y1: cy, x2: outer.right, y2: cy, v: ins.right });
    lines.push({ x1: cx, y1: inner.bottom, x2: cx, y2: outer.bottom, v: ins.bottom });
    lines.push({ x1: outer.left, y1: cy, x2: inner.left, y2: cy, v: ins.left });
    for (const side of ["top", "right", "bottom", "left"]) parts.push(`${fmtPx(ins[side])}px ${side}`);
    return { lines, summary: `inset ${parts.join(", ")}` };
  }
  const yMid = (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2;
  const xMid = (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2;
  const hOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const vOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  const ay = a.top + a.height / 2, bx = b.left + b.width / 2;
  if (hOverlap < 0) {
    const [l, r] = a.right <= b.left ? [a, b] : [b, a];
    const y = vOverlap > 0 ? yMid : ay;
    lines.push({ x1: l.right, y1: y, x2: r.left, y2: y, v: r.left - l.right });
    parts.push(`${fmtPx(r.left - l.right)}px gap horizontally`);
  }
  if (vOverlap < 0) {
    const [t, btm] = a.bottom <= b.top ? [a, b] : [b, a];
    const x = hOverlap > 0 ? xMid : bx;
    lines.push({ x1: x, y1: t.bottom, x2: x, y2: btm.top, v: btm.top - t.bottom });
    parts.push(`${fmtPx(btm.top - t.bottom)}px gap vertically`);
  }
  if (hOverlap >= 0 && vOverlap >= 0) {
    const y = yMid, x = xMid;
    lines.push({ x1: Math.max(a.left, b.left), y1: y, x2: Math.min(a.right, b.right), y2: y, v: -hOverlap });
    lines.push({ x1: x, y1: Math.max(a.top, b.top), x2: x, y2: Math.min(a.bottom, b.bottom), v: -vOverlap });
    parts.push(`${fmtPx(-hOverlap)}px horizontally`, `${fmtPx(-vOverlap)}px vertically (overlap)`);
  }
  return { lines, summary: parts.join(", ") };
}

export function setupPageRuler() {
  const canvas = state.rulerCanvas;
  let mode = "element";
  let hoverEl = null;
  let anchorEl = null;
  let altHeld = false;
  let lastX = -100, lastY = -100;
  let drag = null;          // { x0, y0, x1, y1, resize?: {l,r,t,b}, orig }
  let pinned = null;        // { x0, y0, x1, y1 } in viewport coords
  let snapRect = null;
  let guides = [];          // { axis: "h"|"v", pos }
  let guideDrag = null;
  let readout = "Hover an element to see its size and spacing.";
  let raf = 0;

  const html = `
    <div class="audit-card">
      <div class="sdp-seg" role="group" aria-label="Measure mode">
        <button type="button" id="ruler-mode-element" data-mode="element" title="Element box model (E)">Element</button>
        <button type="button" id="ruler-mode-distance" data-mode="distance" title="Distance between two elements (D)">Distance</button>
        <button type="button" id="ruler-mode-free" data-mode="free" title="Free-draw ruler (F)">Free draw</button>
      </div>
      <div class="sdp-muted" id="ruler-help"></div>
    </div>
    <div class="audit-card">
      <div class="audit-card-title">Last measurement</div>
      <div id="ruler-readout" class="sdp-mono" style="font-size:12px; color:var(--accent-emerald); word-break:break-word;" aria-live="polite"></div>
      <div class="sdp-row" style="margin-top:10px;">
        <button type="button" class="hud-btn" id="ruler-copy-btn">Copy</button>
        <button type="button" class="hud-btn" id="ruler-clear-anchor">Clear anchor</button>
        <button type="button" class="hud-btn" id="ruler-clear-guides">Clear guides</button>
      </div>
    </div>
    <div class="audit-card">
      <div class="sdp-muted">
        <b>Shortcuts</b><br>
        E / D / F switch mode · Alt (Element mode) shows distance to the anchor · drag anywhere to measure freely ·
        arrows nudge the drawn box (Shift = 10px) · Shift-drag a box edge to resize · Shift+G drops guides at the cursor (drag them to move) ·
        Esc clears the anchor or box, a second Esc closes the tool. Page links are disabled while measuring.
      </div>
    </div>
  `;

  const HELP = {
    element: "Hover to see the border box (blue), padding (green) and margin (orange). Click locks an anchor; hold Alt to see distances to it.",
    distance: "Click an element to lock it as the anchor, then hover another element to see the gap between them.",
    free: "Drag to draw a measurement box. Edges snap to element edges within 4px.",
  };

  let slotRef = null;
  const syncDrawer = () => {
    if (!slotRef) return;
    slotRef.querySelectorAll(".sdp-seg button").forEach((b) => {
      const on = b.dataset.mode === mode;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const help = slotRef.querySelector("#ruler-help");
    if (help) help.textContent = HELP[mode];
    const ro = slotRef.querySelector("#ruler-readout");
    if (ro && ro.textContent !== readout) ro.textContent = readout;
  };

  const setMode = (m) => {
    mode = m;
    if (m === "free") anchorEl = null;
    syncDrawer();
    schedule();
  };

  openDrawer("Page Ruler", "Smart measure: boxes, distances and guides", html, (slot) => {
    slotRef = slot;
    slot.querySelectorAll(".sdp-seg button").forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
    slot.querySelector("#ruler-copy-btn").onclick = () => copyText(readout, showToast, `Copied: ${readout}`);
    slot.querySelector("#ruler-clear-anchor").onclick = () => { anchorEl = null; pinned = null; schedule(); };
    slot.querySelector("#ruler-clear-guides").onclick = () => { guides = []; schedule(); showToast("Guides cleared"); };
    syncDrawer();
  });

  if (!canvas) return;
  canvas.style.display = "block";
  const ctx = canvas.getContext("2d");
  let dpr = 1;

  const resizeCanvas = () => {
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    schedule();
  };

  // --- drawing helpers ----------------------------------------------------
  const label = (text, x, y, bg = "#121218", fg = "#f7f7fa", border = null) => {
    ctx.setLineDash([]);
    ctx.font = "bold 10px ui-monospace, Menlo, monospace";
    const w = ctx.measureText(text).width + 10;
    const h = 16;
    let lx = Math.round(x - w / 2), ly = Math.round(y - h / 2);
    lx = Math.max(2, Math.min(lx, window.innerWidth - w - 2));
    ly = Math.max(2, Math.min(ly, window.innerHeight - h - 2));
    ctx.fillStyle = bg;
    ctx.fillRect(lx, ly, w, h);
    if (border) { ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.strokeRect(lx + 0.5, ly + 0.5, w - 1, h - 1); }
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, lx + w / 2, ly + h / 2 + 0.5);
  };

  const bandLabel = (text, x, y, size) => {
    if (size < 12) return;
    ctx.font = "bold 9px ui-monospace, Menlo, monospace";
    ctx.fillStyle = "#111";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
  };

  const drawBoxModel = (el, outline) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const px = (v) => Math.max(0, parseFloat(v) || 0);
    const m = { t: px(cs.marginTop), r: px(cs.marginRight), b: px(cs.marginBottom), l: px(cs.marginLeft) };
    const bw = { t: px(cs.borderTopWidth), r: px(cs.borderRightWidth), b: px(cs.borderBottomWidth), l: px(cs.borderLeftWidth) };
    const p = { t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom), l: px(cs.paddingLeft) };

    // Margin band (outside the border box).
    ctx.fillStyle = COLORS.margin;
    ctx.fillRect(r.left - m.l, r.top - m.t, r.width + m.l + m.r, m.t);
    ctx.fillRect(r.left - m.l, r.bottom, r.width + m.l + m.r, m.b);
    ctx.fillRect(r.left - m.l, r.top, m.l, r.height);
    ctx.fillRect(r.right, r.top, m.r, r.height);
    // Padding band (inside the border).
    const il = r.left + bw.l, it = r.top + bw.t;
    const iw = Math.max(0, r.width - bw.l - bw.r), ih = Math.max(0, r.height - bw.t - bw.b);
    ctx.fillStyle = COLORS.padding;
    ctx.fillRect(il, it, iw, p.t);
    ctx.fillRect(il, it + ih - p.b, iw, p.b);
    ctx.fillRect(il, it + p.t, p.l, Math.max(0, ih - p.t - p.b));
    ctx.fillRect(il + iw - p.r, it + p.t, p.r, Math.max(0, ih - p.t - p.b));

    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    bandLabel(fmtPx(m.t), cx, r.top - m.t / 2, m.t);
    bandLabel(fmtPx(m.b), cx, r.bottom + m.b / 2, m.b);
    bandLabel(fmtPx(m.l), r.left - m.l / 2, cy, m.l);
    bandLabel(fmtPx(m.r), r.right + m.r / 2, cy, m.r);
    bandLabel(fmtPx(p.t), cx, it + p.t / 2, p.t);
    bandLabel(fmtPx(p.b), cx, it + ih - p.b / 2, p.b);
    bandLabel(fmtPx(p.l), il + p.l / 2, cy, p.l);
    bandLabel(fmtPx(p.r), il + iw - p.r / 2, cy, p.r);

    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = outline;
    ctx.strokeRect(r.left + 0.5, r.top + 0.5, Math.max(0, r.width - 1), Math.max(0, r.height - 1));
    const dims = `${fmtPx(r.width)} × ${fmtPx(r.height)}`;
    const below = r.bottom + m.b + 12;
    label(dims, cx, below < window.innerHeight - 10 ? below : r.top - m.t - 12, outline === COLORS.anchor ? "#9d174d" : "#1d4ed8");
    return { r, m, p, dims };
  };

  const drawRedlines = (lines) => {
    ctx.strokeStyle = COLORS.red;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    for (const ln of lines) {
      ctx.beginPath();
      ctx.moveTo(ln.x1, ln.y1);
      ctx.lineTo(ln.x2, ln.y2);
      ctx.stroke();
      // End caps
      const horiz = Math.abs(ln.y1 - ln.y2) < Math.abs(ln.x1 - ln.x2);
      ctx.beginPath();
      if (horiz) {
        ctx.moveTo(ln.x1, ln.y1 - 4); ctx.lineTo(ln.x1, ln.y1 + 4);
        ctx.moveTo(ln.x2, ln.y2 - 4); ctx.lineTo(ln.x2, ln.y2 + 4);
      } else {
        ctx.moveTo(ln.x1 - 4, ln.y1); ctx.lineTo(ln.x1 + 4, ln.y1);
        ctx.moveTo(ln.x2 - 4, ln.y2); ctx.lineTo(ln.x2 + 4, ln.y2);
      }
      ctx.stroke();
      label(`${fmtPx(ln.v)}`, (ln.x1 + ln.x2) / 2, (ln.y1 + ln.y2) / 2, COLORS.red, "#fff");
    }
  };

  const drawFreeBox = (b) => {
    const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1);
    const w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
    ctx.setLineDash([]);
    ctx.strokeStyle = COLORS.box;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = COLORS.boxFill;
    ctx.fillRect(x, y, w, h);
    label(`${fmtPx(w)} × ${fmtPx(h)}`, x + w / 2, y + h / 2, "#121218", "#6ee7a8", "rgba(110, 231, 168, 0.4)");
    return `${fmtPx(w)} × ${fmtPx(h)}px box at ${fmtPx(x)}, ${fmtPx(y)}`;
  };

  const drawGuides = () => {
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    for (const g of guides) {
      ctx.strokeStyle = COLORS.guide;
      ctx.beginPath();
      if (g.axis === "h") { ctx.moveTo(0, g.pos + 0.5); ctx.lineTo(window.innerWidth, g.pos + 0.5); }
      else { ctx.moveTo(g.pos + 0.5, 0); ctx.lineTo(g.pos + 0.5, window.innerHeight); }
      ctx.stroke();
      if (g.axis === "h") label(`y ${fmtPx(g.pos)}`, 34, g.pos - 10, "#155e75");
      else label(`x ${fmtPx(g.pos)}`, g.pos + 30, 12, "#155e75");
    }
  };

  const draw = () => {
    raf = 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // Crosshair
    ctx.strokeStyle = COLORS.cross;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, lastY); ctx.lineTo(window.innerWidth, lastY);
    ctx.moveTo(lastX, 0); ctx.lineTo(lastX, window.innerHeight);
    ctx.stroke();

    drawGuides();

    let text = null;
    if (drag) {
      if (snapRect) {
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = COLORS.snap;
        ctx.strokeRect(snapRect.left, snapRect.top, snapRect.width, snapRect.height);
      }
      text = drawFreeBox(drag);
    } else {
      const anchorOk = anchorEl && anchorEl.isConnected;
      if (!anchorOk) anchorEl = null;
      if (mode !== "free") {
        if (anchorEl) drawBoxModel(anchorEl, COLORS.anchor);
        const target = hoverEl && hoverEl.isConnected && hoverEl !== anchorEl ? hoverEl : null;
        if (target) {
          const info = drawBoxModel(target, COLORS.el);
          const showDistance = anchorEl && (mode === "distance" || altHeld);
          if (showDistance) {
            const res = measureBetween(anchorEl.getBoundingClientRect(), info.r);
            drawRedlines(res.lines);
            text = `${formatElementSelector(anchorEl)} → ${formatElementSelector(target)}: ${res.summary}`;
          } else {
            text = `${formatElementSelector(target)}: ${info.dims}px · padding ${fmtPx(info.p.t)} ${fmtPx(info.p.r)} ${fmtPx(info.p.b)} ${fmtPx(info.p.l)} · margin ${fmtPx(info.m.t)} ${fmtPx(info.m.r)} ${fmtPx(info.m.b)} ${fmtPx(info.m.l)}`;
          }
        }
      }
      if (pinned) {
        const t = drawFreeBox(pinned);
        if (!text || mode === "free") text = t;
      }
      if (!drag && mode === "free" && !pinned) {
        label(`X: ${fmtPx(lastX)} Y: ${fmtPx(lastY)}`, lastX + 62, lastY - 15, "rgba(0,0,0,0.75)", "#f7f7fa", "rgba(184, 163, 252, 0.5)");
      }
    }
    if (text) {
      readout = text;
      if (slotRef) {
        const ro = slotRef.querySelector("#ruler-readout");
        if (ro && ro.textContent !== readout) ro.textContent = readout;
      }
    }
  };

  // Synchronous for the first frame of a gesture, batched afterwards.
  function schedule(now = false) {
    if (now) { if (raf) cancelAnimationFrame(raf); draw(); return; }
    if (!raf) raf = requestAnimationFrame(draw);
  }

  // Snap a point to the nearest element edge within SNAP_PX.
  const snapPoint = (x, y) => {
    snapRect = null;
    let el = null;
    try { el = measurable(document.elementFromPoint(x, y)); } catch (e) {}
    if (!el) return { x, y };
    const r = el.getBoundingClientRect();
    let sx = x, sy = y, snapped = false;
    for (const ex of [r.left, r.right]) if (Math.abs(x - ex) <= SNAP_PX) { sx = ex; snapped = true; }
    for (const ey of [r.top, r.bottom]) if (Math.abs(y - ey) <= SNAP_PX) { sy = ey; snapped = true; }
    for (const g of guides) {
      if (g.axis === "v" && Math.abs(x - g.pos) <= SNAP_PX) { sx = g.pos; }
      if (g.axis === "h" && Math.abs(y - g.pos) <= SNAP_PX) { sy = g.pos; }
    }
    if (snapped) snapRect = r;
    return { x: sx, y: sy };
  };

  const guideAt = (x, y) => guides.find((g) => (g.axis === "h" ? Math.abs(y - g.pos) <= 3 : Math.abs(x - g.pos) <= 3));

  const edgesNear = (b, x, y) => {
    const l = Math.min(b.x0, b.x1), r = Math.max(b.x0, b.x1), t = Math.min(b.y0, b.y1), bt = Math.max(b.y0, b.y1);
    const inY = y >= t - HANDLE_PX && y <= bt + HANDLE_PX, inX = x >= l - HANDLE_PX && x <= r + HANDLE_PX;
    const e = {
      l: inY && Math.abs(x - l) <= HANDLE_PX, r: inY && Math.abs(x - r) <= HANDLE_PX,
      t: inX && Math.abs(y - t) <= HANDLE_PX, b: inX && Math.abs(y - bt) <= HANDLE_PX,
    };
    return e.l || e.r || e.t || e.b ? e : null;
  };

  // --- events ------------------------------------------------------------
  resizeCanvas();
  trackListener(window, "resize", resizeCanvas);
  // Locked anchors keep element refs; recompute on any scroll.
  trackListener(document, "scroll", () => schedule(), true);

  trackListener(document, "mousemove", (e) => {
    lastX = e.clientX;
    lastY = e.clientY;
    altHeld = e.altKey;
    if (guideDrag) {
      guideDrag.pos = guideDrag.axis === "h" ? lastY : lastX;
      schedule();
      return;
    }
    if (drag) {
      if (drag.resize) {
        const dx = lastX - drag.startX, dy = lastY - drag.startY;
        const o = drag.orig;
        const l = Math.min(o.x0, o.x1), r = Math.max(o.x0, o.x1), t = Math.min(o.y0, o.y1), b = Math.max(o.y0, o.y1);
        drag.x0 = drag.resize.l ? l + dx : l;
        drag.x1 = drag.resize.r ? r + dx : r;
        drag.y0 = drag.resize.t ? t + dy : t;
        drag.y1 = drag.resize.b ? b + dy : b;
      } else {
        const p = snapPoint(lastX, lastY);
        drag.x1 = p.x;
        drag.y1 = p.y;
      }
      schedule(true);
      return;
    }
    if (!isHUDElement(e.target)) {
      const el = measurable(e.target);
      if (el) hoverEl = el;
    }
    schedule(true);
  }, true);

  trackListener(document, "mousedown", (e) => {
    if (isHUDElement(e.target) || e.button !== 0) return;
    // Measuring must not start a text selection or a native drag.
    e.preventDefault();
    const g = guideAt(e.clientX, e.clientY);
    if (g) { guideDrag = g; return; }
    if (e.shiftKey && pinned) {
      const edges = edgesNear(pinned, e.clientX, e.clientY);
      if (edges) {
        drag = { ...pinned, resize: edges, orig: { ...pinned }, startX: e.clientX, startY: e.clientY, moved: true };
        pinned = null;
        return;
      }
    }
    const p = snapPoint(e.clientX, e.clientY);
    drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, startX: e.clientX, startY: e.clientY, target: measurable(e.target) };
  }, true);

  trackListener(document, "mouseup", (e) => {
    if (guideDrag) { guideDrag = null; schedule(); return; }
    if (!drag) return;
    const d = drag;
    drag = null;
    snapRect = null;
    const moved = d.resize || Math.abs(e.clientX - d.startX) > 2 || Math.abs(e.clientY - d.startY) > 2;
    if (moved) {
      pinned = { x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 };
    } else if (mode !== "free" && d.target) {
      // A plain click locks (or releases) the anchor element.
      anchorEl = anchorEl === d.target ? null : d.target;
      pinned = null;
      if (anchorEl) readout = `Anchor: ${formatElementSelector(anchorEl)}. Hover another element${mode === "element" ? " and hold Alt" : ""} to measure the distance.`;
      syncDrawer();
    } else if (mode === "free") {
      pinned = null;
    }
    schedule(true);
  }, true);

  // While measuring, clicks must not follow links or trigger page buttons.
  trackListener(document, "click", (e) => {
    if (isHUDElement(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  const onKey = (e) => {
    if (e.key === "Alt") { altHeld = e.type === "keydown"; schedule(); return; }
    if (e.type !== "keydown" || isTypingTarget(e)) return;
    if (e.key === "Escape") {
      if (anchorEl || pinned || drag) {
        markKeyHandled(e);
        drag = null;
        anchorEl = null;
        pinned = null;
        schedule();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    if (e.shiftKey && (e.key === "G" || e.key === "g")) {
      e.preventDefault();
      guides.push({ axis: "h", pos: lastY }, { axis: "v", pos: lastX });
      showToast("Guides dropped. Drag to move; Clear guides in the panel.");
      schedule();
      return;
    }
    if (pinned && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      pinned = { x0: pinned.x0 + dx, y0: pinned.y0 + dy, x1: pinned.x1 + dx, y1: pinned.y1 + dy };
      schedule();
      return;
    }
    if (e.altKey || e.shiftKey) return;
    const k = e.key.toLowerCase();
    if (k === "e") setMode("element");
    else if (k === "d") setMode("distance");
    else if (k === "f") setMode("free");
  };
  trackListener(document, "keydown", onKey);
  trackListener(document, "keyup", onKey);

  registerCleanup(() => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    try { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); } catch (e) {}
    slotRef = null;
    hoverEl = anchorEl = null;
  });

  schedule(true);
}
