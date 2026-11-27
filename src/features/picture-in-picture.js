// Picture-in-Picture: lists every video on the page (including open shadow
// roots and same-origin frames) and pops any of them into a floating
// window, even when the site set disablePictureInPicture. With Document
// Picture-in-Picture (Chrome 116+) any element can be popped out too: a
// live chart, a timer, a chat panel.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { showOutlines, hideOutlines } from "../ui/multi-outline.js";
import { toolName } from "../core/tool-catalog.js";
import { trackListener, registerCleanup } from "../core/tool-manager.js";
import { escapeHTML, isTypingTarget } from "../utils.js";
import { styleTag, createPicker, describeEl, plural, cleanText } from "./data/common.js";

const ID = "picture-in-picture";
const isHud = (el) => state.hostEl && (el === state.hostEl || state.hostEl.contains(el));

// Element popped out with Document PiP: { el, placeholder, win } (outlives
// the tool so closing the drawer does not close the floating window).
let docPip = null;

export function findVideos() {
  const out = [];
  const visit = (root) => {
    root.querySelectorAll("video").forEach((v) => { if (!isHud(v)) out.push(v); });
    // Open shadow roots (web-component players).
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let n = 0;
    for (let el = walker.nextNode(); el && n < 30000; el = walker.nextNode(), n++) {
      if (el.shadowRoot && !isHud(el)) visit(el.shadowRoot);
    }
    root.querySelectorAll("iframe").forEach((f) => {
      try { if (f.contentDocument && f.contentDocument.body) visit(f.contentDocument); } catch (e) { /* cross-origin */ }
    });
  };
  visit(document);
  return Array.from(new Set(out));
}

function videoName(v, i) {
  const label = v.getAttribute("aria-label") || v.getAttribute("title");
  if (label && label.trim()) return cleanText(label);
  const fig = v.closest("figure");
  const cap = fig && fig.querySelector("figcaption");
  if (cap && cap.textContent.trim()) return cleanText(cap.textContent);
  const src = v.currentSrc || v.getAttribute("src") || (v.querySelector("source[src]") || {}).src || "";
  if (src && !/^blob:|^data:/.test(src)) {
    try {
      const u = new URL(src, document.baseURI);
      const file = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "");
      if (file) return file;
    } catch (e) {}
  }
  if (v.srcObject) return `Live stream ${i + 1}`;
  return `Video ${i + 1}`;
}

function fmtTime(s) {
  if (!Number.isFinite(s)) return s === Infinity ? "Live" : "";
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

const pipElementOf = (v) => (v.ownerDocument || document).pictureInPictureElement;

function pipError(e, v) {
  const name = e && e.name;
  if (name === "InvalidStateError" && v.readyState === 0) return "The video has not loaded yet. Press play once, then try again.";
  if (name === "InvalidStateError") return "This video cannot be popped out right now.";
  if (name === "NotAllowedError") return "The browser needs a click to open Picture-in-Picture. Click the button again.";
  if (name === "NotSupportedError") return "Picture-in-Picture is not available for this video (no video track, or turned off in this browser).";
  return (e && e.message) || "Picture-in-Picture failed.";
}

// Pops a video out, overriding disablePictureInPicture for this one request.
export async function popOut(v) {
  const doc = v.ownerDocument || document;
  if (doc.pictureInPictureElement === v) {
    await doc.exitPictureInPicture();
    return "closed";
  }
  const wasDisabled = v.disablePictureInPicture;
  if (wasDisabled) {
    v.disablePictureInPicture = false;
    v.addEventListener("leavepictureinpicture", () => { v.disablePictureInPicture = true; }, { once: true });
  }
  try {
    await v.requestPictureInPicture();
    return "opened";
  } catch (e) {
    if (wasDisabled) v.disablePictureInPicture = true;
    throw e;
  }
}

function copyStylesTo(win) {
  const head = win.document.head;
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const css = Array.from(sheet.cssRules).map((r) => r.cssText).join("\n");
      const style = win.document.createElement("style");
      if (sheet.media && sheet.media.mediaText) style.media = sheet.media.mediaText;
      style.textContent = css;
      head.appendChild(style);
    } catch (e) {
      if (sheet.href) {
        const link = win.document.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        head.appendChild(link);
      }
    }
  }
  win.document.documentElement.className = document.documentElement.className;
  win.document.body.className = document.body ? document.body.className : "";
  win.document.body.style.margin = "0";
  win.document.title = document.title;
}

export function returnDocPip() {
  if (!docPip) return;
  const { el, placeholder, win } = docPip;
  docPip = null;
  if (placeholder.isConnected) placeholder.replaceWith(el);
  else placeholder.remove();
  try { if (!win.closed) win.close(); } catch (e) {}
}

// Must run inside a user gesture (click / keydown).
async function popOutElement(el) {
  const dpip = window.documentPictureInPicture;
  if (!dpip) throw new Error("Document Picture-in-Picture is not available in this browser.");
  if (docPip) returnDocPip();
  const r = el.getBoundingClientRect();
  const width = Math.round(Math.min(Math.max(r.width, 240), 1000));
  const height = Math.round(Math.min(Math.max(r.height, 160), 800));
  const win = await dpip.requestWindow({ width, height });
  copyStylesTo(win);
  const placeholder = document.createElement("div");
  placeholder.setAttribute("data-inspectr-pip-placeholder", "");
  placeholder.style.cssText = `width:${r.width}px;height:${r.height}px;box-sizing:border-box;border:2px dashed #5eead4;border-radius:8px;display:flex;align-items:center;justify-content:center;font:600 13px system-ui,sans-serif;color:#0f766e;background:rgba(94,234,212,0.08);`;
  placeholder.textContent = "Shown in a Picture-in-Picture window";
  el.replaceWith(placeholder);
  win.document.body.appendChild(el);
  docPip = { el, placeholder, win };
  win.addEventListener("pagehide", () => { if (docPip && docPip.win === win) returnDocPip(); }, { once: true });
  return docPip;
}

export function setupPictureInPicture() {
  const videoPip = !!document.pictureInPictureEnabled;
  const elementPip = !!window.documentPictureInPicture;
  let videos = [];
  let errors = new Map();
  let root = null;
  const picker = createPicker();
  const thumbs = new Map();

  openDrawer(toolName(ID), "Float videos and elements over other windows", `${styleTag()}
    <div class="dt" id="pip-root">
      <div class="dt-row">
        <div class="dt-grow dt-muted" id="pip-summary" role="status" aria-live="polite"></div>
        <button class="dt-btn" id="pip-rescan" aria-label="Scan the page again" title="Scan again">↻</button>
      </div>
      <div class="dt-list" id="pip-list"></div>
      <section class="dt-section" aria-labelledby="pip-el-h">
        <div class="dt-h" id="pip-el-h">Pop out any element</div>
        <p class="dt-muted" id="pip-el-desc"></p>
        <button class="dt-btn" id="pip-el-pick"></button>
      </section>
      <p class="dt-muted">Press <span class="dt-kbd">P</span> to pop out the playing (or largest) video.</p>
    </div>`, (slot) => { root = slot.querySelector("#pip-root"); });
  if (!root) return;
  const $ = (sel) => root.querySelector(sel);

  const drawThumb = (v, canvas) => {
    try {
      if (v.readyState >= 2 && v.videoWidth) {
        const ctx = canvas.getContext("2d");
        const scale = Math.max(canvas.width / v.videoWidth, canvas.height / v.videoHeight);
        const w = v.videoWidth * scale, h = v.videoHeight * scale;
        ctx.drawImage(v, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
        return true;
      }
    } catch (e) {}
    return false;
  };

  const render = () => {
    videos = findVideos();
    const active = videos.find((v) => pipElementOf(v) === v);
    $("#pip-summary").textContent = !videoPip ? "Picture-in-Picture is turned off in this browser." : videos.length ? `${plural(videos.length, "video")} on this page${active ? " · 1 playing in Picture-in-Picture" : ""}` : "No videos on this page";
    const list = $("#pip-list");
    if (!videos.length) {
      list.innerHTML = `<div class="dt-empty"><div class="dt-empty-title">No videos found</div><p class="dt-muted">Players that load later appear after a rescan (↻). You can still pop out any element below.</p></div>`;
    } else {
      list.innerHTML = videos.map((v, i) => {
        const inPip = pipElementOf(v) === v;
        const err = errors.get(v);
        const dims = v.videoWidth ? `${v.videoWidth}×${v.videoHeight}` : "not loaded";
        const time = fmtTime(v.duration);
        return `<div class="dt-item ${inPip ? "sel" : ""}" data-i="${i}" role="group" aria-label="${escapeHTML(videoName(v, i))}">
          <div class="dt-row" style="flex-wrap:nowrap">
            <div class="dt-thumb" data-thumb="${i}" aria-hidden="true">▶</div>
            <div class="dt-grow">
              <div class="dt-item-title">${escapeHTML(videoName(v, i))}</div>
              <div class="dt-item-meta"><span>${escapeHTML(dims)}</span>${time ? `<span>${escapeHTML(time)}</span>` : ""}<span>${v.paused ? "Paused" : "Playing"}</span>${v.muted ? "<span>Muted</span>" : ""}</div>
            </div>
          </div>
          <div class="dt-item-meta">${inPip ? '<span class="dt-badge ok">In Picture-in-Picture</span>' : ""}${v.disablePictureInPicture ? '<span class="dt-badge warn">Site blocks PiP</span>' : ""}${!isVisible(v) ? '<span class="dt-badge">Off screen</span>' : ""}</div>
          ${err ? `<div class="dt-error" role="alert">${escapeHTML(err)}</div>` : ""}
          <div class="dt-btns two">
            <button class="dt-btn ${inPip ? "" : "primary"}" data-pop="${i}" ${videoPip ? "" : "disabled"}>${inPip ? "Close PiP" : v.disablePictureInPicture ? "Pop out anyway" : "Pop out"}</button>
            <button class="dt-btn" data-locate="${i}">Locate</button>
          </div>
        </div>`;
      }).join("");
      list.querySelectorAll("[data-thumb]").forEach((box) => {
        const v = videos[+box.dataset.thumb];
        let c = thumbs.get(v);
        if (!c) { c = document.createElement("canvas"); c.width = 144; c.height = 84; thumbs.set(v, c); }
        if (drawThumb(v, c)) { box.textContent = ""; c.style.cssText = "width:100%;height:100%;display:block"; box.appendChild(c); }
      });
      list.querySelectorAll("[data-pop]").forEach((b) => { b.onclick = () => toggle(videos[+b.dataset.pop]); });
      list.querySelectorAll("[data-locate]").forEach((b) => {
        b.onclick = () => {
          const v = videos[+b.dataset.locate];
          v.scrollIntoView({ block: "center", behavior: "instant" });
          showOutlines([{ el: v }], { color: "#5eead4" });
          setTimeout(hideOutlines, 1500);
        };
        b.onmouseenter = () => showOutlines([{ el: videos[+b.dataset.locate] }], { color: "#5eead4" });
        b.onmouseleave = hideOutlines;
      });
    }
    const pick = $("#pip-el-pick");
    if (!elementPip) {
      $("#pip-el-desc").textContent = "This browser does not support Document Picture-in-Picture (Chrome 116 or newer on desktop).";
      pick.textContent = "Not available";
      pick.disabled = true;
    } else if (docPip) {
      $("#pip-el-desc").innerHTML = `<strong>${escapeHTML(describeEl(docPip.el))}</strong> is in a floating window. Closing that window puts it back.`;
      pick.textContent = "Put it back";
      pick.disabled = false;
    } else {
      $("#pip-el-desc").textContent = "Click an element on the page to float it in its own always-on-top window, live and interactive.";
      pick.textContent = picker.active ? "Cancel (Esc)" : "Pick an element";
      pick.disabled = false;
    }
  };

  const toggle = async (v) => {
    if (!v) return;
    errors.delete(v);
    try {
      const r = await popOut(v);
      showToast(r === "opened" ? "Video popped out" : "Picture-in-Picture closed", r === "opened" ? "ok" : "off");
    } catch (e) {
      errors.set(v, pipError(e, v));
      showToast("Picture-in-Picture failed", "error");
    }
    if (state.activeTool === ID) render();
  };

  const bestVideo = () => {
    const vs = findVideos();
    const inPip = vs.find((v) => pipElementOf(v) === v);
    if (inPip) return inPip;
    const playing = vs.filter((v) => !v.paused);
    const pool = playing.length ? playing : vs;
    return pool.sort((a, b) => area(b) - area(a))[0];
  };

  $("#pip-rescan").onclick = () => { errors = new Map(); render(); };
  $("#pip-el-pick").onclick = () => {
    if (docPip) { returnDocPip(); render(); showToast("Element returned to the page", "off"); return; }
    if (picker.active) { picker.stop(); render(); return; }
    picker.start({
      label: (el) => `Pop out ${describeEl(el)}`,
      onPick(el) {
        popOutElement(el).then(() => {
          showToast("Element popped out");
          if (state.activeTool === ID) render();
        }, (e) => {
          showToast(e && e.message ? String(e.message).slice(0, 120) : "Could not open the window", "error");
          if (state.activeTool === ID) render();
        });
      },
      onCancel: render,
    });
    render();
  };

  trackListener(document, "enterpictureinpicture", () => setTimeout(render, 0), true);
  trackListener(document, "leavepictureinpicture", () => setTimeout(render, 0), true);
  trackListener(document, "keydown", (e) => {
    if (e.key !== "p" && e.key !== "P") return;
    if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e) || picker.active) return;
    const v = bestVideo();
    if (!v) { showToast("No video on this page", "error"); return; }
    e.preventDefault();
    e.stopPropagation();
    toggle(v);
  }, true);

  // Thumbnails follow playback while the drawer is open.
  const timer = setInterval(() => {
    if (!root || !root.isConnected) return;
    videos.forEach((v) => { const c = thumbs.get(v); if (c && c.isConnected && !v.paused) drawThumb(v, c); });
  }, 1000);
  registerCleanup(() => { clearInterval(timer); hideOutlines(); });

  render();
}

function area(v) {
  const r = v.getBoundingClientRect();
  return r.width * r.height;
}

function isVisible(v) {
  const r = v.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
}
