import { state } from '../state.js';
import { ensureHUD } from './hud.js';
import { deactivateCurrentTool } from '../core/tool-manager.js';

// The drawer's x button: turn off the active tool, or just close the drawer
// when it holds something that is not a tool (e.g. the dashboard).
export function onDrawerCloseClick() {
  if (state.activeTool) {
    deactivateCurrentTool();
  } else {
    closeDrawer();
  }
}

export function resetDrawerHeader() {
  if (!state.drawerEl) return;
  const titleSlot = state.shadowRoot.getElementById("drawer-title-slot");
  if (titleSlot) return; // Header is intact

  // Recreate default header structure
  const header = state.drawerEl.querySelector(".drawer-header");
  if (header) {
    header.innerHTML = `
      <div>
        <h3 class="drawer-title" id="drawer-title-slot">Tool Details</h3>
        <div class="drawer-subtitle" id="drawer-sub-slot">Select a tool to display diagnostics</div>
      </div>
      <button class="drawer-close" id="drawer-close-btn" aria-label="Close panel" title="Close (Esc)">&times;</button>
    `;
    header.querySelector("#drawer-close-btn").onclick = onDrawerCloseClick;
  }
}

export function openDrawer(title, subtitle, contentHTML, onRender = null) {
  if (!ensureHUD()) return;
  resetDrawerHeader();
  state.shadowRoot.getElementById("drawer-title-slot").textContent = title;
  state.shadowRoot.getElementById("drawer-sub-slot").textContent = subtitle;
  const slot = state.shadowRoot.getElementById("drawer-content-slot");
  slot.innerHTML = contentHTML;
  state.drawerEl.classList.add("visible");
  state.drawerEl.setAttribute("aria-label", title);

  if (onRender) onRender(slot);
}

export function closeDrawer() {
  if (state.drawerEl) {
    state.drawerEl.classList.remove("visible");
  }
}
