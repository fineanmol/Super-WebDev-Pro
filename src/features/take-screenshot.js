import { state } from '../state.js';
import { openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, isHUDElement } from '../ui/highlight.js';
import { trackListener, registerCleanup, markKeyHandled } from '../core/tool-manager.js';
import { getSetting } from '../settings-store.js';
import { formatElementSelector } from '../utils.js';

// Screenshot tool: visible area, full page (scroll and stitch), a single
// element, or a dragged region. All captures go through the background's
// captureVisibleTab, so no extra permission is needed.

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Chrome limits captureVisibleTab to about 2 calls per second.
const CAPTURE_INTERVAL = 550;
const MAX_CANVAS_HEIGHT = 16384;
const MAX_FRAMES = 40;
let lastCaptureAt = 0;
let busy = false;

function dataUrlToBlob(dataUrl) {
  const [head, body] = dataUrl.split(",");
  const mime = (/data:([^;]+)/.exec(head) || [])[1] || "image/png";
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode failed"));
    img.src = src;
  });
}

// Re-encodes a PNG data URL as JPEG/WebP (white matte for JPEG).
async function convertFormat(pngDataUrl, format, quality = 0.92) {
  if (format !== "jpeg" && format !== "webp") return pngDataUrl;
  try {
    const img = await loadImage(pngDataUrl);
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext("2d");
    if (format === "jpeg") {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
    }
    g.drawImage(img, 0, 0);
    return c.toDataURL(`image/${format}`, quality);
  } catch (e) {
    return pngDataUrl;
  }
}

function extensionFor(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp)/.exec(dataUrl);
  return m ? (m[1] === "jpeg" ? "jpg" : m[1]) : "png";
}

// <hostname>-<yyyyMMdd-HHmmss>[-partN].<ext>
export function screenshotFilename(dataUrl, suffix = "") {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const host = (location.hostname || "page").replace(/[^a-z0-9.-]/gi, "_");
  return `${host}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${suffix}.${extensionFor(dataUrl)}`;
}

function downloadScreenshot(dataUrl, suffix = "") {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ action: "downloadFile", url: dataUrl, filename: screenshotFilename(dataUrl, suffix) }, (res) => {
      if (chrome.runtime.lastError || !res || res.error) {
        showToast("Download failed: " + ((res && res.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || "unknown error"));
        resolve(false);
      } else {
        showToast("Screenshot saved to Downloads");
        resolve(true);
      }
    });
  });
}

async function copyScreenshot(dataUrl) {
  try {
    // The async clipboard only accepts PNG images.
    const png = dataUrl.startsWith("data:image/png") ? dataUrl : await convertFormat(dataUrl, "png");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": dataUrlToBlob(png) })]);
    showToast("Screenshot copied to clipboard");
  } catch (e) {
    showToast("Clipboard access was blocked on this page");
  }
}

function captureMessage() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ action: "takeScreenshot" }, (res) => {
      resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : (res || { error: "no response" }));
    });
  });
}

// One throttled capture of the current viewport. The HUD must already be
// hidden by the caller.
async function rawCapture() {
  const since = Date.now() - lastCaptureAt;
  if (since < CAPTURE_INTERVAL) await wait(CAPTURE_INTERVAL - since);
  await nextFrame();
  await nextFrame();
  lastCaptureAt = Date.now();
  let res = await captureMessage();
  if (res && res.error && /MAX_CAPTURE|quota|per second/i.test(res.error)) {
    await wait(CAPTURE_INTERVAL + 200);
    lastCaptureAt = Date.now();
    res = await captureMessage();
  }
  if (!res || !res.screenshotUrl) throw new Error((res && res.error) || "Capture failed");
  return res.screenshotUrl;
}

function hideHud() {
  const host = state.hostEl;
  const prev = host ? host.style.display : "";
  if (host) host.style.display = "none";
  return () => { if (host) host.style.display = prev; };
}

// Captures the visible tab with the toolbar hidden.
async function captureViewport() {
  const restore = hideHud();
  try {
    return await rawCapture();
  } finally {
    restore();
  }
}

function failToast(err) {
  const reason = String((err && err.message) || err || "");
  showToast(/permission|activeTab|all_urls/i.test(reason)
    ? "Capture blocked: click the extension icon on this tab once, then try again."
    : /viewing|active/i.test(reason)
      ? "Switch to this tab to take a screenshot."
      : "Screenshot capture failed on this tab!");
}

// Crops a viewport capture to a viewport-space rect.
async function cropCapture(dataUrl, rect) {
  const img = await loadImage(dataUrl);
  const k = img.naturalWidth / window.innerWidth;
  const sx = Math.max(0, Math.round(rect.left * k));
  const sy = Math.max(0, Math.round(rect.top * k));
  const sw = Math.min(img.naturalWidth - sx, Math.round(rect.width * k));
  const sh = Math.min(img.naturalHeight - sy, Math.round(rect.height * k));
  if (sw <= 0 || sh <= 0) throw new Error("Nothing to capture in that area");
  const c = document.createElement("canvas");
  c.width = sw;
  c.height = sh;
  c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return c.toDataURL("image/png");
}

// --- full page ----------------------------------------------------------

// Elements that would repeat in every frame (fixed headers, sticky bars).
function findFixedElements() {
  const out = [];
  const root = document.body || document.documentElement;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  let n = 0;
  while (walker.nextNode() && n < 20000) {
    n++;
    const el = walker.currentNode;
    if (isHUDElement(el)) continue;
    const pos = getComputedStyle(el).position;
    if (pos === "fixed" || pos === "sticky") out.push(el);
  }
  return out;
}

function setImportant(el, prop, value, saved) {
  saved.push({ el, prop, value: el.style.getPropertyValue(prop), priority: el.style.getPropertyPriority(prop) });
  el.style.setProperty(prop, value, "important");
}
function restoreStyles(saved) {
  for (let i = saved.length - 1; i >= 0; i--) {
    const s = saved[i];
    if (s.value) s.el.style.setProperty(s.prop, s.value, s.priority);
    else s.el.style.removeProperty(s.prop);
  }
}

// The thing that scrolls: the document, or (for apps that lock <html> and
// scroll an inner container) the largest scrollable element.
function findScroller() {
  const se = document.scrollingElement || document.documentElement;
  if (se.scrollHeight > window.innerHeight + 1) return { el: se, isDoc: true };
  let best = null, bestArea = 0;
  const all = document.querySelectorAll("body *");
  for (let i = 0; i < all.length && i < 20000; i++) {
    const el = all[i];
    if (el.scrollHeight <= el.clientHeight + 1 || el.clientHeight < 100) continue;
    const oy = getComputedStyle(el).overflowY;
    if (oy !== "auto" && oy !== "scroll" && oy !== "overlay") continue;
    const area = el.clientWidth * el.clientHeight;
    if (area > bestArea) { best = el; bestArea = area; }
  }
  return best ? { el: best, isDoc: false } : null;
}

// Scrolls through [top, bottom) of the scroller, captures each step and
// stitches the frames. Returns an array of PNG data URLs (more than one when
// the result is taller than Chrome's canvas limit).
async function captureScrolling(scroller, rangeTop, rangeBottom, onProgress, cropX = null) {
  const se = scroller.el;
  const isDoc = scroller.isDoc;
  const getTop = () => (isDoc ? window.scrollY : se.scrollTop);
  const setTop = (y) => { if (isDoc) window.scrollTo(window.scrollX, y); else se.scrollTop = y; };
  const viewRect = () => {
    if (isDoc) return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    const r = se.getBoundingClientRect();
    return { left: r.left + se.clientLeft, top: r.top + se.clientTop, width: se.clientWidth, height: se.clientHeight };
  };
  const origX = window.scrollX, origY = window.scrollY, origInner = isDoc ? 0 : se.scrollTop;
  const saved = [];
  const restoreHud = hideHud();
  setImportant(document.documentElement, "scroll-behavior", "auto", saved);
  if (document.body) setImportant(document.body, "scroll-behavior", "auto", saved);
  if (!isDoc) setImportant(se, "scroll-behavior", "auto", saved);
  const fixed = findFixedElements();
  const frames = [];
  try {
    let y = rangeTop;
    let k = 1;
    for (let i = 0; i < MAX_FRAMES; i++) {
      const vr = viewRect();
      const totalH = Math.min(rangeBottom, isDoc ? (document.scrollingElement || document.documentElement).scrollHeight : se.scrollHeight);
      setTop(y);
      await nextFrame();
      const actual = getTop();
      const url = await rawCapture();
      const img = await loadImage(url);
      k = img.naturalWidth / window.innerWidth;
      frames.push({ img, scrollTop: actual, vr });
      if (i === 0) for (const el of fixed) setImportant(el, "visibility", "hidden", saved);
      if (onProgress) onProgress(Math.min(1, (actual + vr.height - rangeTop) / Math.max(1, totalH - rangeTop)), i + 1);
      if (actual + vr.height >= totalH - 1) break;
      const nextY = actual + vr.height;
      if (nextY <= actual) break;
      y = nextY;
      if (i === MAX_FRAMES - 1) showToast(`Stopped after ${MAX_FRAMES} frames (very long page)`);
    }
    // Stitch.
    const last = frames[frames.length - 1];
    const vr0 = frames[0].vr;
    const contentBottom = Math.min(rangeBottom, last.scrollTop + last.vr.height);
    const cssHeight = Math.max(1, contentBottom - rangeTop);
    const left = cropX ? cropX.left : vr0.left;
    const width = cropX ? cropX.width : vr0.width;
    const pxW = Math.max(1, Math.round(width * k));
    const pxH = Math.round(cssHeight * k);
    const parts = Math.max(1, Math.ceil(pxH / MAX_CANVAS_HEIGHT));
    const out = [];
    for (let p = 0; p < parts; p++) {
      const partTop = p * MAX_CANVAS_HEIGHT;
      const partH = Math.min(MAX_CANVAS_HEIGHT, pxH - partTop);
      const c = document.createElement("canvas");
      c.width = pxW;
      c.height = partH;
      const g = c.getContext("2d");
      for (const f of frames) {
        // Page-space top of this frame relative to the requested range.
        const destY = Math.round((f.scrollTop - rangeTop) * k) - partTop;
        const srcX = Math.round(left * k), srcY = Math.round(f.vr.top * k);
        const srcH = Math.round(f.vr.height * k);
        if (destY + srcH < 0 || destY > partH) continue;
        g.drawImage(f.img, srcX, srcY, pxW, srcH, 0, destY, pxW, srcH);
      }
      out.push(c.toDataURL("image/png"));
    }
    return out;
  } finally {
    restoreStyles(saved);
    setTop(isDoc ? origY : origInner);
    if (isDoc) window.scrollTo(origX, origY);
    else window.scrollTo(origX, origY);
    restoreHud();
  }
}

export function setupTakeScreenshot() {
  let pickCleanup = null;

  const contentHTML = `
    <div class="audit-card">
      <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
        <span>📸</span> Capture
      </div>
      <p class="sdp-muted" style="margin: 0 0 10px 0;">
        The toolbar is hidden from every image. Format and auto-download are set in Settings.
      </p>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
        <button id="ss-action-capture-btn" class="hud-btn primary" style="justify-content:center; padding:9px;" title="Capture what is visible now">Visible area</button>
        <button id="ss-full-btn" class="hud-btn" style="justify-content:center; padding:9px;" title="Scroll and stitch the whole page">Full page</button>
        <button id="ss-element-btn" class="hud-btn" style="justify-content:center; padding:9px;" title="Click an element to capture it">Element</button>
        <button id="ss-region-btn" class="hud-btn" style="justify-content:center; padding:9px;" title="Drag a rectangle to capture">Region</button>
      </div>
      <label class="sdp-muted" style="display:flex; align-items:center; gap:6px; margin-top:8px; cursor:pointer;">
        <input type="checkbox" id="ss-pad-toggle"> Add 16px padding around elements
      </label>
      <div id="ss-status" class="sdp-muted" style="margin-top:6px;" aria-live="polite"></div>
    </div>
    <div id="ss-preview-slot"></div>
  `;

  const setStatus = (msg) => {
    const el = state.shadowRoot && state.shadowRoot.getElementById("ss-status");
    if (el) el.textContent = msg || "";
  };
  const stillActive = () => state.activeTool === "take-screenshot";

  const finish = async (urls) => {
    if (!stillActive() || !urls || !urls.length) return;
    const fmt = getSetting("screenshotFormat");
    const converted = [];
    for (const u of urls) converted.push(await convertFormat(u, fmt));
    if (!stillActive()) return;
    openScreenshotPreviewModal(converted[0], converted);
    if (getSetting("screenshotAutoDownload")) {
      for (let i = 0; i < converted.length; i++) {
        await downloadScreenshot(converted[i], converted.length > 1 ? `-part${i + 1}` : "");
      }
    }
  };

  const run = async (fn) => {
    if (busy) return;
    busy = true;
    const btns = state.shadowRoot ? state.shadowRoot.querySelectorAll("#ss-action-capture-btn, #ss-full-btn, #ss-element-btn, #ss-region-btn") : [];
    btns.forEach((b) => { b.disabled = true; });
    try {
      await finish(await fn());
    } catch (e) {
      failToast(e);
    } finally {
      busy = false;
      btns.forEach((b) => { b.disabled = false; });
      setStatus("");
    }
  };

  const captureFullPage = () => run(async () => {
    const scroller = findScroller();
    if (!scroller) {
      showToast("This page does not scroll; capturing the visible area instead.");
      return [await captureViewport()];
    }
    setStatus("Capturing full page…");
    const total = scroller.isDoc ? (document.scrollingElement || document.documentElement).scrollHeight : scroller.el.scrollHeight;
    const urls = await captureScrolling(scroller, 0, total, (frac, n) => setStatus(`Capturing full page… frame ${n} (${Math.round(frac * 100)}%)`));
    if (urls.length > 1) showToast(`Page is taller than ${MAX_CANVAS_HEIGHT}px: saved as ${urls.length} images`);
    return urls;
  });

  const captureElement = (el) => run(async () => {
    const pad = state.shadowRoot && state.shadowRoot.getElementById("ss-pad-toggle")?.checked ? 16 : 0;
    hideHighlight();
    const r0 = el.getBoundingClientRect();
    if (r0.height + pad * 2 <= window.innerHeight) {
      el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      await nextFrame();
      const r = el.getBoundingClientRect();
      const url = await captureViewport();
      return [await cropCapture(url, {
        left: r.left - pad, top: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2,
      })];
    }
    // Taller than the viewport: stitch just the element's vertical range.
    const docTop = r0.top + window.scrollY;
    setStatus("Capturing tall element…");
    const scroller = { el: document.scrollingElement || document.documentElement, isDoc: true };
    return captureScrolling(scroller, Math.max(0, docTop - pad), docTop + r0.height + pad, null,
      { left: Math.max(0, r0.left - pad), width: Math.min(window.innerWidth, r0.width + pad * 2) });
  });

  const stopPicking = () => {
    if (pickCleanup) { pickCleanup(); pickCleanup = null; }
  };

  const startElementPick = () => {
    stopPicking();
    setStatus("Hover an element and click to capture it. Esc cancels.");
    let hovered = null;
    const onMove = (e) => {
      if (isHUDElement(e.target)) return;
      hovered = e.target;
      showHighlight(hovered.getBoundingClientRect(), `Capture: ${formatElementSelector(hovered)}`, "#22d3ee");
    };
    const onClick = (e) => {
      if (isHUDElement(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const el = e.target;
      stopPicking();
      captureElement(el);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { markKeyHandled(e); stopPicking(); setStatus(""); }
    };
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    pickCleanup = () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
      hideHighlight();
    };
  };

  const startRegion = () => {
    stopPicking();
    if (!state.shadowRoot) return;
    const overlay = document.createElement("div");
    overlay.id = "ss-region-overlay";
    overlay.setAttribute("role", "application");
    overlay.setAttribute("aria-label", "Drag to select a region. Escape cancels.");
    overlay.style.cssText = "position:fixed; inset:0; z-index:2147483646; cursor:crosshair; background:rgba(0,0,0,0.25);";
    const box = document.createElement("div");
    box.style.cssText = "position:fixed; border:1.5px solid #22d3ee; background:rgba(34,211,238,0.08); display:none; pointer-events:none; box-shadow:0 0 0 9999px rgba(0,0,0,0.25);";
    const tag = document.createElement("div");
    tag.style.cssText = "position:absolute; right:0; bottom:-20px; font:700 12px ui-monospace, monospace; color:#fff; background:#0e7490; padding:1px 5px; border-radius:4px;";
    box.appendChild(tag);
    overlay.appendChild(box);
    state.shadowRoot.appendChild(overlay);
    setStatus("Drag a rectangle on the page. Esc cancels.");
    let start = null, rect = null;
    const onDown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      start = { x: e.clientX, y: e.clientY };
    };
    const onMove = (e) => {
      if (!start) return;
      const x = Math.min(start.x, e.clientX), y = Math.min(start.y, e.clientY);
      rect = { left: x, top: y, width: Math.abs(e.clientX - start.x), height: Math.abs(e.clientY - start.y) };
      Object.assign(box.style, { display: "block", left: `${x}px`, top: `${y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      tag.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
    };
    const onUp = () => {
      if (!start) return;
      const r = rect;
      start = null;
      stopPicking();
      if (!r || r.width < 4 || r.height < 4) { setStatus("Region too small; try again."); return; }
      run(async () => [await cropCapture(await captureViewport(), r)]);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { markKeyHandled(e); stopPicking(); setStatus(""); }
    };
    overlay.addEventListener("mousedown", onDown);
    overlay.addEventListener("mousemove", onMove);
    overlay.addEventListener("mouseup", onUp);
    document.addEventListener("keydown", onKey, true);
    pickCleanup = () => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
    };
  };

  openDrawer("Screenshot", "Visible, full page, element or region", contentHTML, (slot) => {
    slot.querySelector("#ss-action-capture-btn").onclick = () => { stopPicking(); run(async () => [await captureViewport()]); };
    slot.querySelector("#ss-full-btn").onclick = () => { stopPicking(); captureFullPage(); };
    slot.querySelector("#ss-element-btn").onclick = startElementPick;
    slot.querySelector("#ss-region-btn").onclick = startRegion;
  });

  registerCleanup(() => stopPicking());
}

// Shows the capture inside the drawer (not a full-screen modal), so the
// toolbar stays usable while the preview is open.
export function openScreenshotPreviewModal(url, all = null) {
  const slot = state.shadowRoot && state.shadowRoot.getElementById("ss-preview-slot");
  if (!slot) return;
  slot.textContent = "";
  const parts = all && all.length ? all : [url];

  const wrap = document.createElement("div");
  wrap.className = "audit-card";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", "Screenshot preview");

  const img = document.createElement("img");
  img.src = url;
  img.alt = "Screenshot preview";
  img.style.cssText = "display:block; width:100%; height:auto; max-height:360px; object-fit:contain; object-position:top; border-radius:6px; border:1px solid rgba(255,255,255,0.12); margin-bottom:8px; background:rgba(0,0,0,0.3);";

  const meta = document.createElement("div");
  meta.className = "sdp-muted";
  meta.id = "ss-preview-meta";
  meta.style.marginBottom = "8px";
  img.addEventListener("load", () => {
    meta.textContent = `${img.naturalWidth} × ${img.naturalHeight}px${parts.length > 1 ? ` · part 1 of ${parts.length}` : ""}`;
  });

  const bar = document.createElement("div");
  bar.style.cssText = "display:grid; grid-template-columns:1fr 1fr; gap:6px;";
  const mkBtn = (label, primary, onClick, id) => {
    const b = document.createElement("button");
    b.className = primary ? "hud-btn primary" : "hud-btn";
    b.style.cssText = "justify-content:center; padding:8px;";
    b.textContent = label;
    if (id) b.id = id;
    b.onclick = onClick;
    bar.appendChild(b);
    return b;
  };
  const toPng = (u) => (u.startsWith("data:image/png") ? Promise.resolve(u) : convertFormat(u, "png"));
  mkBtn("Download PNG", true, async () => {
    for (let i = 0; i < parts.length; i++) await downloadScreenshot(await toPng(parts[i]), parts.length > 1 ? `-part${i + 1}` : "");
  }, "ss-dl-png");
  mkBtn("Download JPEG", false, async () => {
    for (let i = 0; i < parts.length; i++) {
      const png = await toPng(parts[i]);
      await downloadScreenshot(await convertFormat(png, "jpeg", 0.9), parts.length > 1 ? `-part${i + 1}` : "");
    }
  }, "ss-dl-jpeg");
  mkBtn("Copy image", false, () => copyScreenshot(url), "ss-copy");
  mkBtn("Close Preview", false, () => { slot.textContent = ""; }, "ss-close-preview");

  wrap.append(img, meta, bar);
  slot.appendChild(wrap);
}
