import { state } from '../state.js';
import { openDrawer, closeDrawer } from '../ui/drawer.js';
import { ensureHUD } from '../ui/hud.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, updateInspectorTooltip, isHUDElement } from '../ui/highlight.js';
import { deactivateCurrentTool, trackListener } from '../core/tool-manager.js';
import { formatElementSelector, getFirstFontFamily, hexToRgb, rgbToHsl, extractColor } from '../utils.js';

export   function openDashboardDrawer() {
    const welcomeHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px;">Welcome to Inspectr</div>
        <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
          Your web developer toolbox is ready. Inspect designs, edit copy, view typography, query technology stacks, and execute visual audits directly on the webpage.
        </p>
      </div>
      <div class="audit-card audit-success" style="margin-top:12px;">
        <div style="font-size: 12px; font-weight: 700; color:#4ade80; margin-bottom: 4px;">✅ Every tool included</div>
        <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
          Every tool is free to use — no account or license required.
        </p>
      </div>
      <div style="margin-top: 16px;">
        <span style="font-size: 12px; color: var(--text-secondary); display: block; margin-bottom: 8px; font-weight:700;">Quick Instructions:</span>
        <p style="font-size: 12px; line-height: 1.5; color: var(--text-secondary); margin: 0;">
          • Click any tool on the sidebar to open its panel.
          <br>• <b>Ctrl+Shift+E</b> (Cmd+Shift+E on Mac) opens or hides this sidebar on any page.
          <br>• <b>Alt+Shift+K</b> opens the Command Palette from anywhere; <b>Ctrl/Cmd+Shift+P</b> works too while the sidebar is showing.
          <br>• Press <b>Esc</b> to turn off the active tool.
          <br>• Switch the dock side (left / right) with the dock button, or make the sidebar show on every page in Settings.
        </p>
      </div>
    `;
    openDrawer("Dashboard", "Developer toolbar overview", welcomeHTML);
  }

  // 3. Font Changer

