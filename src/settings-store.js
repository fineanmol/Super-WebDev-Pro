// Single source of truth for user settings. The Settings modal writes these
// keys to chrome.storage.local; tools read the live values through getSetting().
export const DEFAULT_SETTINGS = {
  // Off by default: the sidebar opens on demand (toolbar popup, keyboard
  // command, command palette) instead of appearing on every site.
  autoShowSidebar: false,
  sidebarPosition: "right",
  colorFormat: "rgb",
  colorAutoCopy: true,
  extractBgImages: true,
  extractMetaTags: true,
  screenshotFormat: "png",
  screenshotAutoDownload: true,
  exportInlineCSS: true,
  cssHighlightBoxModel: true,
  deleteConfirm: true
};

const current = { ...DEFAULT_SETTINGS };
let initialised = false;

export function initSettings() {
  if (initialised) return;
  initialised = true;
  try {
    chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS), (res) => {
      if (chrome.runtime.lastError || !res) return;
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (res[key] !== undefined) current[key] = res[key];
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      for (const [key, change] of Object.entries(changes)) {
        if (!(key in DEFAULT_SETTINGS)) continue;
        current[key] = change.newValue === undefined ? DEFAULT_SETTINGS[key] : change.newValue;
      }
    });
  } catch (e) {
    // Extension context invalidated (e.g. after an update); keep defaults.
  }
}

export function getSetting(key) {
  return key in current ? current[key] : undefined;
}
