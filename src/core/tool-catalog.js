// Tool catalog: the metadata half of the tool registry (see tool-registry.js).
//
// Plain data with no imports, so the same file feeds the content script (via
// tool-registry.js), the toolbar popup and the permissions page (both through
// the dist/catalog.js bundle) without pulling the content bundle into them.
//
// Entry fields
//   id          kebab-case tool id; the sidebar button is #sbtn-<id> and the
//               popup button is #<id>. Never rename an id (layouts store them).
//   name        display name used everywhere (sidebar tooltip, popup, command
//               palette, drawer title, "<name> on" toast).
//   category    one of CATEGORIES (below).
//   group       owner group for new tools: dev | design | seo | data | util.
//               Background handlers for the tool live in
//               background/handlers/<group>.js.
//   icon        inline 24x24 stroke SVG (see svg()).
//   keywords    extra words the command palette and popup search match.
//   permissions optional manifest permissions the tool needs at runtime
//               (subset of OPTIONAL_PERMISSIONS); requested on first use.
//   description one sentence; shown in Settings > Sidebar and on the
//               permissions page.
//   system      true for entries that are not in the customizable tool list
//               (Settings has its own fixed sidebar button).

export const CATEGORIES = [
  { id: "Inspect", short: "Insp" },
  { id: "Design", short: "Design" },
  { id: "Typography", short: "Type" },
  { id: "Layout", short: "Layout" },
  { id: "Capture", short: "Capt" },
  { id: "Developer", short: "Dev" },
  { id: "SEO", short: "SEO" },
  { id: "Performance", short: "Perf" },
  { id: "Content", short: "Text" },
  { id: "Data", short: "Data" },
  { id: "Media", short: "Media" },
  { id: "Utility", short: "Util" },
  { id: "Productivity", short: "Tasks" },
];

// Optional permissions a tool may ask for at runtime (manifest
// "optional_permissions"). Nothing here is granted at install time.
export const OPTIONAL_PERMISSIONS = ["cookies", "tabs", "browsingData", "userScripts"];

// Why each optional permission is needed, shown on the permissions page.
export const PERMISSION_INFO = {
  cookies: {
    label: "Cookies",
    why: "Read, edit and delete the cookies of the site you are on, so you can debug sessions and consent banners.",
  },
  tabs: {
    label: "Tabs",
    why: "See the titles and addresses of your open tabs, so the tool can list, group, save and reopen them.",
  },
  browsingData: {
    label: "Browsing data",
    why: "Clear cache, cookies, storage and history for a site when you press Clear. Nothing is read or sent anywhere.",
  },
  userScripts: {
    label: "User scripts",
    why: "Run the JavaScript and CSS snippets you write on the sites you choose. Chrome also asks you to turn on \"Allow user scripts\" for Inspectr.",
  },
};

const svg = (inner) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

// Order matters: it is the command palette's default order (and the order of
// tools inside each sidebar category until the user reorders them).
export const TOOL_CATALOG = [
  // ---- Original toolkit -----------------------------------------------------
  {
    id: "css-inspector", name: "CSS Inspector", category: "Inspect",
    keywords: "styles computed inspect element box model",
    description: "Hover any element to see its styles, box model and fonts; edit CSS live.",
    icon: svg('<circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>'),
  },
  {
    id: "live-text-editor", name: "Text Editor", category: "Inspect",
    keywords: "copy content edit text wording",
    description: "Edit any text on the page in place to try out copy.",
    icon: svg('<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>'),
  },
  {
    id: "fonts-changer", name: "Font Changer", category: "Typography",
    keywords: "typography google fonts swap font",
    description: "Swap the page font to compare typefaces.",
    icon: svg('<polyline points="4 7 4 4 20 4 20 7"></polyline><line x1="9" y1="20" x2="15" y2="20"></line><line x1="12" y1="4" x2="12" y2="20"></line>'),
  },
  {
    id: "list-fonts", name: "List Fonts", category: "Typography",
    keywords: "typography fonts list families weights",
    description: "List every font family, weight and size the page uses.",
    icon: svg('<line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line>'),
  },
  {
    id: "color-picker", name: "Color Picker", category: "Design",
    keywords: "eyedropper colour pick hex",
    description: "Pick any color on screen with an eyedropper.",
    icon: svg('<path d="m2 22 1-1h3l9-9"></path><path d="M3 21v-3l9-9"></path><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"></path>'),
  },
  {
    id: "color-palette", name: "Color Palette", category: "Design",
    keywords: "colours contrast palette swatches",
    description: "Collect the page's colors with contrast checks.",
    icon: svg('<circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"></circle><line x1="12" y1="2" x2="12" y2="5"></line><line x1="12" y1="19" x2="12" y2="22"></line><line x1="2" y1="12" x2="5" y2="12"></line><line x1="19" y1="12" x2="22" y2="12"></line>'),
  },
  {
    id: "move-element", name: "Move Element", category: "Inspect",
    keywords: "drag reposition",
    description: "Drag elements around to try a different layout.",
    icon: svg('<polyline points="5 9 2 12 5 15"></polyline><polyline points="9 5 12 2 15 5"></polyline><polyline points="15 19 12 22 9 19"></polyline><polyline points="19 9 22 12 19 15"></polyline><line x1="2" y1="12" x2="22" y2="12"></line><line x1="12" y1="2" x2="12" y2="22"></line>'),
  },
  {
    id: "delete-element", name: "Delete Element", category: "Inspect",
    keywords: "remove hide zap",
    description: "Click elements to remove them, with undo.",
    icon: svg('<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>'),
  },
  {
    id: "export-element", name: "Export Element", category: "Capture",
    keywords: "html codepen copy component",
    description: "Export an element as HTML and CSS or open it in CodePen.",
    icon: svg('<polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline><line x1="14" y1="4" x2="10" y2="20"></line>'),
  },
  {
    id: "extract-images", name: "Extract Images", category: "Capture",
    keywords: "download media assets svg",
    description: "List and download every image, SVG and background image.",
    icon: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line>'),
  },
  {
    id: "page-ruler", name: "Page Ruler", category: "Layout",
    keywords: "measure distance diagnostics pixels",
    description: "Measure distances and element sizes in pixels.",
    icon: svg('<path d="M2 12h20M2 6l4 6-4 6M22 6l-4 6 4 6"></path>'),
  },
  {
    id: "page-outliner", name: "Page Outliner", category: "Layout",
    keywords: "outline layout boxes diagnostics",
    description: "Outline every element to see the page structure.",
    icon: svg('<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="9" y1="3" x2="9" y2="21"></line><line x1="15" y1="3" x2="15" y2="21"></line>'),
  },
  {
    id: "image-replacer", name: "Image Swap", category: "Design",
    keywords: "replace image placeholder",
    description: "Replace images on the page with your own.",
    icon: svg('<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline>'),
  },
  {
    id: "take-screenshot", name: "Screenshot", category: "Capture",
    keywords: "capture full page region element",
    description: "Capture the visible area, full page, an element or a region.",
    icon: svg('<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle>'),
  },
  {
    id: "responsive-viewer", name: "Responsive Viewer", category: "Layout",
    keywords: "devices mobile tablet breakpoints diagnostics",
    description: "Preview the page on several device sizes side by side.",
    icon: svg('<rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line>'),
  },
  {
    id: "tech-stack", name: "Tech Stack", category: "Developer",
    keywords: "detector frameworks libraries wappalyzer diagnostics",
    description: "Detect the frameworks, libraries and services a site uses.",
    icon: svg('<polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline>'),
  },
  {
    id: "seo-meta", name: "SEO Meta", category: "SEO",
    keywords: "meta tags open graph headings diagnostics",
    description: "Review title, description, headings and Open Graph tags.",
    icon: svg('<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line>'),
  },
  {
    id: "a11y-audit", name: "A11y Audit", category: "Inspect",
    keywords: "accessibility wcag contrast aria diagnostics",
    description: "Audit contrast, labels, headings and landmarks.",
    icon: svg('<circle cx="12" cy="8" r="4"></circle><path d="M6 20v-2a6 6 0 0 1 12 0v2"></path>'),
  },
  {
    id: "settings", name: "Settings", category: "Utility", system: true,
    keywords: "preferences options customize sidebar",
    description: "Preferences, sidebar layout and tool defaults.",
    icon: svg('<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>'),
  },

  // ---- Developer (group: dev) -----------------------------------------------
  {
    id: "api-tester", name: "API Tester", category: "Developer", group: "dev",
    keywords: "rest http request fetch postman endpoint",
    description: "Send HTTP requests and inspect responses without leaving the page.",
    icon: svg('<line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>'),
  },
  {
    id: "cookie-editor", name: "Cookie Editor", category: "Developer", group: "dev",
    keywords: "cookies session consent edit delete",
    permissions: ["cookies"],
    description: "View, edit, add and delete the cookies of the current site.",
    icon: svg('<path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5"></path><path d="M8.5 8.5v.01"></path><path d="M16 15.5v.01"></path><path d="M12 12v.01"></path><path d="M11 17v.01"></path><path d="M7 14v.01"></path>'),
  },
  {
    id: "storage-inspector", name: "Storage Inspector", category: "Developer", group: "dev",
    keywords: "localstorage sessionstorage indexeddb storage keys",
    description: "Browse and edit localStorage, sessionStorage and IndexedDB.",
    icon: svg('<ellipse cx="12" cy="5" rx="9" ry="3"></ellipse><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>'),
  },
  {
    id: "layout-tools", name: "Layout Tools", category: "Developer", group: "dev",
    keywords: "flexbox css grid debug box model margin padding gap areas",
    description: "See the box model on hover and overlay every flexbox and CSS grid layout.",
    icon: svg('<rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line>'),
  },
  {
    id: "code-injection", name: "Code Injection", category: "Developer", group: "dev",
    keywords: "javascript css html snippet userscript inject custom",
    permissions: ["userScripts"],
    description: "Apply your own CSS, HTML and JavaScript snippets to chosen sites.",
    icon: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><polyline points="10 13 8 15 10 17"></polyline><polyline points="14 13 16 15 14 17"></polyline>'),
  },
  {
    id: "json-formatter", name: "JSON Formatter", category: "Developer", group: "dev",
    keywords: "json pretty print beautify validate tree",
    description: "Pretty-print, validate and explore JSON.",
    icon: svg('<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5a2 2 0 0 0 2 2h1"></path><path d="M16 21h1a2 2 0 0 0 2-2v-5a2 2 0 0 1 2-2 2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"></path>'),
  },
  {
    id: "page-toggles", name: "Page Toggles", category: "Developer", group: "dev",
    keywords: "disable css images animations hidden alt outline sticky switch",
    description: "Switch page CSS, images, animations and more on and off.",
    icon: svg('<rect x="1" y="5" width="22" height="14" rx="7" ry="7"></rect><circle cx="16" cy="12" r="3"></circle>'),
  },

  // ---- Design (group: design) -----------------------------------------------
  {
    id: "dark-mode", name: "Dark Mode", category: "Design", group: "design",
    keywords: "night theme invert dark dim sepia",
    description: "Preview any site with a dark theme.",
    icon: svg('<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>'),
  },
  {
    id: "pattern-background", name: "Pattern Background", category: "Design", group: "design",
    keywords: "css pattern texture background generator dots stripes checkerboard",
    description: "Generate CSS background patterns and try them on the page.",
    icon: svg('<rect x="3" y="3" width="18" height="18" rx="2"></rect><path d="M3 9l6-6"></path><path d="M3 15L15 3"></path><path d="M9 21L21 9"></path><path d="M15 21l6-6"></path>'),
  },
  {
    id: "design-prompt", name: "Design Prompt", category: "Design", group: "design",
    keywords: "describe style tokens brief prompt markdown spacing",
    description: "Turn the page's colors, type and spacing into a reusable design brief.",
    icon: svg('<path d="M15 4V2"></path><path d="M15 16v-2"></path><path d="M8 9h2"></path><path d="M20 9h2"></path><path d="M17.8 11.8L19 13"></path><path d="M15 9h.01"></path><path d="M17.8 6.2L19 5"></path><path d="M3 21l9-9"></path><path d="M12.2 6.2L11 5"></path>'),
  },
  {
    id: "google-fonts", name: "Google Fonts", category: "Typography", group: "design",
    keywords: "webfont typeface preview pairing",
    description: "Preview Google Fonts on the page and copy the embed code.",
    icon: svg('<path d="M4 20l5-14 5 14"></path><line x1="5.8" y1="15" x2="12.2" y2="15"></line><circle cx="18" cy="16.5" r="2.5"></circle><line x1="20.5" y1="14" x2="20.5" y2="20"></line>'),
  },
  {
    id: "grid-overlay", name: "Grid Overlay", category: "Design", group: "design",
    keywords: "columns baseline guides gutter bootstrap 8pt",
    description: "Overlay a column and baseline grid to check alignment.",
    icon: svg('<rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="7.5" y1="3" x2="7.5" y2="21"></line><line x1="12" y1="3" x2="12" y2="21"></line><line x1="16.5" y1="3" x2="16.5" y2="21"></line>'),
  },
  {
    id: "vision-simulator", name: "Vision Simulator", category: "Design", group: "design",
    keywords: "color blindness colorblind deuteranopia protanopia tritanopia achromatopsia blur low vision accessibility",
    description: "Simulate color blindness and low vision on the page.",
    icon: svg('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>'),
  },

  // ---- SEO & performance (group: seo) ---------------------------------------
  {
    id: "social-preview", name: "Social Preview", category: "SEO", group: "seo",
    keywords: "open graph twitter card facebook linkedin share",
    description: "Preview how the page looks when shared on social networks.",
    icon: svg('<circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>'),
  },
  {
    id: "broken-links", name: "Broken Link Checker", category: "SEO", group: "seo",
    keywords: "404 dead links status check",
    description: "Check every link on the page and flag broken ones.",
    icon: svg('<path d="M18.84 12.25l1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M5.17 11.75l-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71"></path><line x1="8" y1="2" x2="8" y2="5"></line><line x1="2" y1="8" x2="5" y2="8"></line><line x1="16" y1="19" x2="16" y2="22"></line><line x1="19" y1="16" x2="22" y2="16"></line>'),
  },
  {
    id: "redirect-path", name: "Redirect Path", category: "SEO", group: "seo",
    keywords: "301 302 redirect chain status headers",
    description: "Show the redirect chain and status codes for the page.",
    icon: svg('<polyline points="15 14 20 9 15 4"></polyline><path d="M4 20v-7a4 4 0 0 1 4-4h12"></path>'),
  },
  {
    id: "page-speed", name: "Page Speed", category: "Performance", group: "seo",
    keywords: "web vitals lcp cls inp performance timing",
    description: "Measure Core Web Vitals and load timings.",
    icon: svg('<path d="M12 14l4-4"></path><path d="M3.34 19a10 10 0 1 1 17.32 0"></path>'),
  },
  {
    id: "email-finder", name: "Email Finder", category: "SEO", group: "seo",
    keywords: "contact mailto addresses extract phone telephone social profiles",
    description: "Find the emails, phone numbers and social profiles published on the page.",
    icon: svg('<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline>'),
  },

  // ---- Data, content & media (group: data) ----------------------------------
  {
    id: "table-capture", name: "Table Capture", category: "Data", group: "data",
    keywords: "table csv excel xlsx tsv json markdown grid export copy sheets",
    description: "Export tables and ARIA grids to CSV, Excel, JSON or Markdown, or copy them into Sheets.",
    icon: svg('<rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="12" y1="9" x2="12" y2="21"></line>'),
  },
  {
    id: "web-scraper", name: "Web Scraper", category: "Data", group: "data",
    keywords: "scrape extract selector list csv json excel recipe",
    description: "Click one item to extract every similar one as CSV, JSON or Excel, and save recipes per site.",
    icon: svg('<path d="M3 7V5a2 2 0 0 1 2-2h2"></path><path d="M17 3h2a2 2 0 0 1 2 2v2"></path><path d="M21 17v2a2 2 0 0 1-2 2h-2"></path><path d="M7 21H5a2 2 0 0 1-2-2v-2"></path><line x1="7" y1="12" x2="17" y2="12"></line>'),
  },
  {
    id: "page-to-markdown", name: "Page to Markdown", category: "Content", group: "data",
    keywords: "markdown md gfm convert copy article",
    description: "Convert the main article, the whole page or any element to clean Markdown.",
    icon: svg('<rect x="2" y="5" width="20" height="14" rx="2"></rect><path d="M6 15V9l3 3 3-3v6"></path><path d="M17 9v6"></path><path d="M15 13l2 2 2-2"></path>'),
  },
  {
    id: "reader-mode", name: "Reader Mode", category: "Content", group: "data",
    keywords: "read article distraction free clean focus",
    description: "Read the main article in a clean, adjustable view with reading time.",
    icon: svg('<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>'),
  },
  {
    id: "save-pdf", name: "Save as PDF", category: "Content", group: "data",
    keywords: "pdf print export document clean",
    description: "Print a clean PDF of the page, its main content or a single element.",
    icon: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline>'),
  },
  {
    id: "picture-in-picture", name: "Picture-in-Picture", category: "Media", group: "data",
    keywords: "pip video float window popout",
    description: "Pop any video, or any element, out into a floating window.",
    icon: svg('<rect x="2" y="4" width="20" height="16" rx="2"></rect><rect x="12" y="12" width="7" height="5" rx="1"></rect>'),
  },

  // ---- Utility & productivity (group: util) ---------------------------------
  {
    id: "qr-code", name: "QR Code", category: "Utility", group: "util",
    keywords: "qr barcode share mobile wifi vcard contact png svg",
    description: "Make a QR code for the page, text, Wi-Fi, a contact or an email.",
    icon: svg('<rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect><path d="M14 14h3v3h-3z"></path><path d="M21 14v.01"></path><path d="M21 21h-4v-4"></path><path d="M14 21v.01"></path>'),
  },
  {
    id: "encoder-decoder", name: "Encoder / Decoder", category: "Utility", group: "util",
    keywords: "base64 url encode decode jwt hash escape md5 sha256 hex unicode uuid timestamp",
    description: "Encode, decode and hash text; read JWTs; make UUIDs and convert timestamps.",
    icon: svg('<polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path>'),
  },
  {
    id: "regex-tester", name: "Regex Tester", category: "Utility", group: "util",
    keywords: "regular expression regexp match pattern replace groups",
    description: "Test regular expressions against text or the page.",
    icon: svg('<path d="M17 3v10"></path><path d="M12.67 5.5l8.66 5"></path><path d="M12.67 10.5l8.66-5"></path><rect x="3" y="15" width="6" height="6" rx="1"></rect>'),
  },
  {
    id: "form-filler", name: "Form Filler", category: "Utility", group: "util",
    keywords: "fill forms fake test data inputs autofill profiles",
    description: "Fill the forms on the page with realistic test data.",
    icon: svg('<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1"></rect><path d="M9 12h6"></path><path d="M9 16h6"></path>'),
  },
  {
    id: "utm-builder", name: "UTM Builder", category: "Utility", group: "util",
    keywords: "utm campaign tracking parameters url analytics",
    description: "Build campaign URLs with UTM parameters.",
    icon: svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>'),
  },
  {
    id: "todo-tasks", name: "Todo Tasks", category: "Productivity", group: "util",
    keywords: "todo checklist tasks notes priorities due",
    description: "To-do lists for each site and for everywhere, with priorities and due dates.",
    icon: svg('<polyline points="9 11 12 14 22 4"></polyline><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>'),
  },
  {
    id: "sticky-notes", name: "Sticky Notes", category: "Productivity", group: "util",
    keywords: "notes annotate comment memo",
    description: "Pin notes onto pages; they come back when you return.",
    icon: svg('<path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5z"></path><path d="M15 3v6h6"></path>'),
  },
  {
    id: "tab-manager", name: "Tab Manager", category: "Productivity", group: "util",
    keywords: "tabs sessions group save windows duplicates",
    permissions: ["tabs"],
    description: "List, search, group and save your open tabs.",
    icon: svg('<rect x="2" y="7" width="20" height="14" rx="2"></rect><path d="M2 11h20"></path><path d="M6 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"></path>'),
  },
  {
    id: "multi-url", name: "Open Multiple URLs", category: "Productivity", group: "util",
    keywords: "bulk open links list batch extract",
    description: "Open a list of URLs in new tabs at once.",
    icon: svg('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line>'),
  },
  {
    id: "clear-data", name: "Clear Browsing Data", category: "Utility", group: "util",
    keywords: "cache cookies storage history clear site data",
    permissions: ["browsingData"],
    description: "Clear the cache, cookies and storage of the current site.",
    icon: svg('<path d="M20 20H7L3 16a1.5 1.5 0 0 1 0-2.1L13.4 3.5a1.5 1.5 0 0 1 2.1 0l5 5a1.5 1.5 0 0 1 0 2.1L11 20"></path><line x1="8" y1="9" x2="15" y2="16"></line>'),
  },
].map((t) => ({ keywords: "", permissions: [], description: "", system: false, ...t }));

// The classic toolkit stays one click away out of the box: these start pinned
// in Favorites (in this order); every other tool lives in its category group.
export const DEFAULT_FAVORITES = [
  "css-inspector", "live-text-editor", "export-element", "image-replacer",
  "color-picker", "color-palette", "fonts-changer", "list-fonts",
  "page-ruler", "page-outliner", "move-element", "delete-element",
  "extract-images", "take-screenshot", "tech-stack", "seo-meta",
  "a11y-audit", "responsive-viewer",
];

const BY_ID = new Map(TOOL_CATALOG.map((t) => [t.id, t]));

export function getToolMeta(id) {
  return BY_ID.get(id) || null;
}

export function toolName(id) {
  const t = BY_ID.get(id);
  return t ? t.name : String(id || "").replace(/-/g, " ");
}

export function categoryShort(category) {
  const c = CATEGORIES.find((x) => x.id === category);
  return c ? c.short : category;
}

// ---------------------------------------------------------------------------
// Search (command palette and popup). Every word of the query must match the
// name, id, category or keywords; results keep catalog order within a rank,
// and name matches rank above keyword-only matches.
// ---------------------------------------------------------------------------
export function searchTools(query, tools = TOOL_CATALOG) {
  const words = String(query || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return tools.slice();
  const scored = [];
  tools.forEach((t, i) => {
    const name = t.name.toLowerCase();
    const hay = `${name} ${t.id} ${t.category.toLowerCase()} ${t.keywords.toLowerCase()}`;
    if (!words.every((w) => hay.includes(w))) return;
    const q = words.join(" ");
    let rank = 3;
    if (name.startsWith(q)) rank = 0;
    else if (name.includes(q)) rank = 1;
    else if (words.every((w) => name.includes(w) || t.id.includes(w))) rank = 2;
    scored.push({ t, i, rank });
  });
  scored.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return scored.map((s) => s.t);
}

// ---------------------------------------------------------------------------
// Sidebar layout (chrome.storage.local "toolLayout").
//   favorites: [id]                     pinned tools, in order
//   hidden:    [id]                     tools removed from the sidebar/popup
//   expanded:  [category]               category groups the user opened
//   order:     { [category]: [id] }     custom order inside a category
// Pure functions: the content script, popup and tests share them.
// ---------------------------------------------------------------------------
export const LAYOUT_KEY = "toolLayout";

export const LISTED_TOOLS = TOOL_CATALOG.filter((t) => !t.system);
const LISTED_IDS = new Set(LISTED_TOOLS.map((t) => t.id));
const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));

export function defaultLayout() {
  return { favorites: DEFAULT_FAVORITES.slice(), hidden: [], expanded: [], order: {} };
}

const uniqIds = (arr) => {
  const out = [];
  if (!Array.isArray(arr)) return out;
  for (const id of arr) if (typeof id === "string" && LISTED_IDS.has(id) && !out.includes(id)) out.push(id);
  return out;
};

export function normalizeLayout(raw) {
  if (!raw || typeof raw !== "object") return defaultLayout();
  const favorites = Array.isArray(raw.favorites) ? uniqIds(raw.favorites) : DEFAULT_FAVORITES.slice();
  const hidden = uniqIds(raw.hidden);
  const expanded = Array.isArray(raw.expanded) ? raw.expanded.filter((c, i, a) => CATEGORY_IDS.has(c) && a.indexOf(c) === i) : [];
  const order = {};
  if (raw.order && typeof raw.order === "object") {
    for (const c of CATEGORIES) {
      const ids = uniqIds(raw.order[c.id]).filter((id) => BY_ID.get(id).category === c.id);
      if (ids.length) order[c.id] = ids;
    }
  }
  return { favorites, hidden, expanded, order };
}

// What the sidebar and popup show, in order: Favorites first, then one group
// per category (empty groups dropped). Hidden tools are left out unless
// { includeHidden: true }.
export function computeLayout(rawLayout, { includeHidden = false } = {}) {
  const layout = normalizeLayout(rawLayout);
  const hidden = new Set(includeHidden ? [] : layout.hidden);
  const favorites = layout.favorites.filter((id) => !hidden.has(id));
  const favSet = new Set(layout.favorites);
  const groups = [];
  for (const c of CATEGORIES) {
    const custom = layout.order[c.id] || [];
    const members = LISTED_TOOLS.filter((t) => t.category === c.id).map((t) => t.id);
    const ordered = [...custom.filter((id) => members.includes(id)), ...members.filter((id) => !custom.includes(id))];
    const ids = ordered.filter((id) => !favSet.has(id) && !hidden.has(id));
    if (ids.length) groups.push({ category: c.id, short: c.short, ids, expanded: layout.expanded.includes(c.id) });
  }
  return { favorites, groups, layout };
}

// Section a tool currently sits in: "favorites" or its category.
export function sectionOf(layout, id) {
  return normalizeLayout(layout).favorites.includes(id) ? "favorites" : (BY_ID.get(id) || {}).category;
}

// Ordered ids of a section (hidden tools included so moves keep their slot).
export function sectionIds(layout, section) {
  const l = normalizeLayout(layout);
  if (section === "favorites") return l.favorites.slice();
  const g = computeLayout(l, { includeHidden: true }).groups.find((x) => x.category === section);
  return g ? g.ids.slice() : [];
}

function withSectionOrder(l, section, ids) {
  if (section === "favorites") return { ...l, favorites: ids };
  return { ...l, order: { ...l.order, [section]: ids } };
}

export function togglePin(layout, id) {
  const l = normalizeLayout(layout);
  if (!LISTED_IDS.has(id)) return l;
  const favorites = l.favorites.includes(id) ? l.favorites.filter((x) => x !== id) : [...l.favorites, id];
  return { ...l, favorites, hidden: l.hidden.filter((x) => x !== id) };
}

export function setHidden(layout, id, hide) {
  const l = normalizeLayout(layout);
  if (!LISTED_IDS.has(id)) return l;
  const hidden = l.hidden.filter((x) => x !== id);
  if (hide) hidden.push(id);
  return { ...l, hidden };
}

// Move one step up (-1) or down (+1) inside its section.
export function moveTool(layout, id, delta) {
  const l = normalizeLayout(layout);
  const section = sectionOf(l, id);
  const ids = sectionIds(l, section);
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return l;
  ids.splice(from, 1);
  ids.splice(to, 0, id);
  return withSectionOrder(l, section, ids);
}

// Drop `id` before `beforeId` (or at the end of `section` when beforeId is
// null). Dropping into Favorites pins; dropping a favorite into its own
// category unpins. A tool cannot move into another tool's category.
export function placeTool(layout, id, section, beforeId = null) {
  let l = normalizeLayout(layout);
  const meta = BY_ID.get(id);
  if (!meta || !LISTED_IDS.has(id)) return l;
  if (section !== "favorites" && section !== meta.category) return l;
  const current = sectionOf(l, id);
  if (current !== section) {
    l = togglePin(l, id); // pin or unpin
  }
  const ids = sectionIds(l, section).filter((x) => x !== id);
  const at = beforeId && ids.includes(beforeId) ? ids.indexOf(beforeId) : ids.length;
  ids.splice(at, 0, id);
  return withSectionOrder(l, section, ids);
}

export function setExpanded(layout, category, expanded) {
  const l = normalizeLayout(layout);
  if (!CATEGORY_IDS.has(category)) return l;
  const list = l.expanded.filter((c) => c !== category);
  if (expanded) list.push(category);
  return { ...l, expanded: list };
}
