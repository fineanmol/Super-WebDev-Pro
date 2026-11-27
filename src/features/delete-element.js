import { state } from '../state.js';
import { openDrawer, closeDrawer } from '../ui/drawer.js';
import { ensureHUD } from '../ui/hud.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, updateInspectorTooltip, isHUDElement } from '../ui/highlight.js';
import { deactivateCurrentTool, trackListener, markKeyHandled } from '../core/tool-manager.js';
import { isTypingTarget } from '../utils.js';
import { getSetting } from '../settings-store.js';

export   function setupDeleteElement() {
    function drawDeleteDrawer() {
      const logsHTML = state.undoStacks.deletedElements.map((del, i) => `
        <div class="drawer-history-item">
          <span class="drawer-history-name">&lt;${del.element.tagName.toLowerCase()}&gt; hidden</span>
          <button class="hud-btn del-single-restore" data-idx="${i}" style="padding:2px 6px; font-size:12px;">Restore</button>
        </div>
      `).join("");

      const contentHTML = `
        <div class="audit-card">
          <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
            <span>🗑️</span> Element Eraser Active
          </div>
          <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
            Click on any webpage element to hide it (<code>display: none</code>). Ctrl+Z / ⌘Z restores the last one; Esc exits.
          </p>
        </div>
        <div style="margin-top:16px;">
          <span style="font-size: 12px; color: var(--text-secondary); display: block; margin-bottom: 8px;">Hidden components (${state.undoStacks.deletedElements.length}):</span>
          <div class="custom-scroll" style="display:flex; flex-direction:column; gap:6px; max-height:180px; overflow-y:auto;">
            ${logsHTML || `<div style="font-size:12px; color:var(--text-secondary); text-align:center; padding:10px;">No elements hidden.</div>`}
          </div>
        </div>
      `;

      openDrawer("Delete Element", "Hide element components", contentHTML, (slot) => {
        slot.querySelectorAll(".del-single-restore").forEach(btn => {
          btn.onclick = () => {
            const idx = parseInt(btn.getAttribute("data-idx"));
            const record = state.undoStacks.deletedElements[idx];
            if (record) {
              restore(record);
              state.undoStacks.deletedElements.splice(idx, 1);
              showToast("Restored hidden element layout");
              drawDeleteDrawer();
            }
          };
        });
      });
    }

    drawDeleteDrawer();

    const isPageRoot = (el) => !el || el === document.body || el === document.documentElement;

    // "Container" = an element large enough that deleting it by mistake would
    // blank a big part of the page; with the deleteConfirm setting on, these
    // need a second click.
    const isLargeContainer = (el) => {
      if (/^(main|header|footer|nav|aside|form|table|article)$/i.test(el.tagName) && el.parentElement === document.body) return true;
      const r = el.getBoundingClientRect();
      const area = r.width * r.height;
      return el.getElementsByTagName("*").length >= 40 || area >= window.innerWidth * window.innerHeight * 0.5;
    };
    let armed = null;
    const disarm = () => { armed = null; };

    const hideElement = (el) => {
      state.undoStacks.deletedElements.push({
        element: el,
        oldDisplay: el.style.getPropertyValue("display"),
        oldPriority: el.style.getPropertyPriority("display")
      });
      el.style.setProperty("display", "none", "important");
      hideHighlight();
      showToast("Element hidden (Ctrl+Z to undo)");
      drawDeleteDrawer();
    };

    trackListener(document, "mouseover", (e) => {
      if (isHUDElement(e.target) || isPageRoot(e.target)) return;
      const rect = e.target.getBoundingClientRect();
      const label = armed === e.target
        ? `Click again to delete ${e.target.tagName.toLowerCase()} (large container)`
        : `Delete: ${e.target.tagName.toLowerCase()} (Click to erase)`;
      showHighlight(rect, label, "var(--accent-rose)");
    }, true);

    trackListener(document, "mouseout", (e) => {
      if (isHUDElement(e.target)) return;
      hideHighlight();
    }, true);

    trackListener(document, "click", (e) => {
      if (isHUDElement(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const el = e.target;
      // Never blank the whole page.
      if (isPageRoot(el)) return;

      if (getSetting("deleteConfirm") && isLargeContainer(el) && armed !== el) {
        armed = el;
        showHighlight(el.getBoundingClientRect(), `Click again to delete ${el.tagName.toLowerCase()} (large container)`, "var(--accent-rose)");
        showToast("Large container: click it again to delete");
        return;
      }
      disarm();
      hideElement(el);
    }, true);

    trackListener(document, "keydown", (e) => {
      if (isTypingTarget(e)) return;
      if (e.key === "Escape" && armed) {
        markKeyHandled(e);
        disarm();
        hideHighlight();
        return;
      }
      // Ctrl/⌘+Z restores the most recently hidden element.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        const record = state.undoStacks.deletedElements.pop();
        if (!record) return;
        e.preventDefault();
        restore(record);
        showToast("Restored last hidden element");
        drawDeleteDrawer();
      }
    }, true);
  }

function restore(record) {
  if (record.oldDisplay) {
    record.element.style.setProperty("display", record.oldDisplay, record.oldPriority || "");
  } else {
    record.element.style.removeProperty("display");
  }
}
