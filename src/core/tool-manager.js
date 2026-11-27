import { state } from '../state.js';
import { ensureHUD, updateSidebarActiveBtn } from '../ui/hud.js';
import { hideHighlight } from '../ui/highlight.js';
import { hideOutlines } from '../ui/multi-outline.js';
import { closeDrawer, openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { setupCSSInspector } from '../features/css-inspector.js';
import { setupLiveTextEditor } from '../features/live-text-editor.js';
import { setupFontsChanger } from '../features/fonts-changer.js';
import { setupListFonts } from '../features/list-fonts.js';
import { setupColorPicker } from '../features/color-picker.js';
import { setupColorPalette } from '../features/color-palette.js';
import { setupExtractImages } from '../features/extract-images.js';
import { setupMoveElement } from '../features/move-element.js';
import { setupDeleteElement } from '../features/delete-element.js';
import { setupExportElement } from '../features/export-element.js';
import { setupPageRuler } from '../features/page-ruler.js';
import { setupPageOutliner } from '../features/page-outliner.js';
import { setupImageReplacer } from '../features/image-replacer.js';
import { setupTakeScreenshot } from '../features/take-screenshot.js';
import { setupResponsiveViewer } from '../features/responsive-viewer.js';
import { setupSettings } from '../features/settings.js';
import { setupTechStack } from '../features/tech-stack.js';
import { setupSeoMeta } from '../features/seo-meta.js';
import { setupA11yAudit } from '../features/a11y-audit.js';

const KNOWN_TOOLS = {
  "css-inspector": setupCSSInspector,
  "live-text-editor": setupLiveTextEditor,
  "fonts-changer": setupFontsChanger,
  "list-fonts": setupListFonts,
  "color-picker": setupColorPicker,
  "color-palette": setupColorPalette,
  "move-element": setupMoveElement,
  "delete-element": setupDeleteElement,
  "export-element": setupExportElement,
  "extract-images": setupExtractImages,
  "page-ruler": setupPageRuler,
  "page-outliner": setupPageOutliner,
  "image-replacer": setupImageReplacer,
  "take-screenshot": setupTakeScreenshot,
  "responsive-viewer": setupResponsiveViewer,
  "tech-stack": setupTechStack,
  "seo-meta": setupSeoMeta,
  "a11y-audit": setupA11yAudit,
  "settings": setupSettings
};

// The one display name per tool: sidebar tooltip, popup, command palette,
// drawer title and toasts all use these.
export const TOOL_NAMES = {
  "css-inspector": "CSS Inspector",
  "live-text-editor": "Text Editor",
  "fonts-changer": "Font Changer",
  "list-fonts": "List Fonts",
  "color-picker": "Color Picker",
  "color-palette": "Color Palette",
  "move-element": "Move Element",
  "delete-element": "Delete Element",
  "export-element": "Export Element",
  "extract-images": "Extract Images",
  "page-ruler": "Page Ruler",
  "page-outliner": "Page Outliner",
  "image-replacer": "Image Swap",
  "take-screenshot": "Screenshot",
  "responsive-viewer": "Responsive Viewer",
  "tech-stack": "Tech Stack",
  "seo-meta": "SEO Meta",
  "a11y-audit": "A11y Audit",
  "settings": "Settings",
};

export function toolName(tool) {
  return TOOL_NAMES[tool] || String(tool || "").replace(/-/g, " ");
}

// Tools whose own UI already makes it obvious they are open (a full-screen
// overlay), so an extra "on" toast is noise.
const QUIET_TOOLS = new Set(["settings", "responsive-viewer"]);

export function activateTool(tool) {
  const setup = KNOWN_TOOLS[tool];
  if (!setup) return;
  deactivateCurrentTool({ quiet: true });
  if (!ensureHUD()) return;

  state.activeTool = tool;
  updateSidebarActiveBtn();

  // Clean up previous drawer state
  closeDrawer();

  try {
    setup();
  } catch (err) {
    reportToolFailure(tool, err);
    return;
  }

  if (!QUIET_TOOLS.has(tool)) showToast(`${toolName(tool)} on`);
}

// A tool that throws while starting must not leave a lit button, an empty
// drawer and a success toast behind: undo what it set up and say so.
function reportToolFailure(tool, err) {
  try { console.warn(`[Pagewright] ${toolName(tool)} failed to start:`, err); } catch (e) {}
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
  if (closeCommandPalette()) {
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

export   function trackListener(target, event, callback, useCapture = false) {
    target.addEventListener(event, callback, useCapture);
    state.activeListeners.push({ target, event, callback, useCapture });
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

// Labels come from TOOL_NAMES; keywords keep older or longer names searchable.
const PALETTE_COMMANDS = [
  { id: "css-inspector", icon: "🔍", category: "Inspect", keywords: "styles computed" },
  { id: "live-text-editor", icon: "📝", category: "Inspect", keywords: "copy content edit" },
  { id: "fonts-changer", icon: "🔤", category: "Design", keywords: "typography google fonts" },
  { id: "list-fonts", icon: "📋", category: "Design", keywords: "typography fonts list" },
  { id: "color-picker", icon: "🎨", category: "Design", keywords: "eyedropper colour" },
  { id: "color-palette", icon: "🌈", category: "Design", keywords: "colours contrast" },
  { id: "move-element", icon: "🖱️", category: "Design", keywords: "drag" },
  { id: "delete-element", icon: "🗑️", category: "Inspect", keywords: "remove hide" },
  { id: "export-element", icon: "📤", category: "Capture", keywords: "html codepen" },
  { id: "extract-images", icon: "🖼️", category: "Capture", keywords: "download media" },
  { id: "page-ruler", icon: "📏", category: "Diagnostics", keywords: "measure distance" },
  { id: "page-outliner", icon: "🔲", category: "Diagnostics", keywords: "outline layout boxes" },
  { id: "image-replacer", icon: "🔄", category: "Design", keywords: "replace image" },
  { id: "take-screenshot", icon: "📸", category: "Capture", keywords: "capture full page" },
  { id: "responsive-viewer", icon: "📱", category: "Diagnostics", keywords: "devices mobile" },
  { id: "tech-stack", icon: "💻", category: "Diagnostics", keywords: "detector frameworks" },
  { id: "seo-meta", icon: "🏷️", category: "Diagnostics", keywords: "meta tags open graph" },
  { id: "a11y-audit", icon: "♿", category: "Diagnostics", keywords: "accessibility wcag contrast" },
  { id: "settings", icon: "⚙️", category: "General", keywords: "preferences options" }
].map((cmd) => ({ ...cmd, label: `${cmd.icon} ${toolName(cmd.id)}` }));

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
      <input type="text" class="cmd-input" id="cmd-search-input" placeholder="Type a tool command (e.g. Ruler, Tech Stack, CSS)..."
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
      label.textContent = cmd.label;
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
    const q = e.target.value.toLowerCase().trim();
    filtered = PALETTE_COMMANDS.filter(cmd => cmd.label.toLowerCase().includes(q) || cmd.category.toLowerCase().includes(q) || cmd.id.includes(q) || cmd.keywords.includes(q));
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
