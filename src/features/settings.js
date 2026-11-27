import { state } from '../state.js';
import { DEFAULT_SETTINGS } from '../settings-store.js';
import { openDrawer, closeDrawer } from '../ui/drawer.js';
import { ensureHUD } from '../ui/hud.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, updateInspectorTooltip, isHUDElement } from '../ui/highlight.js';
import { deactivateCurrentTool, trackListener } from '../core/tool-manager.js';
import { formatElementSelector, getFirstFontFamily, hexToRgb, rgbToHsl, extractColor, escapeHTML } from '../utils.js';
import { TOOL_REGISTRY } from '../core/tool-registry.js';
import { computeLayout, togglePin, setHidden, moveTool, setExpanded, CATEGORIES } from '../core/tool-catalog.js';
import { getLayout, loadLayout, updateLayout, resetLayout, onLayoutChange } from '../core/tool-layout.js';

const defaultSettings = DEFAULT_SETTINGS;

// Settings panes — keyed by a stable tab id (NOT button text, which contains
// SVG markup and whitespace and is unreliable to match on).
const contentPanes = {
  "about": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">About Inspectr</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 20px 0;">52 tools for inspecting, editing, measuring and capturing any web page, right where you browse. Pin favourites, hide what you don't use and reorder the sidebar under the Sidebar tab. Version <span data-about-version>-</span>.</p>
    <div style="display:grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap:10px; margin-bottom:16px;">
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">Inspect &amp; edit</div>
        <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.5;">CSS Inspector, Text Editor, Export Element, Image Swap, Move and Delete Element, Layout Tools, Page Toggles.</div>
      </div>
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">Colors, fonts &amp; design</div>
        <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.5;">Eyedropper, color palette with contrast checks, font list, Font Changer, Google Fonts, Dark Mode, Grid Overlay, Pattern Background, Vision Simulator, Design Prompt.</div>
      </div>
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">Layout &amp; capture</div>
        <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.5;">Page Ruler, Page Outliner, Responsive Viewer, Extract Images, visible-area, full-page, element and region screenshots, Save as PDF, Picture in Picture, Reader Mode.</div>
      </div>
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">Developer</div>
        <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.5;">API Tester, Cookie Editor, Storage Inspector, Code Injection, JSON Formatter, Regex Tester, Encoder / Decoder, Form Filler.</div>
      </div>
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">SEO &amp; performance</div>
        <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.5;">SEO Meta, Social Preview, Broken Link Checker, Redirect Path, Page Speed, Tech Stack, accessibility audit, Email Finder, UTM Builder.</div>
      </div>
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">Data &amp; productivity</div>
        <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.5;">Table Capture, Web Scraper, Page to Markdown, QR Code, Tab Manager, Open Multiple URLs, Clear Browsing Data, Todo Tasks, Sticky Notes.</div>
      </div>
    </div>
    <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px 14px; font-size: 12px; color: var(--text-secondary); line-height: 1.6;">
      <div><strong style="color:#fff;">Keyboard:</strong> <kbd>Ctrl+Shift+E</kbd> (<kbd>Cmd+Shift+E</kbd> on Mac) opens or hides the sidebar on any page and <kbd>Alt+Shift+K</kbd> opens the command palette. While the sidebar is showing, <kbd>Ctrl/Cmd+Shift+P</kbd> also opens the palette, and <kbd>Esc</kbd> closes the active tool. Change keys at chrome://extensions/shortcuts.</div>
      <div style="margin-top:8px;"><strong style="color:#fff;">Privacy:</strong> everything runs in your browser. Inspectr has no account, no analytics and sends nothing to a server.</div>
      <div style="margin-top:8px;"><a href="https://github.com/fineanmol/Super-WebDev-Pro/issues" target="_blank" rel="noopener noreferrer" style="color: var(--accent-purple);">Report a problem or suggest a feature</a></div>
    </div>
  `,
  "appearance": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Appearance</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Customize the look and feel of the toolbar.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:16px;">
        <div>
          <div style="font-weight:500; font-size:14px; margin-bottom:4px;">Sidebar Position</div>
          <div style="font-size:12px; color:var(--text-secondary);">Default docking side for the main HUD.</div>
        </div>
        <select data-setting="sidebarPosition" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#fff; border-radius:6px; padding:6px 12px; outline:none;">
          <option value="right">Right (Default)</option>
          <option value="left">Left</option>
        </select>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; gap:16px; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:16px;">
        <div>
          <div style="font-weight:500; font-size:14px; margin-bottom:4px;">Show the sidebar on every page</div>
          <div style="font-size:12px; color:var(--text-secondary);">Off: the sidebar opens only when you ask for it (toolbar icon, Ctrl+Shift+E / Cmd+Shift+E, or the command palette).</div>
        </div>
        <label style="display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; white-space:nowrap;">
          <input type="checkbox" data-setting="autoShowSidebar" /> Auto-show
        </label>
      </div>

      <div style="margin-top:24px; padding-top:16px; border-top:1px solid rgba(255,255,255,0.08);">
        <div style="font-weight:600; font-size:14px; margin-bottom:4px; color:#ef4444;">Deactivate Extension</div>
        <div style="font-size:12px; color:var(--text-secondary); margin-bottom:12px;">Close the toolbar and stop it from showing by itself until you open it again with Ctrl+Shift+E (Cmd+Shift+E on Mac) or the extension popup.</div>
        <button id="settings-deactivate-btn" style="background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); color:#ef4444; border-radius:6px; padding:8px 16px; font-size:12px; font-weight:600; cursor:pointer; transition:background 0.2s;">
          Turn Off Toolbar
        </button>
      </div>
    </div>
  `,
  "color-picker": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Color Picker Settings</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configure how colors are extracted and copied.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:16px;">
        <div>
          <div style="font-weight:500; font-size:14px; margin-bottom:4px;">Default Color Format</div>
          <div style="font-size:12px; color:var(--text-secondary);">Format shown and copied by the Color Picker and Color Palette.</div>
        </div>
        <select data-setting="colorFormat" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#fff; border-radius:6px; padding:6px 12px; outline:none;">
          <option value="hex">HEX (#FFFFFF)</option>
          <option value="rgb">RGB (rgb(255,255,255))</option>
          <option value="hsl">HSL (hsl(0,0%,100%))</option>
        </select>
      </div>
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="colorAutoCopy" /> Auto-copy the picked color to the clipboard
      </label>
    </div>
  `,
  "extract-images": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Extract Images</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configure media scraping defaults.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="extractBgImages" /> Capture background-image CSS properties
      </label>
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="extractMetaTags" /> Capture Favicons & OG Meta tags
      </label>
    </div>
  `,
  "screenshot": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Screenshot Settings</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Manage image capture quality and format.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:16px;">
        <div>
          <div style="font-weight:500; font-size:14px; margin-bottom:4px;">Format</div>
        </div>
        <select data-setting="screenshotFormat" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#fff; border-radius:6px; padding:6px 12px; outline:none;">
          <option value="png">PNG (High Quality)</option>
          <option value="jpeg">JPEG (Smaller Size)</option>
          <option value="webp">WebP</option>
        </select>
      </div>
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="screenshotAutoDownload" /> Download automatically after each capture
      </label>
    </div>
  `,
  "export-element": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Export Element</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configure element bundle extraction.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="exportInlineCSS" /> Inline computed CSS on the element and its children (off: one class rule for the root only)
      </label>
    </div>
  `,
  "css-inspector": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">CSS Inspector</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configure layout overlays and property formats.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="cssHighlightBoxModel" /> Show margin and padding (box model) on hover
      </label>
    </div>
  `,
  "delete-element": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Delete Element</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configuration for element deletion tool.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="deleteConfirm" /> Ask for a second click before removing large containers
      </label>
    </div>
  `
};

const defaultContent = `
  <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; color:var(--text-secondary); opacity:0.5;">
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" style="margin-bottom:16px;"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
    <div style="font-size:16px; font-weight:500;">Settings panel under construction</div>
    <div style="font-size:12px; margin-top:8px;">Detailed configuration options coming soon.</div>
  </div>
`;

function initPaneSettings(p, tabId) {
  if (tabId === "about") {
    const v = p.querySelector("[data-about-version]");
    try { if (v) v.textContent = chrome.runtime.getManifest().version; } catch (e) { /* context gone */ }
    return; // Informational pane — no interactive settings.
  }

  if (tabId === "appearance") {
    const deactBtn = p.querySelector("#settings-deactivate-btn");
    if (deactBtn) {
      deactBtn.onclick = () => {
        import("../ui/hud.js").then(m => m.destroyHUD());
      };
    }
  }

  const elements = p.querySelectorAll("[data-setting]");
  if (elements.length === 0) return;

  const keys = Array.from(elements).map(el => el.getAttribute("data-setting"));
  chrome.storage.local.get(keys, (res) => {
    elements.forEach(el => {
      const key = el.getAttribute("data-setting");
      const savedVal = res[key];
      const defaultVal = defaultSettings[key];
      const currentVal = savedVal !== undefined ? savedVal : defaultVal;

      if (el.type === "checkbox") {
        el.checked = !!currentVal;
      } else if (el.tagName === "SELECT") {
        el.value = currentVal;
      }

      el.onchange = () => {
        const val = el.type === "checkbox" ? el.checked : el.value;
        chrome.storage.local.set({ [key]: val }, () => {
          showToast("Setting saved");
          if (key === "sidebarPosition") {
            import("../ui/hud.js").then(m => m.setSidebarPosition(val));
          }
        });
      };
    });
  });
}

// Sidebar navigation items: stable id + label + icon.
const NAV_ITEMS = [
  { id: "about", label: "About", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple)" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>` },
  { id: "appearance", label: "Appearance", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0ea5e9" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path></svg>` },
  { id: "sidebar", label: "Sidebar", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="15" y1="3" x2="15" y2="21"></line><line x1="18" y1="8" x2="18" y2="8.01"></line><line x1="18" y1="12" x2="18" y2="12.01"></line></svg>` },
  { id: "css-inspector", label: "CSS Inspector", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0ea5e9" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>` },
  { id: "color-picker", label: "Color Picker", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"></path><path d="M3 21v-3l9-9"></path><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"></path></svg>` },
  { id: "screenshot", label: "Screenshot", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#06b6d4" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>` },
  { id: "export-element", label: "Export Element", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline><line x1="14" y1="4" x2="10" y2="20"></line></svg>` },
  { id: "extract-images", label: "Extract Images", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#eab308" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>` },
  { id: "delete-element", label: "Delete Element", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>` }
];

function renderPane(modal, tabId) {
  const pane = modal.querySelector("#settings-content-pane");
  pane.dataset.tab = tabId;
  if (tabId === "sidebar") {
    renderSidebarPane(pane);
    return;
  }
  pane.innerHTML = contentPanes[tabId] || defaultContent;
  initPaneSettings(pane, tabId);
}

// ---------------------------------------------------------------------------
// Settings > Sidebar: favorites, visibility, order and groups. Writes the same
// "toolLayout" the sidebar's right-click menu and drag and drop use.
// ---------------------------------------------------------------------------
const STAR = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
const UP = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"></polyline></svg>';
const DOWN = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';

function layoutRowHTML(tool, ids, i, isFav, isHidden) {
  const name = escapeHTML(tool.name);
  return `
    <div class="layout-row${isHidden ? " is-hidden" : ""}" data-tool="${tool.id}">
      <span class="layout-icon">${tool.icon}</span>
      <span class="layout-name">${name}</span>
      <button type="button" class="layout-btn layout-pin${isFav ? " on" : ""}" data-act="pin" aria-pressed="${isFav}" title="${isFav ? "Remove from Favorites" : "Add to Favorites"}" aria-label="Favorite: ${name}">${STAR}</button>
      <button type="button" class="layout-btn" data-act="up" title="Move up" aria-label="Move ${name} up"${i <= 0 ? " disabled" : ""}>${UP}</button>
      <button type="button" class="layout-btn" data-act="down" title="Move down" aria-label="Move ${name} down"${i >= ids.length - 1 ? " disabled" : ""}>${DOWN}</button>
      <label class="layout-show"><input type="checkbox" data-act="show"${isHidden ? "" : " checked"}> Show</label>
    </div>`;
}

function renderSidebarPane(pane) {
  const layout = getLayout();
  const { favorites, groups } = computeLayout(layout, { includeHidden: true });
  const hidden = new Set(layout.hidden);
  const byId = new Map(TOOL_REGISTRY.map((t) => [t.id, t]));
  const section = (title, ids, isFav, category = null, open = false) => `
    <section class="layout-section" data-section="${escapeHTML(category || "favorites")}">
      <div class="layout-section-head">
        <h3>${escapeHTML(title)} <span class="layout-count">${ids.length}</span></h3>
        ${category ? `<label class="layout-show"><input type="checkbox" data-act="expand" data-category="${escapeHTML(category)}"${open ? " checked" : ""}> Open in sidebar</label>` : ""}
      </div>
      ${ids.length ? ids.map((id, i) => layoutRowHTML(byId.get(id), ids, i, isFav, hidden.has(id))).join("") : `<div class="layout-empty">No favorites yet. Star a tool below or right-click it in the sidebar.</div>`}
    </section>`;
  pane.innerHTML = `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Sidebar</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0;">Pin your favorite tools to the top, hide the ones you never use and choose the order. In the sidebar itself, right-click (or press and hold) a button for the same options, drag buttons to reorder them, and click a group label to open or close it. Hidden tools stay in the command palette.</p>
    <div class="layout-actions">
      <button type="button" class="layout-action" id="layout-expand-all">Open all groups</button>
      <button type="button" class="layout-action" id="layout-collapse-all">Close all groups</button>
      <button type="button" class="layout-action layout-reset" id="layout-reset">Reset to default</button>
    </div>
    <div class="layout-sections">
      ${section("Favorites", favorites, true)}
      ${groups.map((g) => section(g.category, g.ids, false, g.category, g.expanded)).join("")}
    </div>`;
}

function wireSidebarPane(pane) {
  if (pane.__layoutWired) return;
  pane.__layoutWired = true;
  pane.addEventListener("click", (e) => {
    if (pane.dataset.tab !== "sidebar") return;
    if (e.target.closest("#layout-reset")) { resetLayout(); showToast("Sidebar layout reset"); return; }
    if (e.target.closest("#layout-expand-all")) { updateLayout((l) => ({ ...l, expanded: CATEGORIES.map((c) => c.id) })); return; }
    if (e.target.closest("#layout-collapse-all")) { updateLayout((l) => ({ ...l, expanded: [] })); return; }
    const btn = e.target.closest(".layout-btn");
    const row = btn && btn.closest(".layout-row");
    if (!row || btn.disabled) return;
    const id = row.dataset.tool;
    const act = btn.dataset.act;
    if (act === "pin") updateLayout(togglePin, id);
    else if (act === "up") updateLayout(moveTool, id, -1);
    else if (act === "down") updateLayout(moveTool, id, 1);
    const again = pane.querySelector(`.layout-row[data-tool="${id}"] .layout-btn[data-act="${act}"]:not([disabled])`);
    if (again) again.focus({ preventScroll: true });
  });
  pane.addEventListener("change", (e) => {
    if (pane.dataset.tab !== "sidebar") return;
    const input = e.target;
    if (input.dataset.act === "show") {
      const id = input.closest(".layout-row").dataset.tool;
      if (!input.checked && state.activeTool === id) deactivateCurrentTool({ quiet: true });
      updateLayout(setHidden, id, !input.checked);
    } else if (input.dataset.act === "expand") {
      updateLayout(setExpanded, input.dataset.category, input.checked);
    }
  });
  onLayoutChange(() => {
    if (pane.isConnected && pane.dataset.tab === "sidebar") {
      const scroll = pane.scrollTop;
      renderSidebarPane(pane);
      pane.scrollTop = scroll;
    }
  });
}

// Open Settings on a given tab (used by the sidebar menu's "Customize").
export function showSettingsTab(tabId) {
  const modal = state.shadowRoot && state.shadowRoot.getElementById("settings-modal-overlay");
  if (!modal) return;
  selectNav(modal, tabId);
}

function selectNav(modal, tabId) {
  modal.querySelectorAll(".settings-nav-btn").forEach((b) => {
    const on = b.getAttribute("data-tab") === tabId;
    b.classList.toggle("active", on);
    b.style.background = on ? "rgba(255,255,255,0.05)" : "none";
    b.style.color = on ? "#fff" : "var(--text-secondary)";
  });
  renderPane(modal, tabId);
}

export function setupSettings() {
    let modal = state.shadowRoot.getElementById("settings-modal-overlay");
    if (modal) {
      // Modal already built — just re-show it and reset to the first (About) tab.
      modal.style.display = "flex";
      const navBtns = modal.querySelectorAll(".settings-nav-btn");
      navBtns.forEach(b => {
        const isFirst = b.getAttribute("data-tab") === "about";
        b.classList.toggle("active", isFirst);
        b.style.background = isFirst ? "rgba(255,255,255,0.05)" : "none";
        b.style.color = isFirst ? "#fff" : "var(--text-secondary)";
      });
      renderPane(modal, "about");
      return;
    }

    modal = document.createElement("div");
    modal.id = "settings-modal-overlay";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Settings");
    modal.style.position = "fixed";
    modal.style.inset = "0";
    modal.style.zIndex = "2147483647";
    modal.style.background = "rgba(10, 10, 15, 0.95)";
    modal.style.display = "flex";
    modal.style.flexDirection = "column";
    modal.style.fontFamily = "var(--font-primary)";
    modal.style.color = "var(--text-primary)";
    modal.style.backdropFilter = "blur(12px)";

    const navHTML = NAV_ITEMS.map((item, i) => `
      <button class="settings-nav-btn ${i === 0 ? "active" : ""}" data-tab="${item.id}" style="background:${i === 0 ? "rgba(255,255,255,0.05)" : "none"}; color:${i === 0 ? "#fff" : "var(--text-secondary)"}; border:none; padding:10px 20px; text-align:left; font-size:13px; font-weight:500; display:flex; align-items:center; gap:12px; cursor:pointer;">
        ${item.icon}
        ${item.label}
      </button>
    `).join("");

    modal.innerHTML = `
      <div style="display: flex; align-items: center; padding: 12px 24px; border-bottom: 1px solid rgba(255,255,255,0.08);">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:8px; opacity:0.8;"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
        <span style="font-size: 16px; font-weight: 600;">Settings</span>
        <div style="width:6px; height:6px; background:#4ade80; border-radius:50%; margin-left:8px; box-shadow:0 0 8px #4ade80;"></div>
        <button id="settings-close-btn" aria-label="Close settings" title="Close (Esc)" style="margin-left:auto; background:none; border:none; color:var(--text-secondary); cursor:pointer; padding:4px;">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
      </div>
      <div style="display: flex; flex: 1; overflow: hidden;">
        <div style="width: 250px; border-right: 1px solid rgba(255,255,255,0.08); display: flex; flex-direction: column; overflow-y: auto; padding: 16px 0;">
          <div style="padding: 0 20px; font-size: 12px; font-weight: 700; color: var(--text-secondary); letter-spacing: 1px; margin-bottom: 12px;">
            SETTINGS
          </div>
          ${navHTML}
        </div>
        <div id="settings-content-pane" style="flex: 1; padding: 40px; overflow-y: auto; display:flex; flex-direction:column; gap:24px;">
          <!-- Content injects here -->
        </div>
      </div>
    `;
    state.shadowRoot.appendChild(modal);

    wireSidebarPane(modal.querySelector("#settings-content-pane"));
    loadLayout(() => {});
    renderPane(modal, "about");

    const navBtns = modal.querySelectorAll(".settings-nav-btn");
    navBtns.forEach(btn => {
      btn.onclick = () => {
        navBtns.forEach(b => {
          b.classList.remove("active");
          b.style.background = "none";
          b.style.color = "var(--text-secondary)";
        });
        btn.classList.add("active");
        btn.style.background = "rgba(255,255,255,0.05)";
        btn.style.color = "#fff";
        renderPane(modal, btn.getAttribute("data-tab"));
      };
    });

    modal.querySelector("#settings-close-btn").onclick = () => {
      modal.style.display = "none";
      deactivateCurrentTool();
    };
  }
