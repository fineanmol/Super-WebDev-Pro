import { state } from '../state.js';
import { deactivateCurrentTool, registerCleanup } from '../core/tool-manager.js';
import { escapeHTML } from '../utils.js';

const DEVICE_CATALOG = [
  { id: "iphone-se", name: "iPhone SE", width: 375, height: 667, scale: 0.8 },
  { id: "iphone-14-pro", name: "iPhone 14 Pro", width: 393, height: 852, scale: 0.7 },
  { id: "iphone-14-pro-max", name: "iPhone 14 Pro Max", width: 430, height: 932, scale: 0.65 },
  { id: "pixel-7", name: "Pixel 7", width: 412, height: 915, scale: 0.65 },
  { id: "ipad-mini", name: "iPad Mini", width: 768, height: 1024, scale: 0.5 },
  { id: "ipad-pro", name: "iPad Pro", width: 1024, height: 1366, scale: 0.4 },
  { id: "macbook-air", name: "MacBook Air", width: 1280, height: 832, scale: 0.4 },
  { id: "desktop-1080p", name: "Desktop 1080p", width: 1920, height: 1080, scale: 0.3 }
];

const FRAME_GAP = 32;
const FRAME_PAD = 32;
const MIN_HEADER_W = 170;
// Frames shrink together to fit the window, but never below this share of
// their catalog scale; past that the row scrolls sideways instead.
const MIN_FIT = 0.6;
const MIN_DIM = 200;
const MAX_DIM = 4000;
const ACCESS_TIMEOUT_MS = 1500;

const BLOCKED_TEXT = "This site doesn't allow itself to be shown inside a frame (X-Frame-Options / CSP frame-ancestors), so it can't be previewed here. Resize the browser window or use DevTools device mode instead.";

// Per-overlay controller (the overlay lives in the HUD shadow root, which can
// be rebuilt, so the controller is keyed by the element).
const controllers = new WeakMap();

// Ask the service worker to let this tab frame its own origin while the viewer
// is open (it strips X-Frame-Options / CSP from those sub-frame responses).
// Resolves false when that isn't possible; the frames then load anyway and
// fall back to the "can't be framed" message if the site refuses.
function requestFrameAccess() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => { if (!settled) { settled = true; resolve(ok); } };
    setTimeout(() => finish(false), ACCESS_TIMEOUT_MS);
    try {
      chrome.runtime.sendMessage({ action: "rvAllowFraming" }, (res) => {
        void chrome.runtime.lastError;
        finish(!!(res && res.ok));
      });
    } catch (e) {
      finish(false); // extension context gone (e.g. extension reloaded)
    }
  });
}

function revokeFrameAccess() {
  try {
    chrome.runtime.sendMessage({ action: "rvRevokeFraming" }, () => { void chrome.runtime.lastError; });
  } catch (e) { /* extension context gone; the SW prunes the rule itself */ }
}

const ICON_DEVICE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect></svg>';
const ICON_ROTATE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path></svg>';
const ICON_REFRESH = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>';

function createController(overlay) {
  let activeDevices = [
    { ...DEVICE_CATALOG[1], uid: Date.now() + 1, rotate: false },
    { ...DEVICE_CATALOG[5], uid: Date.now() + 2, rotate: false },
    { ...DEVICE_CATALOG[6], uid: Date.now() + 3, rotate: false }
  ];
  let syncScroll = true;
  let isSyncing = false;
  let fit = 1;
  let open = false;
  let accessPromise = null;
  let renderToken = 0;
  let endDrag = null; // set while a resize drag is in progress

  const dims = (d) => ({ w: d.rotate ? d.height : d.width, h: d.rotate ? d.width : d.height });
  const scaleOf = (d) => d.scale * fit;

  const computeFit = () => {
    const slot = overlay.querySelector("#rv-frames-slot");
    const avail = (slot && slot.clientWidth ? slot.clientWidth : window.innerWidth) - FRAME_PAD * 2;
    const needed = activeDevices.reduce((sum, d) => sum + Math.max(dims(d).w * d.scale, MIN_HEADER_W), 0)
      + FRAME_GAP * Math.max(0, activeDevices.length - 1);
    fit = needed > 0 ? Math.max(MIN_FIT, Math.min(1, avail / needed)) : 1;
  };

  const renderHeader = () => {
    const pills = activeDevices.map(d => {
      const { w, h } = dims(d);
      return `
      <div class="device-pill" style="display:flex; align-items:center; gap:6px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:12px; padding:4px 10px; font-size:11px; white-space:nowrap;">
        ${ICON_DEVICE}
        <span style="font-weight:600;">${escapeHTML(d.name)}</span>
        <span style="color:var(--text-secondary); font-family:monospace;">${w}×${h}</span>
        <button class="rv-close-device-btn" data-uid="${d.uid}" aria-label="Remove ${escapeHTML(d.name)}" style="background:none; border:none; color:var(--text-secondary); cursor:pointer; padding:0; display:flex; align-items:center;">&times;</button>
      </div>`;
    }).join("");

    return `
      <div style="display:flex; align-items:center; gap:8px; flex:1; flex-wrap:wrap; min-width:0;">
        ${pills}
        <div style="position:relative; display:inline-block;">
          <button id="rv-add-device-btn" style="display:flex; align-items:center; gap:4px; background:var(--accent-purple, #b8a3fc); color:#121212; border:none; border-radius:12px; padding:4px 12px; font-size:11px; font-weight:600; cursor:pointer;">
            + Add <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
          </button>
          <div id="rv-add-dropdown" style="display:none; position:absolute; top:calc(100% + 4px); left:0; background:#1e1e24; border:1px solid rgba(255,255,255,0.1); border-radius:8px; padding:4px; box-shadow:0 4px 12px rgba(0,0,0,0.5); z-index:100; min-width:180px;">
            ${DEVICE_CATALOG.map(cat => `
              <div class="rv-cat-item" data-id="${cat.id}" style="padding:6px 12px; font-size:11px; color:#fff; cursor:pointer; border-radius:4px; display:flex; justify-content:space-between; gap:12px;">
                <span>${escapeHTML(cat.name)}</span>
                <span style="color:rgba(255,255,255,0.3);">${cat.width}×${cat.height}</span>
              </div>
            `).join("")}
          </div>
        </div>
        <div style="width:1px; height:16px; background:rgba(255,255,255,0.1); margin:0 4px;"></div>
        <button id="rv-sync-btn" style="display:flex; align-items:center; gap:6px; background:${syncScroll ? 'rgba(74, 222, 128, 0.1)' : 'rgba(255,255,255,0.05)'}; color:${syncScroll ? '#4ade80' : 'var(--text-secondary)'}; border:1px solid ${syncScroll ? '#4ade8055' : 'rgba(255,255,255,0.1)'}; border-radius:12px; padding:4px 12px; font-size:11px; font-weight:600; cursor:pointer; white-space:nowrap;">
          ${ICON_REFRESH}
          Sync Scroll ${syncScroll ? 'ON' : 'OFF'}
        </button>
      </div>
    `;
  };

  const dimInput = (d, axis, value) =>
    `<input type="text" inputmode="numeric" maxlength="4" class="rv-dim-input" data-uid="${d.uid}" data-axis="${axis}" value="${value}" aria-label="${escapeHTML(d.name)} ${axis === "w" ? "width" : "height"}" style="width:4.6ch; background:none; border:none; padding:0; color:#e2e8f0; font-family:monospace; font-size:11px; text-align:center; outline:none;"/>`;

  const iconBtn = (cls, d, title, icon) =>
    `<button class="${cls}" data-uid="${d.uid}" title="${title}" aria-label="${title} ${escapeHTML(d.name)}" style="background:none; border:none; color:var(--text-secondary); cursor:pointer; padding:2px; display:flex; align-items:center; font-size:14px; line-height:1;">${icon}</button>`;

  const renderFrames = () => activeDevices.map(d => {
    const { w, h } = dims(d);
    const s = scaleOf(d);
    const fw = Math.round(w * s);
    const fh = Math.round(h * s);
    return `
      <div class="rv-frame-wrapper" data-uid="${d.uid}" style="display:flex; flex-direction:column; align-items:flex-start; flex-shrink:0; width:${Math.max(fw, MIN_HEADER_W)}px;">
        <div class="rv-frame-header" style="display:flex; flex-direction:column; gap:4px; width:100%; margin-bottom:8px; font-size:11px; color:var(--text-secondary);">
          <div style="display:flex; align-items:center; gap:6px; min-width:0;">
            ${ICON_DEVICE}
            <span class="rv-device-name" title="${escapeHTML(d.name)}" style="color:#fff; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; flex:1;">${escapeHTML(d.name)}</span>
            <div style="display:flex; gap:6px; flex-shrink:0;">
              ${iconBtn("rv-rotate-btn", d, "Rotate", ICON_ROTATE)}
              ${iconBtn("rv-refresh-btn", d, "Refresh", ICON_REFRESH)}
              ${iconBtn("rv-close-btn", d, "Close", "&times;")}
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:6px; white-space:nowrap;">
            <div style="display:flex; align-items:center; gap:2px; font-family:monospace; background:rgba(255,255,255,0.06); border-radius:4px; padding:2px 4px;">
              ${dimInput(d, "w", w)}
              <span style="color:rgba(255,255,255,0.3);">×</span>
              ${dimInput(d, "h", h)}
            </div>
            <span class="rv-scale" style="font-family:monospace;">${Math.round(s * 100)}%</span>
          </div>
        </div>
        <div class="rv-iframe-container" style="width:${fw}px; height:${fh}px; border:1px solid rgba(255,255,255,0.1); border-radius:12px; overflow:hidden; position:relative; background:#fff; box-shadow:0 8px 32px rgba(0,0,0,0.3);">
          <iframe data-uid="${d.uid}" title="${escapeHTML(d.name)} preview" style="width:${w}px; height:${h}px; transform:scale(${s}); transform-origin:top left; border:none; position:absolute; top:0; left:0; pointer-events:auto;"></iframe>
          <div class="rv-resize-handle" data-uid="${d.uid}" title="Drag to resize" style="position:absolute; bottom:0; right:0; width:20px; height:20px; cursor:nwse-resize; z-index:10; background:linear-gradient(135deg, transparent 50%, rgba(255,255,255,0.2) 50%); border-bottom-right-radius:10px;"></div>
        </div>
      </div>
    `;
  }).join("");

  // Resize one frame in place (keeps input focus and the loaded page).
  const applySize = (dev) => {
    const wrapper = overlay.querySelector(`.rv-frame-wrapper[data-uid="${dev.uid}"]`);
    if (!wrapper) return;
    const { w, h } = dims(dev);
    const s = scaleOf(dev);
    const container = wrapper.querySelector('.rv-iframe-container');
    const iframe = container.querySelector('iframe');
    wrapper.style.width = `${Math.max(Math.round(w * s), MIN_HEADER_W)}px`;
    container.style.width = `${Math.round(w * s)}px`;
    container.style.height = `${Math.round(h * s)}px`;
    iframe.style.width = `${w}px`;
    iframe.style.height = `${h}px`;
  };

  const setDims = (dev, w, h) => {
    if (dev.rotate) { dev.height = w; dev.width = h; } else { dev.width = w; dev.height = h; }
  };

  const showBlocked = (container) => {
    if (!container || container.querySelector(".rv-blocked-msg")) return;
    const msg = document.createElement("div");
    msg.className = "rv-blocked-msg";
    msg.style.cssText = "position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center; padding:16px; background:#14161d; color:#cbd5e1; font-size:12px; line-height:1.5; z-index:5;";
    msg.textContent = BLOCKED_TEXT;
    container.appendChild(msg);
  };

  const onFrameLoad = (iframe) => {
    if (!iframe.getAttribute("src")) return; // initial about:blank
    const container = iframe.parentElement;
    const prev = container && container.querySelector(".rv-blocked-msg");
    if (prev) prev.remove();
    // A site that still refuses to be framed leaves a cross-origin browser
    // error page in the frame.
    let win = null;
    let doc = null;
    try { win = iframe.contentWindow; doc = iframe.contentDocument; } catch (err) { doc = null; }
    if (!doc || !win) {
      showBlocked(container);
      return;
    }
    try {
      win.addEventListener('scroll', () => {
        if (!syncScroll || isSyncing) return;
        isSyncing = true;
        const el = win.document.documentElement;
        const percentX = win.scrollX / (el.scrollWidth - el.clientWidth || 1);
        const percentY = win.scrollY / (el.scrollHeight - el.clientHeight || 1);
        overlay.querySelectorAll('iframe').forEach(other => {
          if (other === iframe) return;
          try {
            const otherWin = other.contentWindow;
            const otherDoc = otherWin.document.documentElement;
            otherWin.scrollTo(
              percentX * (otherDoc.scrollWidth - otherDoc.clientWidth),
              percentY * (otherDoc.scrollHeight - otherDoc.clientHeight)
            );
          } catch (err) { /* cross-origin frame */ }
        });
        requestAnimationFrame(() => { isSyncing = false; });
      });
    } catch (e) {
      // Cross-origin frame: sync scrolling is not possible.
    }
  };

  // Point the frames at the page once the header rule is in place (or the
  // request gave up), so the first load already gets through.
  const loadFrames = (token) => {
    // Asked on every render: the service worker drops the rule whenever the
    // tab navigates, including same-document route changes.
    accessPromise = requestFrameAccess();
    accessPromise.then(() => {
      if (!open || token !== renderToken) return;
      const src = window.location.href;
      overlay.querySelectorAll('#rv-frames-slot iframe').forEach(iframe => {
        iframe.onload = () => onFrameLoad(iframe);
        if (!iframe.getAttribute("src")) iframe.src = src;
      });
    });
  };

  const stopDrag = () => {
    if (endDrag) endDrag(false);
  };

  const updateUI = () => {
    stopDrag();
    const token = ++renderToken;
    overlay.querySelector("#rv-header-slot").innerHTML = renderHeader();
    computeFit();
    overlay.querySelector("#rv-frames-row").innerHTML = renderFrames();

    bindHeader();
    bindFrames();
    loadFrames(token);
  };

  const removeDevice = (uid) => {
    activeDevices = activeDevices.filter(d => String(d.uid) !== String(uid));
    updateUI();
  };

  const bindHeader = () => {
    // Header-only re-renders keep the frames (and their loaded pages) intact.
    overlay.querySelector("#rv-sync-btn").onclick = () => {
      syncScroll = !syncScroll;
      overlay.querySelector("#rv-header-slot").innerHTML = renderHeader();
      bindHeader();
    };
    const addBtn = overlay.querySelector("#rv-add-device-btn");
    const addDrop = overlay.querySelector("#rv-add-dropdown");
    addBtn.onclick = () => {
      addDrop.style.display = addDrop.style.display === "none" ? "block" : "none";
    };
    overlay.querySelectorAll(".rv-cat-item").forEach(item => {
      item.onmouseenter = () => item.style.background = "rgba(255,255,255,0.1)";
      item.onmouseleave = () => item.style.background = "transparent";
      item.onclick = () => {
        const cat = DEVICE_CATALOG.find(c => c.id === item.getAttribute("data-id"));
        if (cat) {
          activeDevices.push({ ...cat, uid: Date.now(), rotate: false });
          updateUI();
        }
      };
    });
    overlay.onclick = (e) => {
      if (!e.target.closest("#rv-add-device-btn") && !e.target.closest("#rv-add-dropdown")) {
        const drop = overlay.querySelector("#rv-add-dropdown");
        if (drop) drop.style.display = "none";
      }
    };
    overlay.querySelectorAll(".rv-close-device-btn").forEach(btn => {
      btn.onclick = () => removeDevice(btn.getAttribute("data-uid"));
    });
  };

  const findDev = (el) => activeDevices.find(d => String(d.uid) === el.getAttribute("data-uid"));

  const bindFrames = () => {
    overlay.querySelectorAll(".rv-close-btn").forEach(btn => {
      btn.onclick = () => removeDevice(btn.getAttribute("data-uid"));
    });

    overlay.querySelectorAll(".rv-rotate-btn").forEach(btn => {
      btn.onclick = () => {
        const dev = findDev(btn);
        if (dev) { dev.rotate = !dev.rotate; updateUI(); }
      };
    });

    overlay.querySelectorAll(".rv-refresh-btn").forEach(btn => {
      btn.onclick = () => {
        const iframe = overlay.querySelector(`#rv-frames-row iframe[data-uid="${btn.getAttribute("data-uid")}"]`);
        if (!iframe) return;
        const token = renderToken;
        accessPromise = requestFrameAccess();
        accessPromise.then(() => {
          if (!open || token !== renderToken || !iframe.isConnected) return;
          try { iframe.contentWindow.location.reload(); } catch (e) { iframe.src = iframe.getAttribute("src"); }
        });
      };
    });

    overlay.querySelectorAll(".rv-dim-input").forEach(input => {
      const commit = (live) => {
        const dev = findDev(input);
        if (!dev) return;
        const raw = parseInt(String(input.value).replace(/\D/g, ""), 10);
        if (!raw) return;
        const val = Math.min(MAX_DIM, Math.max(live ? 1 : MIN_DIM, raw));
        const { w, h } = dims(dev);
        if (input.getAttribute("data-axis") === "w") setDims(dev, val, h); else setDims(dev, w, val);
        if (!live) input.value = val;
        applySize(dev);
      };
      input.oninput = () => commit(true);
      input.onkeydown = (e) => {
        if (e.key === "Enter") { input.blur(); return; }
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
        input.value = Math.min(MAX_DIM, Math.max(MIN_DIM, (parseInt(input.value, 10) || MIN_DIM) + step));
        commit(true);
      };
      // On blur, clamp and refresh the header pills.
      input.onchange = () => {
        commit(false);
        overlay.querySelector("#rv-header-slot").innerHTML = renderHeader();
        bindHeader();
      };
    });

    overlay.querySelectorAll(".rv-resize-handle").forEach(handle => {
      handle.onmousedown = (e) => {
        e.preventDefault();
        stopDrag();
        const dev = findDev(handle);
        if (!dev) return;
        const wrapper = overlay.querySelector(`.rv-frame-wrapper[data-uid="${dev.uid}"]`);
        const inputs = wrapper.querySelectorAll('.rv-dim-input');
        const startX = e.clientX;
        const startY = e.clientY;
        const start = dims(dev);
        const s = scaleOf(dev);

        // Frames would swallow the mouse events mid-drag.
        overlay.querySelectorAll('iframe').forEach(ifr => ifr.style.pointerEvents = 'none');

        const onMouseMove = (ev) => {
          const newW = Math.min(MAX_DIM, Math.max(MIN_DIM, Math.round(start.w + (ev.clientX - startX) / s)));
          const newH = Math.min(MAX_DIM, Math.max(MIN_DIM, Math.round(start.h + (ev.clientY - startY) / s)));
          setDims(dev, newW, newH);
          applySize(dev);
          inputs[0].value = newW;
          inputs[1].value = newH;
        };
        const onMouseUp = () => {
          if (endDrag) endDrag(true);
        };
        endDrag = (rerenderHeader) => {
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
          endDrag = null;
          overlay.querySelectorAll('iframe').forEach(ifr => ifr.style.pointerEvents = 'auto');
          if (rerenderHeader) {
            overlay.querySelector("#rv-header-slot").innerHTML = renderHeader();
            bindHeader();
          }
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
      };
    });
  };

  overlay.innerHTML = `
    <div style="display:flex; align-items:center; padding:12px 24px; border-bottom:1px solid rgba(255,255,255,0.08); gap:20px; background:#12141a; position:relative; z-index:20;">
      <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple, #b8a3fc)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg>
        <span style="font-size:16px; font-weight:600; white-space:nowrap;">Responsive Viewer</span>
        <div style="width:6px; height:6px; background:#4ade80; border-radius:50%; box-shadow:0 0 8px #4ade80;"></div>
      </div>
      <div id="rv-header-slot" style="display:flex; align-items:center; gap:12px; flex:1; min-width:0;"></div>
      <button id="rv-exit-btn" aria-label="Close Responsive Viewer" style="margin-left:auto; flex-shrink:0; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:8px; color:var(--text-secondary); cursor:pointer; padding:6px 12px; display:flex; align-items:center; gap:6px; font-size:11px; transition:background 0.2s;">
        <span style="font-family:monospace;">Esc</span> close
      </button>
    </div>
    <div id="rv-frames-slot" class="custom-scroll" style="flex:1; overflow:auto; background:#0d0f14;">
      <div id="rv-frames-row" style="display:flex; align-items:flex-start; gap:${FRAME_GAP}px; padding:${FRAME_PAD}px; width:max-content; min-width:100%; box-sizing:border-box;"></div>
    </div>
  `;

  const exitBtn = overlay.querySelector("#rv-exit-btn");
  exitBtn.onclick = () => deactivateCurrentTool();
  exitBtn.onmouseenter = () => exitBtn.style.background = "rgba(255,255,255,0.1)";
  exitBtn.onmouseleave = () => exitBtn.style.background = "rgba(255,255,255,0.05)";

  return {
    show() {
      open = true;
      overlay.style.display = "flex";
      updateUI();
    },
    hide() {
      open = false;
      renderToken++;
      stopDrag();
      overlay.style.display = "none";
      // Unload the framed pages: they keep running (and the header rule is
      // about to go) while the viewer is hidden.
      const row = overlay.querySelector("#rv-frames-row");
      if (row) row.innerHTML = "";
      if (accessPromise) {
        accessPromise = null;
        revokeFrameAccess();
      }
    },
  };
}

export function setupResponsiveViewer() {
  let overlay = state.shadowRoot.getElementById("responsive-viewer-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "responsive-viewer-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Responsive Viewer");
    overlay.style.cssText = "position:fixed; inset:0; z-index:2147483647; background:#0d0f14; display:none; flex-direction:column; font-family:var(--font-primary, system-ui); color:var(--text-primary, #fff);";
    state.shadowRoot.appendChild(overlay);
    controllers.set(overlay, createController(overlay));
  }
  const controller = controllers.get(overlay);
  controller.show();
  // Runs on close, Escape, switching tools, or the HUD being turned off.
  registerCleanup(() => controller.hide());
}
