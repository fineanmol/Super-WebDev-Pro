import { state } from '../state.js';
import { openDrawer, closeDrawer } from '../ui/drawer.js';
import { ensureHUD } from '../ui/hud.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, updateInspectorTooltip, isHUDElement } from '../ui/highlight.js';
import { deactivateCurrentTool, trackListener, markKeyHandled } from '../core/tool-manager.js';
import { isTypingTarget } from '../utils.js';

export   function setupMoveElement() {
    function drawMoveDrawer() {
      const logsHTML = state.undoStacks.movedElements.map((move, i) => `
        <div class="drawer-history-item">
          <span class="drawer-history-name">&lt;${move.element.tagName.toLowerCase()}&gt; translated</span>
          <button class="hud-btn move-single-restore" data-idx="${i}" style="padding:2px 6px; font-size:12px;">Reset</button>
        </div>
      `).join("");

      const contentHTML = `
        <div class="audit-card">
          <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
            <span>🖱️</span> Reposition layout modules
          </div>
          <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
            1. Hover and <b>click</b> an element to select it.
            <br>2. <b>Drag it</b> around the screen, or use the <b>arrow keys</b> (Shift for 10px steps).
            <br>3. Click or press Esc to release it; Esc again closes the tool.
          </p>
        </div>
        <div style="margin-top:16px;">
          <span style="font-size: 12px; color: var(--text-secondary); display: block; margin-bottom: 8px;">Moved components (${state.undoStacks.movedElements.length}):</span>
          <div class="custom-scroll" style="display:flex; flex-direction:column; gap:6px; max-height:180px; overflow-y:auto;">
            ${logsHTML || `<div style="font-size:12px; color:var(--text-secondary); text-align:center; padding:10px;">No components moved.</div>`}
          </div>
        </div>
      `;

      openDrawer("Move Element", "Drag & Drop layouts positioner", contentHTML, (slot) => {
        slot.querySelectorAll(".move-single-restore").forEach(btn => {
          btn.onclick = () => {
            const idx = parseInt(btn.getAttribute("data-idx"));
            const record = state.undoStacks.movedElements[idx];
            if (record) {
              record.element.style.transform = record.oldTransform;
              if (state.moveOriginalTransforms) state.moveOriginalTransforms.delete(record.element);
              state.undoStacks.movedElements.splice(idx, 1);
              showToast("Restored translation position");
              drawMoveDrawer();
            }
          };
        });
      });
    }

    drawMoveDrawer();

    trackListener(document, "mouseover", (e) => {
      if (isHUDElement(e.target) || e.target === document.body || e.target === document.documentElement) return;
      if (state.selectedElementForMove) return;

      const rect = e.target.getBoundingClientRect();
      showHighlight(rect, `${e.target.tagName.toLowerCase()} (Click to select)`);
    }, true);

    trackListener(document, "mouseout", (e) => {
      if (isHUDElement(e.target) || state.selectedElementForMove) return;
      hideHighlight();
    }, true);

    trackListener(document, "click", (e) => {
      if (isHUDElement(e.target)) return;
      e.preventDefault();
      e.stopPropagation();

      // The click that ends a drag keeps the element selected for nudging.
      if (justDragged) {
        justDragged = false;
        return;
      }
      if (e.target === document.body || e.target === document.documentElement) return;

      if (state.selectedElementForMove) {
        recordMove(state.selectedElementForMove);
        state.selectedElementForMove = null;
        hideHighlight();
        showToast("Element released");
      } else {
        selectForMove(e.target);
        const rect = e.target.getBoundingClientRect();
        showHighlight(rect, `${e.target.tagName.toLowerCase()} (Ready to move. Drag or Arrows)`, "var(--accent-purple)");
      }
    }, true);

    // Read the current translate(x, y) from any transform reliably (handles
    // matrix() and matrix3d()) using DOMMatrix.
    function getTranslate(el) {
      const t = window.getComputedStyle(el).transform;
      if (!t || t === "none") return { x: 0, y: 0 };
      try {
        const m = new DOMMatrix(t);
        return { x: m.m41, y: m.m42 };
      } catch (err) {
        return { x: 0, y: 0 };
      }
    }

    // Remember the element's original inline transform exactly once, so a
    // single "Reset" restores its true starting position regardless of how
    // many incremental moves happened in between.
    function selectForMove(el) {
      state.selectedElementForMove = el;
      if (!state.moveOriginalTransforms) state.moveOriginalTransforms = new WeakMap();
      if (!state.moveOriginalTransforms.has(el)) {
        state.moveOriginalTransforms.set(el, el.style.transform || "");
      }
    }

    // Push a single undo record per element (de-duplicated) capturing its
    // original transform, not the intermediate one.
    function recordMove(el) {
      if (!el || !state.moveOriginalTransforms) return;
      const original = state.moveOriginalTransforms.get(el) || "";
      const existing = state.undoStacks.movedElements.find(m => m.element === el);
      if (!existing) {
        state.undoStacks.movedElements.push({ element: el, oldTransform: original });
        drawMoveDrawer();
      }
    }

    // Keyboard Arrows adjust
    trackListener(document, "keydown", (e) => {
      if (!state.selectedElementForMove || isTypingTarget(e)) return;
      const el = state.selectedElementForMove;

      const { x: curX, y: curY } = getTranslate(el);
      let tx = curX, ty = curY;

      const step = e.shiftKey ? 10 : 1;
      let handled = false;

      switch (e.key) {
        case "ArrowUp": ty -= step; handled = true; break;
        case "ArrowDown": ty += step; handled = true; break;
        case "ArrowLeft": tx -= step; handled = true; break;
        case "ArrowRight": tx += step; handled = true; break;
        case "Escape":
          markKeyHandled(e);
          recordMove(el);
          state.selectedElementForMove = null;
          hideHighlight();
          showToast("Move ended");
          break;
      }

      if (handled) {
        e.preventDefault();
        el.style.transform = `translate(${tx}px, ${ty}px)`;
        const rect = el.getBoundingClientRect();
        showHighlight(rect, `${el.tagName.toLowerCase()} (Ready to move. Drag or Arrows)`, "var(--accent-purple)");
      }
    }, true);

    // Mouse drag support
    let isDragging = false;
    let justDragged = false;
    let dragStartX = 0, dragStartY = 0;
    let initialTx = 0, initialTy = 0;

    trackListener(document, "mousedown", (e) => {
      if (!state.selectedElementForMove || isHUDElement(e.target)) return;
      if (e.target !== state.selectedElementForMove && !state.selectedElementForMove.contains(e.target)) return;

      isDragging = true;
      justDragged = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;

      const { x, y } = getTranslate(state.selectedElementForMove);
      initialTx = x;
      initialTy = y;

      e.preventDefault();
    }, true);

    trackListener(document, "mousemove", (e) => {
      if (!isDragging || !state.selectedElementForMove) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) justDragged = true;

      state.selectedElementForMove.style.transform = `translate(${initialTx + dx}px, ${initialTy + dy}px)`;

      const rect = state.selectedElementForMove.getBoundingClientRect();
      showHighlight(rect, `${state.selectedElementForMove.tagName.toLowerCase()} (Dragging...)`, "var(--accent-purple)");
    }, true);

    trackListener(document, "mouseup", () => {
      if (isDragging) {
        isDragging = false;
        if (justDragged) {
          recordMove(state.selectedElementForMove);
          // If no click follows (released outside the element), don't swallow
          // the user's next real click.
          setTimeout(() => { justDragged = false; }, 0);
        }
      }
    }, true);
  }

  // 8. Delete Element

