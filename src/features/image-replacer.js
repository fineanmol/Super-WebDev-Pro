import { state } from '../state.js';
import { openDrawer, closeDrawer } from '../ui/drawer.js';
import { ensureHUD } from '../ui/hud.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, updateInspectorTooltip, isHUDElement } from '../ui/highlight.js';
import { deactivateCurrentTool, trackListener } from '../core/tool-manager.js';
import { escapeHTML, cssUrl, safeImageUrl } from '../utils.js';

export   function setupImageReplacer() {
    const guideHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
          <span>🔄</span> Image Replacer Active
        </div>
        <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
          Hover and click on any image tag (or layout container styled with background-image) to change its content src.
        </p>
      </div>
      <div id="image-replacer-details" style="display: none; margin-top: 14px;"></div>
      <div id="image-replacer-history" style="margin-top: 14px;"></div>
    `;

    openDrawer("Image Swap", "Visual staging assets updater", guideHTML);
    renderSwapHistory();

    trackListener(document, "mouseover", (e) => {
      if (isHUDElement(e.target) || e.target === document.documentElement) return;
      
      let isImg = e.target.tagName.toLowerCase() === "img";
      let isBg = false;

      if (!isImg) {
        const bg = window.getComputedStyle(e.target).backgroundImage;
        if (bg && bg !== "none" && bg.startsWith("url(")) isBg = true;
      }

      if (isImg || isBg) {
        const rect = e.target.getBoundingClientRect();
        showHighlight(rect, `Replace: ${isImg ? "Image Tag" : "Background-Image"} (Click)`, "var(--accent-purple)");
      }
    }, true);

    trackListener(document, "mouseout", (e) => {
      if (isHUDElement(e.target)) return;
      hideHighlight();
    }, true);

    trackListener(document, "click", (e) => {
      if (!e.isTrusted || isHUDElement(e.target) || e.target === document.documentElement) return;

      let isImg = e.target.tagName.toLowerCase() === "img";
      let isBg = false;
      let bgUrl = "";

      if (!isImg) {
        const bg = window.getComputedStyle(e.target).backgroundImage;
        if (bg && bg !== "none" && bg.startsWith("url(")) {
          isBg = true;
          const match = bg.match(/url\(\s*(["']?)(.*?)\1\s*\)/);
          bgUrl = match ? match[2] : "";
        }
      }

      if (isImg || isBg) {
        e.preventDefault();
        e.stopPropagation();
        renderImageSwapDetailsInDrawer(e.target, isBg, isBg ? bgUrl : (e.target.currentSrc || e.target.src));
      }
    }, true);
  }


export   function renderImageSwapDetailsInDrawer(element, isBg, currentSource) {
    const detailsSlot = state.shadowRoot.getElementById("image-replacer-details");
    if (!detailsSlot) return;

    detailsSlot.style.display = "block";

    detailsSlot.innerHTML = `
      <div style="font-size:12px; color:var(--text-secondary); margin-bottom:12px; border-top: 1px solid rgba(255,255,255,0.06); padding-top:12px;">Stage replacement image path:</div>
      <div style="display:flex; flex-direction:column; gap:12px;">
        <button id="repl-file-btn" class="hud-btn primary" style="justify-content:center; padding:10px;">📁 Select Local Image</button>
        <input type="file" id="repl-file-input" accept="image/*" style="display:none;" aria-label="Replacement image file">
        <div style="font-size:12px; color:var(--text-secondary); margin-top:8px;">Or enter web URL:</div>
        <input type="text" id="repl-url-input" class="css-editor-textarea" style="height:38px;" placeholder="https://example.com/logo.png" aria-label="Replacement image URL">
        <button id="repl-url-btn" class="hud-btn" style="justify-content:center; padding:8px;">Apply URL</button>
      </div>
      <div style="margin-top:16px;">
        <span style="font-size:12px; color:var(--text-secondary); display:block; margin-bottom:6px;">Current Source:</span>
        <div style="font-size:12px; font-family:monospace; background:rgba(0,0,0,0.2); padding:6px; border-radius:4px; word-break:break-all; color:var(--text-secondary);">
          ${escapeHTML(currentSource)}
        </div>
      </div>
    `;

    const fileInput = detailsSlot.querySelector("#repl-file-input");
    const fileBtn = detailsSlot.querySelector("#repl-file-btn");
    const urlInput = detailsSlot.querySelector("#repl-url-input");
    const urlBtn = detailsSlot.querySelector("#repl-url-btn");

    fileBtn.onclick = () => fileInput.click();
    fileInput.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (ev) => applyImageReplacement(element, isBg, currentSource, ev.target.result);
      reader.readAsDataURL(file);
    };

    urlBtn.onclick = () => {
      const url = safeImageUrl(urlInput.value.trim());
      if (!url) {
        showToast("Enter an http(s) or data:image URL");
        return;
      }
      applyImageReplacement(element, isBg, currentSource, url);
    };
  }

  // 14. Take Screenshot


export function applyImageReplacement(element, isBg, currentSource, newSource) {
  const record = { element, isBg, oldSource: currentSource, newSource };
  if (isBg) {
    record.oldInline = element.style.getPropertyValue("background-image");
    record.oldPriority = element.style.getPropertyPriority("background-image");
    element.style.setProperty("background-image", cssUrl(newSource), "important");
  } else {
    // A responsive image picks its file from srcset (or <picture> sources),
    // which wins over src; drop those so the new image is what renders.
    record.oldSrc = element.getAttribute("src");
    record.oldSrcset = element.getAttribute("srcset");
    record.oldSizes = element.getAttribute("sizes");
    record.sources = [];
    if (element.parentElement && element.parentElement.tagName.toLowerCase() === "picture") {
      element.parentElement.querySelectorAll("source").forEach(src => {
        record.sources.push({ el: src, srcset: src.getAttribute("srcset") });
        src.removeAttribute("srcset");
      });
    }
    element.removeAttribute("srcset");
    element.removeAttribute("sizes");
    element.src = newSource;
  }

  state.undoStacks.swappedImages.push(record);
  showToast("Image replaced successfully!");
  renderSwapHistory();
}

function restoreSwap(record) {
  const el = record.element;
  if (record.isBg) {
    if (record.oldInline) el.style.setProperty("background-image", record.oldInline, record.oldPriority || "");
    else el.style.removeProperty("background-image");
    return;
  }
  const setOrRemove = (name, val) => (val === null || val === undefined ? el.removeAttribute(name) : el.setAttribute(name, val));
  setOrRemove("srcset", record.oldSrcset);
  setOrRemove("sizes", record.oldSizes);
  setOrRemove("src", record.oldSrc);
  for (const s of record.sources || []) if (s.srcset !== null) s.el.setAttribute("srcset", s.srcset);
}

export function renderSwapHistory() {
  const slot = state.shadowRoot && state.shadowRoot.getElementById("image-replacer-history");
  if (!slot) return;
  const stack = state.undoStacks.swappedImages;
  if (!stack.length) {
    slot.innerHTML = "";
    return;
  }
  slot.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
      <span style="font-size: 12px; color: var(--text-secondary);">Swapped images (${stack.length}):</span>
      <button class="hud-btn" id="repl-restore-all-btn" style="padding:2px 8px; font-size:12px;">Restore all</button>
    </div>
    <div class="custom-scroll" style="display:flex; flex-direction:column; gap:6px; max-height:160px; overflow-y:auto;">
      ${stack.map((r, i) => `
        <div class="drawer-history-item">
          <span class="drawer-history-name" title="${escapeHTML(r.oldSource)}">&lt;${escapeHTML(r.element.tagName.toLowerCase())}&gt; ${r.isBg ? "background" : "image"}</span>
          <button class="hud-btn repl-single-restore" data-idx="${i}" style="padding:2px 6px; font-size:12px;">Restore</button>
        </div>
      `).join("")}
    </div>
  `;
  slot.querySelectorAll(".repl-single-restore").forEach(btn => {
    btn.onclick = () => {
      const idx = parseInt(btn.getAttribute("data-idx"), 10);
      const target = stack[idx];
      if (!target) return;
      // Undo later swaps of the same element first, so the original comes back.
      for (let i = stack.length - 1; i >= idx; i--) {
        if (stack[i].element === target.element) {
          restoreSwap(stack[i]);
          stack.splice(i, 1);
        }
      }
      showToast("Original image restored");
      renderSwapHistory();
    };
  });
  slot.querySelector("#repl-restore-all-btn").onclick = () => {
    while (stack.length) restoreSwap(stack.pop());
    showToast("All images restored");
    renderSwapHistory();
  };
}
