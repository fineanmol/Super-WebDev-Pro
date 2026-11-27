// Tool registry: the single source of truth for every tool in the content
// script. Each entry is
//   { id, name, category, group, icon, keywords, permissions, description,
//     system, setup }
// Metadata comes from tool-catalog.js (plain data, also bundled for the popup
// and the permissions page); `setup` is the tool's entry point, called by
// activateTool() when the user opens the tool. tool-manager.js (activation,
// command palette), hud.js (sidebar) and settings.js (Settings > Sidebar) all
// render from TOOL_REGISTRY.
//
// Adding a tool: add its metadata to TOOL_CATALOG, create
// src/features/<id>.js exporting setup<PascalCaseId>(), and map it in SETUPS.
import { TOOL_CATALOG } from "./tool-catalog.js";

import { setupCSSInspector } from "../features/css-inspector.js";
import { setupLiveTextEditor } from "../features/live-text-editor.js";
import { setupFontsChanger } from "../features/fonts-changer.js";
import { setupListFonts } from "../features/list-fonts.js";
import { setupColorPicker } from "../features/color-picker.js";
import { setupColorPalette } from "../features/color-palette.js";
import { setupExtractImages } from "../features/extract-images.js";
import { setupMoveElement } from "../features/move-element.js";
import { setupDeleteElement } from "../features/delete-element.js";
import { setupExportElement } from "../features/export-element.js";
import { setupPageRuler } from "../features/page-ruler.js";
import { setupPageOutliner } from "../features/page-outliner.js";
import { setupImageReplacer } from "../features/image-replacer.js";
import { setupTakeScreenshot } from "../features/take-screenshot.js";
import { setupResponsiveViewer } from "../features/responsive-viewer.js";
import { setupSettings } from "../features/settings.js";
import { setupTechStack } from "../features/tech-stack.js";
import { setupSeoMeta } from "../features/seo-meta.js";
import { setupA11yAudit } from "../features/a11y-audit.js";

// dev
import { setupApiTester } from "../features/api-tester.js";
import { setupCookieEditor } from "../features/cookie-editor.js";
import { setupStorageInspector } from "../features/storage-inspector.js";
import { setupLayoutTools } from "../features/layout-tools.js";
import { setupCodeInjection } from "../features/code-injection.js";
import { setupJsonFormatter } from "../features/json-formatter.js";
import { setupPageToggles } from "../features/page-toggles.js";
// design
import { setupDarkMode } from "../features/dark-mode.js";
import { setupPatternBackground } from "../features/pattern-background.js";
import { setupDesignPrompt } from "../features/design-prompt.js";
import { setupGoogleFonts } from "../features/google-fonts.js";
import { setupGridOverlay } from "../features/grid-overlay.js";
import { setupVisionSimulator } from "../features/vision-simulator.js";
// seo
import { setupSocialPreview } from "../features/social-preview.js";
import { setupBrokenLinks } from "../features/broken-links.js";
import { setupRedirectPath } from "../features/redirect-path.js";
import { setupPageSpeed } from "../features/page-speed.js";
import { setupEmailFinder } from "../features/email-finder.js";
// data
import { setupTableCapture } from "../features/table-capture.js";
import { setupWebScraper } from "../features/web-scraper.js";
import { setupPageToMarkdown } from "../features/page-to-markdown.js";
import { setupReaderMode } from "../features/reader-mode.js";
import { setupSavePdf } from "../features/save-pdf.js";
import { setupPictureInPicture } from "../features/picture-in-picture.js";
// util
import { setupQrCode } from "../features/qr-code.js";
import { setupEncoderDecoder } from "../features/encoder-decoder.js";
import { setupRegexTester } from "../features/regex-tester.js";
import { setupFormFiller } from "../features/form-filler.js";
import { setupUtmBuilder } from "../features/utm-builder.js";
import { setupTodoTasks } from "../features/todo-tasks.js";
import { setupStickyNotes } from "../features/sticky-notes.js";
import { setupTabManager } from "../features/tab-manager.js";
import { setupMultiUrl } from "../features/multi-url.js";
import { setupClearData } from "../features/clear-data.js";

// Lazy references: nothing runs until activateTool() calls setup().
const SETUPS = {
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
  "settings": setupSettings,

  "api-tester": setupApiTester,
  "cookie-editor": setupCookieEditor,
  "storage-inspector": setupStorageInspector,
  "layout-tools": setupLayoutTools,
  "code-injection": setupCodeInjection,
  "json-formatter": setupJsonFormatter,
  "page-toggles": setupPageToggles,

  "dark-mode": setupDarkMode,
  "pattern-background": setupPatternBackground,
  "design-prompt": setupDesignPrompt,
  "google-fonts": setupGoogleFonts,
  "grid-overlay": setupGridOverlay,
  "vision-simulator": setupVisionSimulator,

  "social-preview": setupSocialPreview,
  "broken-links": setupBrokenLinks,
  "redirect-path": setupRedirectPath,
  "page-speed": setupPageSpeed,
  "email-finder": setupEmailFinder,

  "table-capture": setupTableCapture,
  "web-scraper": setupWebScraper,
  "page-to-markdown": setupPageToMarkdown,
  "reader-mode": setupReaderMode,
  "save-pdf": setupSavePdf,
  "picture-in-picture": setupPictureInPicture,

  "qr-code": setupQrCode,
  "encoder-decoder": setupEncoderDecoder,
  "regex-tester": setupRegexTester,
  "form-filler": setupFormFiller,
  "utm-builder": setupUtmBuilder,
  "todo-tasks": setupTodoTasks,
  "sticky-notes": setupStickyNotes,
  "tab-manager": setupTabManager,
  "multi-url": setupMultiUrl,
  "clear-data": setupClearData,
};

export const TOOL_REGISTRY = TOOL_CATALOG.map((meta) => ({ ...meta, setup: SETUPS[meta.id] || null }));

const BY_ID = new Map(TOOL_REGISTRY.map((t) => [t.id, t]));

export function getTool(id) {
  return BY_ID.get(id) || null;
}

export { toolName } from "./tool-catalog.js";
