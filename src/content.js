import { state } from './state.js';
import { ensureHUD, setSidebarVisible } from './ui/hud.js';
import { activateTool, deactivateCurrentTool, openCommandPalette, handleGlobalKeydown } from './core/tool-manager.js';
import { initSettings } from './settings-store.js';

initSettings();

// Entry point. The sidebar only mounts by itself when the user asked for that
// (Settings > Appearance > "Show the sidebar on every page") and has not
// turned the toolbar off; otherwise it opens on demand from the toolbar popup,
// the keyboard commands or the command palette. A sidebar the user collapsed
// comes back collapsed.
chrome.storage.local.get(["hudEnabled", "autoShowSidebar", "sidebarCollapsed"], (res) => {
  if (chrome.runtime.lastError || !res) return;
  if (res.autoShowSidebar === true && res.hudEnabled !== false) {
    ensureHUD({ collapsed: res.sidebarCollapsed === true });
  }
});

// Escape turns the active tool off (registered on window, bubble phase, so
// tools listening on document can claim Escape for an inner step first).
window.addEventListener("keydown", handleGlobalKeydown);

// In-page fallback shortcuts. They only act while the sidebar is on screen, so
// pages with their own Ctrl/Cmd+Shift+E/P bindings (vscode.dev, github.dev,
// Figma...) keep them whenever Inspectr is closed. Opening from a closed state
// goes through the browser-level commands in the manifest instead.
document.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return;
  if (!state.hostEl || !state.sidebarVisible) return;
  const key = (e.key || "").toLowerCase();
  if (key === "e") {
    e.preventDefault();
    setSidebarVisible(false);
  } else if (key === "p") {
    e.preventDefault();
    openCommandPalette();
  }
});

// Mount (if needed) and show the sidebar. An explicit request always shows it
// and turns a powered-off toolbar back on. Returns false on documents that
// cannot host the HUD (standalone SVG/XML).
function openSidebar(done) {
  chrome.storage.local.set({ hudEnabled: true }, () => {
    if (!ensureHUD()) { done(false); return; }
    setSidebarVisible(true);
    done(true);
  });
}

chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  if (!req || typeof req.action !== "string") return false;

  // Toolbar command (toggle-sidebar): show when closed, hide when shown.
  if (req.action === "toggle-sidebar" || req.action === "toggleSidebarShortcut") {
    if (state.hostEl && state.sidebarVisible) {
      setSidebarVisible(false);
      sendResponse({ status: "success", sidebarVisible: false });
      return false;
    }
    openSidebar((ok) => sendResponse({ status: ok ? "success" : "unsupported", sidebarVisible: ok }));
    return true;
  }

  // Popup "Open sidebar" / "Hide sidebar" and the background's first open.
  if (req.action === "show-sidebar" || req.action === "hide-sidebar") {
    if (req.action === "hide-sidebar") {
      if (state.hostEl) setSidebarVisible(false);
      sendResponse({ status: "success", sidebarVisible: false });
      return false;
    }
    openSidebar((ok) => sendResponse({ status: ok ? "success" : "unsupported", sidebarVisible: ok }));
    return true;
  }

  // Command palette command (open-command-palette).
  if (req.action === "open-command-palette") {
    openSidebar((ok) => {
      if (ok) openCommandPalette();
      sendResponse({ status: ok ? "success" : "unsupported" });
    });
    return true;
  }

  if (req.action === "activate-tool") {
    openSidebar((ok) => {
      if (!ok) { sendResponse({ status: "unsupported" }); return; }
      activateTool(req.tool);
      sendResponse({ status: "success" });
    });
    return true;
  }

  // permissions.html granted what the active tool asked for: start it again.
  if (req.action === "permission-granted") {
    if (typeof req.tool === "string" && state.activeTool === req.tool) activateTool(req.tool);
    sendResponse({ status: "success" });
    return false;
  }

  if (req.action === "getActiveTool") {
    sendResponse({ activeTool: state.activeTool, sidebarVisible: !!(state.hostEl && state.sidebarVisible) });
    return false;
  }

  if (req.action === "toggleTool") {
    openSidebar((ok) => {
      if (!ok) { sendResponse({ status: "unsupported", isActive: false }); return; }
      if (state.activeTool === req.tool) {
        deactivateCurrentTool();
        sendResponse({ status: "success", isActive: false });
      } else {
        activateTool(req.tool);
        sendResponse({ status: "success", isActive: true });
      }
    });
    return true;
  }
  return false;
});
