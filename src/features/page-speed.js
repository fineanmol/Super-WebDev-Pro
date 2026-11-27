// Page Speed: measures the live page with the browser's own performance APIs
// (Navigation/Resource/Paint Timing, LCP, Layout Shift, Event Timing, Long
// Tasks / Long Animation Frames). No external service. Core Web Vitals get
// good / needs improvement / poor badges with Google's thresholds; the LCP
// element and the elements that shifted can be found on the page.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { showToast } from "../ui/toast.js";
import { registerCleanup, trackListener } from "../core/tool-manager.js";
import { showOutlines, hideOutlines } from "../ui/multi-outline.js";
import { escapeHTML, copyText, formatElementSelector } from "../utils.js";
import { SEO_CSS, locateElement, hideHighlight, onActivate, fmtMs, fmtBytes } from "./seo/ui.js";

const TOOL = "page-speed";
const e = escapeHTML;

// [good <=, poor >]
const THRESHOLDS = {
  ttfb: [800, 1800],
  fcp: [1800, 3000],
  lcp: [2500, 4000],
  cls: [0.1, 0.25],
  inp: [200, 500],
  tbt: [200, 600],
};
const RATING_LABEL = { good: "Good", ni: "Needs improvement", poor: "Poor", none: "No data" };
const RATING_CLASS = { good: "seo-good", ni: "seo-warn", poor: "seo-bad", none: "seo-neutral" };

export function rate(metric, v) {
  if (v == null || !Number.isFinite(v)) return "none";
  const [g, p] = THRESHOLDS[metric];
  return v <= g ? "good" : v > p ? "poor" : "ni";
}

function isOurs(node) {
  return !!(node && state.hostEl && (node === state.hostEl || state.hostEl.contains(node)));
}

function typeOf(entry) {
  const t = entry.initiatorType;
  const path = (() => { try { return new URL(entry.name).pathname.toLowerCase(); } catch (x) { return ""; } })();
  if (t === "script" || /\.m?js$/.test(path)) return "Script";
  if (t === "css" || /\.css$/.test(path) || (t === "link" && /\.css/.test(path))) return "CSS";
  if (t === "img" || t === "image" || /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/.test(path)) return "Image";
  if (/\.(woff2?|ttf|otf|eot)$/.test(path)) return "Font";
  if (t === "fetch" || t === "xmlhttprequest" || t === "beacon") return "Fetch/XHR";
  if (t === "video" || t === "audio" || /\.(mp4|webm|mp3|ogg|m3u8)$/.test(path)) return "Media";
  if (t === "iframe" || t === "frame") return "Document";
  return "Other";
}

function domStats() {
  let count = 0, maxDepth = 0, maxChildren = 0, widest = null, deepest = null;
  const walk = (el, depth) => {
    if (isOurs(el)) return;
    count++;
    if (depth > maxDepth) { maxDepth = depth; deepest = el; }
    const n = el.childElementCount;
    if (n > maxChildren) { maxChildren = n; widest = el; }
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) walk(c, depth + 1);
  };
  if (document.documentElement) walk(document.documentElement, 1);
  return { count, maxDepth, maxChildren, widest, deepest };
}

function resourceStats() {
  const entries = performance.getEntriesByType("resource");
  const nav = performance.getEntriesByType("navigation")[0];
  const byType = new Map();
  let transfer = 0, hidden = 0;
  const all = [];
  const push = (entry, type) => {
    const size = entry.transferSize || 0;
    const body = entry.encodedBodySize || 0;
    const sizeKnown = size > 0 || body > 0;
    const cached = entry.transferSize === 0 && body > 0;
    if (!sizeKnown) hidden++;
    const bytes = size || body;
    transfer += size;
    const rec = byType.get(type) || { type, count: 0, bytes: 0 };
    rec.count++;
    rec.bytes += bytes;
    byType.set(type, rec);
    all.push({ name: entry.name, type, bytes, sizeKnown, cached, duration: entry.duration, renderBlocking: entry.renderBlockingStatus === "blocking" });
  };
  if (nav) push(nav, "Document");
  for (const r of entries) push(r, typeOf(r));
  const largest = all.filter((r) => r.bytes > 0).sort((a, b) => b.bytes - a.bytes).slice(0, 10);
  const slowest = all.slice().sort((a, b) => b.duration - a.duration).slice(0, 5);
  return {
    count: all.length,
    transfer,
    hidden,
    byType: Array.from(byType.values()).sort((a, b) => b.bytes - a.bytes),
    largest,
    slowest,
    blocking: all.filter((r) => r.renderBlocking).length,
    bufferFull: entries.length >= 250 && entries.length % 250 === 0,
  };
}

export function setupPageSpeed() {
  const m = {
    lcp: null, lcpEl: null, lcpUrl: "", lcpSize: 0,
    shifts: [], // { value, time, sources: [{ node }] }
    events: [], // { id, duration, name, target }
    longTasks: [], loafs: [],
  };
  const observers = [];
  let alive = true;
  let renderTimer = 0;
  let outlineShifts = false;
  let raf = 0;

  const observe = (type, fn, extra = {}) => {
    try {
      if (PerformanceObserver.supportedEntryTypes && !PerformanceObserver.supportedEntryTypes.includes(type)) return false;
      const po = new PerformanceObserver((list) => { fn(list.getEntries()); scheduleRender(); });
      po.observe({ type, buffered: true, ...extra });
      observers.push(po);
      return true;
    } catch (x) { return false; }
  };

  const support = {};
  support.lcp = observe("largest-contentful-paint", (list) => {
    for (const en of list) {
      m.lcp = en.startTime;
      m.lcpEl = en.element || null;
      m.lcpUrl = en.url || "";
      m.lcpSize = en.size || 0;
    }
  });
  support.cls = observe("layout-shift", (list) => {
    for (const en of list) {
      if (en.hadRecentInput) continue;
      m.shifts.push({ value: en.value, time: en.startTime, sources: (en.sources || []).map((s) => ({ node: s.node || null })) });
    }
  });
  support.inp = observe("event", (list) => {
    for (const en of list) {
      // Skip clicks on the HUD itself (its events report the host, or no
      // target at all, from inside the shadow root).
      if (!en.interactionId || !en.target || isOurs(en.target)) continue;
      m.events.push({ id: en.interactionId, duration: en.duration, name: en.name, target: en.target || null, time: en.startTime });
    }
  }, { durationThreshold: 16 });
  observe("first-input", (list) => {
    for (const en of list) if (en.target && !isOurs(en.target)) m.events.push({ id: en.interactionId || -1, duration: en.duration, name: en.name, target: en.target || null, time: en.startTime });
  });
  support.longtask = observe("longtask", (list) => { for (const en of list) m.longTasks.push({ start: en.startTime, duration: en.duration }); });
  observe("long-animation-frame", (list) => {
    for (const en of list) m.loafs.push({ start: en.startTime, duration: en.duration, blocking: en.blockingDuration || 0, scripts: (en.scripts || []).slice(0, 3).map((s) => s.sourceURL || s.invoker || "") });
  });

  function scheduleRender() {
    if (renderTimer || !alive) return;
    renderTimer = setTimeout(() => { renderTimer = 0; if (alive) render(); }, 250);
  }

  registerCleanup(() => {
    alive = false;
    clearTimeout(renderTimer);
    if (raf) cancelAnimationFrame(raf);
    for (const po of observers) { try { po.disconnect(); } catch (x) {} }
    hideOutlines();
    hideHighlight();
  });

  // CLS: the largest session window (gaps < 1 s, windows <= 5 s).
  const clsInfo = () => {
    let best = 0, cur = 0, start = 0, prev = 0;
    let bestShifts = [], curShifts = [];
    for (const s of m.shifts.slice().sort((a, b) => a.time - b.time)) {
      if (curShifts.length && (s.time - prev > 1000 || s.time - start > 5000)) { cur = 0; curShifts = []; }
      if (!curShifts.length) start = s.time;
      cur += s.value;
      curShifts.push(s);
      prev = s.time;
      if (cur > best) { best = cur; bestShifts = curShifts.slice(); }
    }
    // Elements that moved, summed over all shifts.
    const byNode = new Map();
    for (const s of m.shifts) {
      const share = s.value / Math.max(1, s.sources.length);
      for (const src of s.sources) {
        if (!src.node || src.node.nodeType !== 1 || isOurs(src.node)) continue;
        byNode.set(src.node, (byNode.get(src.node) || 0) + share);
      }
    }
    const elements = Array.from(byNode.entries()).map(([el, v]) => ({ el, value: v })).sort((a, b) => b.value - a.value).slice(0, 15);
    return { value: m.shifts.length ? best : (support.cls ? 0 : null), count: m.shifts.length, windowCount: bestShifts.length, elements };
  };

  // INP: the worst interaction (98th percentile once there are 50+).
  const inpInfo = () => {
    const byId = new Map();
    for (const ev of m.events) {
      const cur = byId.get(ev.id);
      if (!cur || ev.duration > cur.duration) byId.set(ev.id, ev);
    }
    const list = Array.from(byId.values()).sort((a, b) => b.duration - a.duration);
    if (!list.length) return { value: null, count: 0, worst: null };
    const idx = Math.min(list.length - 1, Math.floor(list.length / 50));
    return { value: list[idx].duration, count: list.length, worst: list[idx] };
  };

  const timings = () => {
    const nav = performance.getEntriesByType("navigation")[0];
    const fcpEntry = performance.getEntriesByName("first-contentful-paint")[0];
    const act = nav && nav.activationStart ? nav.activationStart : 0;
    return {
      ttfb: nav ? Math.max(0, nav.responseStart - act) : null,
      fcp: fcpEntry ? Math.max(0, fcpEntry.startTime - act) : null,
      dcl: nav ? nav.domContentLoadedEventEnd : null,
      load: nav && nav.loadEventEnd ? nav.loadEventEnd : null,
      dns: nav ? nav.domainLookupEnd - nav.domainLookupStart : null,
      connect: nav ? nav.connectEnd - nav.connectStart : null,
      server: nav ? nav.responseStart - nav.requestStart : null,
      download: nav ? nav.responseEnd - nav.responseStart : null,
      protocol: nav ? nav.nextHopProtocol : "",
      type: nav ? nav.type : "",
    };
  };

  const longTaskInfo = (fcp) => {
    const tasks = m.longTasks.length ? m.longTasks : m.loafs.map((l) => ({ start: l.start, duration: l.duration }));
    let tbt = 0;
    for (const t of tasks) if (fcp == null || t.start >= fcp) tbt += Math.max(0, t.duration - 50);
    const longest = tasks.reduce((mx, t) => Math.max(mx, t.duration), 0);
    return { count: tasks.length, tbt, longest, source: m.longTasks.length ? "long tasks" : m.loafs.length ? "long animation frames" : "" };
  };

  let snapshot = null;
  const metricCard = (key, label, value, display, sub) => {
    const r = key && THRESHOLDS[key] ? rate(key, value) : "none";
    return `<div class="seo-item ps-metric" data-metric="${key}" data-rating="${r}">
      <div class="seo-row tight" style="justify-content:space-between; flex-wrap:nowrap;">
        <b style="font-size:12px;">${label}</b>
        <span class="seo-badge ${RATING_CLASS[r]}">${RATING_LABEL[r]}</span>
      </div>
      <div style="font-size:20px; font-weight:700; line-height:1.2;" class="ps-value">${display}</div>
      ${sub ? `<div class="seo-muted">${sub}</div>` : ""}
    </div>`;
  };

  const html = `${SEO_CSS}
    <div class="seo-wrap" id="ps-root">
      <div class="seo-row" style="justify-content:space-between;">
        <span class="seo-muted" id="ps-note">Live: interact with the page to measure INP.</span>
        <button class="seo-btn" id="ps-copy" title="Copy a text report">Copy report</button>
      </div>
      <div class="seo-list" id="ps-vitals" aria-live="polite"></div>
      <div class="seo-card" id="ps-lcp"></div>
      <div class="seo-card" id="ps-cls"></div>
      <div class="seo-card" id="ps-timing"></div>
      <div class="seo-card" id="ps-res"></div>
      <div class="seo-card" id="ps-dom"></div>
      <div class="seo-muted">Measured in this tab with your device and network. Field data from real users can differ; thresholds follow Core Web Vitals (75th percentile targets).</div>
    </div>`;

  let slotRef = null;
  function render() {
    const slot = slotRef;
    if (!slot) return;
    const $ = (s) => slot.querySelector(s);
    const t = timings();
    const cls = clsInfo();
    const inp = inpInfo();
    const lt = longTaskInfo(t.fcp);
    const res = resourceStats();
    const dom = snapshot ? snapshot.dom : (snapshot = { dom: domStats() }).dom;
    snapshot.data = { t, cls, inp, lt, res, dom };

    $("#ps-vitals").innerHTML = [
      metricCard("lcp", "Largest Contentful Paint", m.lcp, m.lcp != null ? fmtMs(m.lcp) : "–", m.lcp != null ? "" : support.lcp ? "Waiting for a paint" : "Not supported here"),
      metricCard("cls", "Cumulative Layout Shift", cls.value, cls.value != null ? cls.value.toFixed(3) : "–", `${cls.count} shift${cls.count === 1 ? "" : "s"} recorded`),
      metricCard("inp", "Interaction to Next Paint", inp.value, inp.value != null ? fmtMs(inp.value) : "–", inp.count ? `${inp.count} interaction${inp.count === 1 ? "" : "s"}${inp.worst ? ` · worst: ${e(inp.worst.name)}` : ""}` : "Click, tap or type on the page to measure"),
      metricCard("fcp", "First Contentful Paint", t.fcp, fmtMs(t.fcp), ""),
      metricCard("ttfb", "Time to First Byte", t.ttfb, fmtMs(t.ttfb), t.server != null ? `server ${fmtMs(t.server)} · dns ${fmtMs(t.dns)} · connect ${fmtMs(t.connect)}` : ""),
      metricCard("tbt", "Total Blocking Time", lt.count || support.longtask ? lt.tbt : null, fmtMs(lt.tbt), `${lt.count} long task${lt.count === 1 ? "" : "s"}${lt.longest ? ` · longest ${fmtMs(lt.longest)}` : ""}`),
    ].join("");

    // LCP element
    const lcpEl = m.lcpEl && m.lcpEl.isConnected ? m.lcpEl : null;
    $("#ps-lcp").innerHTML = `<h4>LCP element</h4>${lcpEl
      ? `<div class="seo-item" role="button" tabindex="0" id="ps-lcp-el">
           <span class="seo-mono seo-break">${e(formatElementSelector(lcpEl))}</span>
           ${m.lcpUrl ? `<span class="seo-muted seo-break">${e(m.lcpUrl)}</span>` : ""}
           <span class="seo-muted">${Math.round(m.lcpSize)} px² rendered · click to find it</span>
         </div>`
      : `<div class="seo-empty">${m.lcp != null ? "The LCP element has since been removed from the page." : "No LCP candidate yet."}</div>`}`;
    if (lcpEl) onActivate($("#ps-lcp-el"), () => locateElement(lcpEl, "#5eead4", "LCP"));

    // CLS elements
    $("#ps-cls").innerHTML = `<h4>Layout shifts <span class="seo-badge ${RATING_CLASS[rate("cls", cls.value)]}">${cls.value != null ? cls.value.toFixed(3) : "–"}</span></h4>
      ${cls.elements.length ? `<label class="seo-check" style="margin-bottom:6px;"><input type="checkbox" id="ps-outline" ${outlineShifts ? "checked" : ""}> Outline shifting elements</label>
        <div class="seo-list">${cls.elements.map((x, i) => `<div class="seo-item ps-shift" role="button" tabindex="0" data-i="${i}">
          <div class="seo-row tight" style="justify-content:space-between; flex-wrap:nowrap;"><span class="seo-mono seo-break">${e(formatElementSelector(x.el))}</span><span class="seo-badge seo-neutral">${x.value.toFixed(3)}</span></div>
          ${x.el.isConnected ? "" : `<span class="seo-muted">removed from the page</span>`}</div>`).join("")}</div>`
        : `<div class="seo-empty">${cls.count ? "Shifts were recorded but their elements are gone." : "No unexpected layout shifts so far."}</div>`}`;
    const outline = $("#ps-outline");
    if (outline) outline.onchange = (ev) => { outlineShifts = ev.target.checked; drawOutlines(); };
    slot.querySelectorAll(".ps-shift").forEach((row) => {
      const x = cls.elements[+row.dataset.i];
      onActivate(row, () => { if (!locateElement(x.el, "#facc15", `shift ${x.value.toFixed(3)}`)) showToast("That element is no longer on the page", "error"); });
    });

    $("#ps-timing").innerHTML = `<h4>Load timeline</h4><dl class="seo-kv">
      <dt>DOM ready</dt><dd>${fmtMs(t.dcl)}</dd>
      <dt>Load event</dt><dd>${t.load ? fmtMs(t.load) : "still loading"}</dd>
      <dt>HTML download</dt><dd>${fmtMs(t.download)}</dd>
      <dt>Protocol</dt><dd>${e(t.protocol || "–")}</dd>
      <dt>Navigation</dt><dd>${e(t.type || "–")}</dd>
      ${lt.source ? `<dt>Blocking from</dt><dd>${e(lt.source)}</dd>` : ""}
    </dl>`;

    const maxBytes = Math.max(1, ...res.byType.map((r) => r.bytes));
    $("#ps-res").innerHTML = `<h4>Requests <span class="seo-badge seo-neutral" id="ps-req-count">${res.count}</span><span class="seo-muted" style="font-weight:400;">${fmtBytes(res.transfer)} transferred</span></h4>
      <div class="seo-list">${res.byType.map((r) => `<div class="ps-type" data-type="${e(r.type)}">
        <div class="seo-row tight" style="justify-content:space-between;"><span>${e(r.type)} <span class="seo-muted">×${r.count}</span></span><span class="seo-muted">${fmtBytes(r.bytes)}</span></div>
        <div class="seo-progress" aria-hidden="true"><div style="width:${Math.max(2, Math.round((r.bytes / maxBytes) * 100))}%;"></div></div></div>`).join("")}</div>
      ${res.hidden ? `<div class="seo-muted" style="margin-top:6px;">${res.hidden} cross-origin request${res.hidden === 1 ? "" : "s"} hide their size (no Timing-Allow-Origin header).</div>` : ""}
      ${res.blocking ? `<div class="seo-muted">${res.blocking} render-blocking request${res.blocking === 1 ? "" : "s"}.</div>` : ""}
      ${res.bufferFull ? `<div class="seo-muted">The browser's timing buffer is full; later requests are not listed.</div>` : ""}
      ${res.largest.length ? `<h4 style="margin-top:10px;">Largest resources</h4><ol class="seo-list" style="padding:0; margin:0;">${res.largest.map((r) => `<li class="seo-item" style="list-style:none;">
        <div class="seo-row tight" style="justify-content:space-between; flex-wrap:nowrap;"><span class="seo-badge seo-neutral">${e(r.type)}</span><b>${fmtBytes(r.bytes)}</b></div>
        <span class="seo-mono seo-break">${e(r.name.length > 160 ? r.name.slice(0, 157) + "…" : r.name)}</span>
        <span class="seo-muted">${fmtMs(r.duration)}${r.renderBlocking ? " · render-blocking" : ""}${r.cached ? " · from cache" : ""}</span></li>`).join("")}</ol>` : ""}`;

    const domRating = dom.count > 1400 ? "poor" : dom.count > 800 ? "ni" : "good";
    $("#ps-dom").innerHTML = `<h4>DOM size <span class="seo-badge ${RATING_CLASS[domRating]}" id="ps-dom-count">${dom.count} elements</span></h4>
      <dl class="seo-kv"><dt>Deepest nesting</dt><dd>${dom.maxDepth} levels</dd><dt>Most children</dt><dd>${dom.maxChildren}${dom.widest ? ` in <span class="seo-mono">${e(formatElementSelector(dom.widest))}</span>` : ""}</dd></dl>
      <div class="seo-muted" style="margin-top:4px;">Over ~1,400 elements slows style, layout and memory.</div>`;

    drawOutlines();
  }

  function drawOutlines() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (!alive || !outlineShifts || !snapshot || !snapshot.data) { hideOutlines(); return; }
    const items = snapshot.data.cls.elements.filter((x) => x.el.isConnected).map((x, i) => ({ el: x.el, color: "#facc15", label: String(i + 1) }));
    if (items.length) showOutlines(items, { numbered: true });
    else hideOutlines();
  }
  const onScroll = () => { if (outlineShifts && !raf) raf = requestAnimationFrame(() => { raf = 0; drawOutlines(); }); };
  trackListener(window, "scroll", onScroll, true);
  trackListener(window, "resize", onScroll);

  const report = () => {
    const d = snapshot && snapshot.data;
    if (!d) return "";
    const line = (label, key, v, shown) => `${label}: ${shown} (${RATING_LABEL[rate(key, v)]})`;
    return [
      `Page Speed report: ${location.href}`,
      `Measured ${new Date().toISOString()}`,
      line("LCP", "lcp", m.lcp, fmtMs(m.lcp)),
      line("CLS", "cls", d.cls.value, d.cls.value != null ? d.cls.value.toFixed(3) : "–"),
      line("INP", "inp", d.inp.value, d.inp.value != null ? fmtMs(d.inp.value) : "no interactions"),
      line("FCP", "fcp", d.t.fcp, fmtMs(d.t.fcp)),
      line("TTFB", "ttfb", d.t.ttfb, fmtMs(d.t.ttfb)),
      line("TBT", "tbt", d.lt.tbt, fmtMs(d.lt.tbt)),
      `LCP element: ${m.lcpEl ? formatElementSelector(m.lcpEl) : "–"}`,
      `Requests: ${d.res.count}, ${fmtBytes(d.res.transfer)} transferred`,
      ...d.res.byType.map((r) => `  ${r.type}: ${r.count} (${fmtBytes(r.bytes)})`),
      `DOM: ${d.dom.count} elements, depth ${d.dom.maxDepth}`,
    ].join("\n");
  };

  openDrawer(toolName(TOOL), "Core Web Vitals and load timings", html, (slot) => {
    slotRef = slot;
    slot.querySelector("#ps-copy").onclick = () => copyText(report(), showToast, "Copied speed report");
    render();
  });
}
