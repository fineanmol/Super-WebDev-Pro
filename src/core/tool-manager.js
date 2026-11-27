import { state } from '../state.js';
import { ensureHUD, updateSidebarActiveBtn } from '../ui/hud.js';
import { hideHighlight } from '../ui/highlight.js';
import { hideOutlines } from '../ui/multi-outline.js';
import { closeDrawer, openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { closeToolMenu } from '../ui/sidebar-tools.js';
import { TOOL_REGISTRY, getTool } from './tool-registry.js';
import { searchTools, toolName as catalogToolName } from './tool-catalog.js';

// Display names come from the registry (tool-catalog.js): sidebar tooltip,
// popup, command palette, drawer title and toasts all use them.
export const TOOL_NAMES = Object.fromEntries(TOOL_REGISTRY.map((t) => [t.id, t.name]));

export function toolName(tool) {
  return catalogToolName(tool);
}

// Tools whose own UI already makes it obvious they are open (a full-screen
// overlay), so an extra "on" toast is noise.
const QUIET_TOOLS = new Set(["settings", "responsive-viewer"]);

export function activateTool(tool) {
  const entry = getTool(tool);
  const setup = entry && entry.setup;
  if (typeof setup !== "function") return;
  deactivateCurrentTool({ quiet: true });
  if (!ensureHUD()) return;

  state.activeTool = tool;
  updateSidebarActiveBtn();

  // Clean up previous drawer state
  closeDrawer();

  try {
    const result = setup();
    // Async setups (e.g. waiting for a permission check) report failures too.
    if (result && typeof result.then === "function") {
      result.catch((err) => { if (state.activeTool === tool) reportToolFailure(tool, err); });
    }
  } catch (err) {
    reportToolFailure(tool, err);
    return;
  }

  if (!QUIET_TOOLS.has(tool)) showToast(`${toolName(tool)} on`);
}

// A tool that throws while starting must not leave a lit button, an empty
// drawer and a success toast behind: undo what it set up and say so.
function reportToolFailure(tool, err) {
  try { console.warn(`[Inspectr] ${toolName(tool)} failed to start:`, err); } catch (e) {}
  deactivateCurrentTool({ quiet: true });
  const msg = err && err.message ? String(err.message).slice(0, 200) : "Unknown error";
  const box = document.createElement("div");
  box.className = "audit-card audit-warning";
  const title = document.createElement("div");
  title.className = "audit-card-title";
  title.textContent = `${toolName(tool)} couldn't run on this page`;
  const desc = document.createElement("div");
  desc.className = "audit-card-desc";
  desc.textContent = `Something on this page stopped the tool from starting. Reload the page and try again. Details: ${msg}`;
  box.append(title, desc);
  openDrawer(toolName(tool), "Tool error", box.outerHTML);
  showToast(`${toolName(tool)} couldn't run on this page`, "error");
}

// Tools register teardown work (observers, injected nodes, timers) here; it
// runs once when the tool is turned off.
export function registerCleanup(fn) {
  state.toolCleanups.push(fn);
}

export function deactivateCurrentTool({ quiet = false } = {}) {
  if (!state.activeTool) return;

  cleanupListeners();
  const cleanups = state.toolCleanups.splice(0);
  for (const fn of cleanups.reverse()) {
    try { fn(); } catch (e) { /* keep tearing down the rest */ }
  }
  hideHighlight();
  hideOutlines();
  closeDrawer();

  if (state.rulerCanvas) state.rulerCanvas.style.display = "none";
  if (state.customStyleElement && state.customStyleElement.parentNode) {
    state.customStyleElement.parentNode.removeChild(state.customStyleElement);
  }
  state.customStyleElement = null;

  // Page state a tool changed (e.g. the Text Editor's contentEditable) is
  // restored by that tool's own cleanup, to the value it had before; never
  // reset page attributes the extension did not set.
  state.selectedElementForCss = null;
  state.selectedElementForMove = null;

  // Hide overlay modals
  if (state.shadowRoot) {
    const settingsModal = state.shadowRoot.getElementById("settings-modal-overlay");
    if (settingsModal) settingsModal.style.display = "none";

    const rvOverlay = state.shadowRoot.getElementById("responsive-viewer-overlay");
    if (rvOverlay) rvOverlay.style.display = "none";
  }

  if (!quiet && !QUIET_TOOLS.has(state.activeTool)) showToast(`${toolName(state.activeTool)} off`, "off");
  state.activeTool = null;
  updateSidebarActiveBtn();
}

// ------------------------------------------------------------------
// Escape handling. Tools that use Escape for an inner step (clear a
// selection, cancel a measurement) call markKeyHandled(e); otherwise the
// window-level handler below turns the active tool off.
// ------------------------------------------------------------------
const handledKeyEvents = new WeakSet();

export function markKeyHandled(e) {
  handledKeyEvents.add(e);
}

export function closeCommandPalette() {
  if (!state.shadowRoot) return false;
  const backdrops = state.shadowRoot.querySelectorAll(".cmd-backdrop");
  backdrops.forEach(b => b.remove());
  if (backdrops.length && state.paletteReturnFocus && state.paletteReturnFocus.isConnected) {
    try { state.paletteReturnFocus.focus({ preventScroll: true }); } catch (e) {}
  }
  state.paletteReturnFocus = null;
  return backdrops.length > 0;
}

export function handleGlobalKeydown(e) {
  if (e.key !== "Escape" || handledKeyEvents.has(e)) return;
  if (!state.hostEl || !state.shadowRoot) return;
  // The native EyeDropper consumes Escape itself.
  if (state.eyeDropperOpen) return;
  if (closeCommandPalette() || closeToolMenu({ restoreFocus: true })) {
    e.preventDefault();
    return;
  }
  if (state.activeTool) {
    e.preventDefault();
    deactivateCurrentTool();
  } else if (state.drawerEl && state.drawerEl.classList.contains("visible")) {
    closeDrawer();
  }
}

const HOVER_EVENTS = new Set(["mousemove", "mouseover", "pointermove", "pointerover"]);

export   function trackListener(target, event, callback, useCapture = false) {
    let handler = callback;
    if (HOVER_EVENTS.has(event)) {
      // After the HUD jumps (e.g. dock left/right) Chrome fires a synthetic
      // pointer event at the unchanged cursor position. Ignore hover events
      // until the user actually moves the mouse, so tools don't pop a
      // highlight on the side the toolbar just left.
      handler = function (e) {
        const at = state.hoverFrozenAt;
        if (at) {
          // Drop the event Chrome synthesises at the click point after the
          // toolbar moves; any real movement away from it goes through.
          if (Math.abs(e.clientX - at.x) + Math.abs(e.clientY - at.y) < 3) return;
          state.hoverFrozenAt = null;
        }
        return callback.call(this, e);
      };
    }
    target.addEventListener(event, handler, useCapture);
    state.activeListeners.push({ target, event, callback: handler, useCapture });
  }


export   function cleanupListeners() {
    state.activeListeners.forEach(({ target, event, callback, useCapture }) => {
      target.removeEventListener(event, callback, useCapture);
    });
    state.activeListeners = [];
  }

  // ==========================================
  // COMMAND PALETTE SEARCH ENGINE
  // ==========================================

// Every registry tool (hidden sidebar tools included) is searchable by name,
// id, category and keywords; see searchTools() in tool-catalog.js.
const PALETTE_COMMANDS = TOOL_REGISTRY;

export function openCommandPalette() {
  if (!ensureHUD()) return;

  // Never stack a second palette: re-focus the open one instead.
  const existing = state.shadowRoot.querySelector(".cmd-backdrop");
  if (existing) {
    const inp = existing.querySelector("#cmd-search-input");
    if (inp) inp.focus();
    return;
  }

  const active = document.activeElement;
  state.paletteReturnFocus = active && active !== state.hostEl ? active : null;

  const backdrop = document.createElement("div");
  backdrop.className = "cmd-backdrop";
  backdrop.innerHTML = `
    <div class="cmd-box" role="dialog" aria-modal="true" aria-label="Command palette">
      <input type="text" class="cmd-input" id="cmd-search-input" placeholder="Search tools (e.g. ruler, cookies, base64)..."
        role="combobox" aria-expanded="true" aria-controls="cmd-list-slot" aria-autocomplete="list" autocomplete="off" spellcheck="false">
      <div class="cmd-list" id="cmd-list-slot" role="listbox" aria-label="Tools"></div>
    </div>
  `;

  state.shadowRoot.appendChild(backdrop);

  const input = backdrop.querySelector("#cmd-search-input");
  const listSlot = backdrop.querySelector("#cmd-list-slot");

  let activeIndex = 0;
  let filtered = [...PALETTE_COMMANDS];

  function drawCommands() {
    listSlot.innerHTML = "";
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.style.cssText = "padding:16px; text-align:center; font-size:12px; color:var(--text-secondary);";
      empty.textContent = "No commands matching query";
      listSlot.appendChild(empty);
      input.removeAttribute("aria-activedescendant");
      return;
    }
    filtered.forEach((cmd, idx) => {
      const item = document.createElement("div");
      item.className = `cmd-item ${idx === activeIndex ? "active" : ""}`;
      item.id = `cmd-opt-${cmd.id}`;
      item.dataset.id = cmd.id;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", idx === activeIndex ? "true" : "false");
      const label = document.createElement("span");
      label.className = "cmd-label";
      // Registry icon (our own static SVG) + a text node for the name; the
      // leading space keeps "<icon> <name>" readable as plain text.
      label.innerHTML = cmd.icon;
      label.append(document.createTextNode(` ${cmd.name}`));
      const cat = document.createElement("span");
      cat.className = "cmd-shortcut";
      cat.textContent = cmd.category;
      item.append(label, cat);
      listSlot.appendChild(item);
    });
    input.setAttribute("aria-activedescendant", `cmd-opt-${filtered[activeIndex].id}`);
    const activeEl = listSlot.children[activeIndex];
    if (activeEl && activeEl.scrollIntoView) activeEl.scrollIntoView({ block: "nearest" });
  }

  function close() {
    closeCommandPalette();
  }

  function triggerActiveCommand() {
    const activeCmd = filtered[activeIndex];
    if (activeCmd) {
      state.paletteReturnFocus = null;
      close();
      activateTool(activeCmd.id);
    }
  }

  input.oninput = (e) => {
    filtered = searchTools(e.target.value, PALETTE_COMMANDS);
    activeIndex = 0;
    drawCommands();
  };

  // Keyboard navigation inside Palette
  input.onkeydown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length) activeIndex = (activeIndex + 1) % filtered.length;
      drawCommands();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length) activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
      drawCommands();
    } else if (e.key === "Enter") {
      e.preventDefault();
      triggerActiveCommand();
    } else if (e.key === "Escape") {
      e.preventDefault();
      markKeyHandled(e);
      close();
    } else if (e.key === "Tab") {
      // Single focusable control: keep focus inside the dialog.
      e.preventDefault();
    }
  };

  // Click trigger
  listSlot.onclick = (e) => {
    const item = e.target.closest(".cmd-item");
    if (item) {
      const id = item.getAttribute("data-id");
      activeIndex = filtered.findIndex(cmd => cmd.id === id);
      triggerActiveCommand();
    }
  };

  // Close on click outside
  backdrop.onclick = (e) => {
    if (e.target === backdrop) close();
  };

  drawCommands();
  input.focus();
}
