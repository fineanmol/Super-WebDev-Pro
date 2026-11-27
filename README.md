# Inspectr — Web Developer Toolkit

[![Manifest Version](https://img.shields.io/badge/manifest-v3-blue.svg?style=flat-square)](#)
[![Bundler](https://img.shields.io/badge/bundler-esbuild-yellow.svg?style=flat-square)](#)
[![License](https://img.shields.io/badge/license-MIT-green.svg?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-chrome%20110%2B-orange.svg?style=flat-square)](#)

Inspectr is a free Chrome extension that puts 52 design and front-end tools in a sidebar on the page you're working on. Inspect and edit CSS, pick colors, measure, export elements, grab images and run quick page diagnostics without opening DevTools. The sidebar lives in a closed Shadow DOM, so it doesn't pick up or change the page's styles, and the page's own scripts can't read or click it.

The sidebar stays hidden until you ask for it, so it never covers the sites you browse. Open it from the toolbar popup (**Open sidebar**, or pick a tool), with `Ctrl`+`Shift`+`E` (`Command`+`Shift`+`E` on macOS), or jump straight to a tool with the command palette (`Alt`+`Shift`+`K`). To have it appear on every page instead, turn on **Show the sidebar on every page** (Auto-show) under **Settings > Appearance**.

Everything runs locally. There's no account, no server and no tracking; see [PRIVACY.md](PRIVACY.md).

---

## 🚀 Tools

### 🔍 Inspect & Edit
* **CSS Inspector**: hover to see an element's tag, classes and box; click to view and edit its styles live, then copy the CSS.
* **Text Editor**: click any text and rewrite it in place, with a list of edits and a reset.
* **Move Element**: drag elements (or nudge them with the arrow keys) and undo each move.
* **Delete Element**: hide elements and restore them from the history list.
* **Image Swap**: replace an image with a URL or a local file.
* **Export Element**: save an element as a standalone HTML file with its computed CSS, or open it in CodePen.

### 🎨 Colors & Typography
* **Color Picker**: Chrome's EyeDropper with HEX, RGB and HSL values and optional auto-copy.
* **Color Palette**: the most-used text and background colors on the page.
* **List Fonts**: every font family on the page and how many elements use it.
* **Font Changer**: preview the page in 8 popular Google Fonts (Roboto, Inter, Montserrat, Playfair Display, Poppins, Open Sans, Lora, Source Code Pro).

### 📏 Layout & Capture
* **Page Ruler**: crosshair guides and click-and-drag pixel measurement.
* **Page Outliner**: outline every element to see how a layout is built.
* **Responsive Viewer**: the page side by side at 8 device sizes (phones, tablets, laptop, 1080p desktop).
* **Extract Images**: images, favicons, Open Graph images and CSS backgrounds, filterable by type and size, with download.
* **Screenshot**: capture the visible part of the page.

### 💻 Diagnostics
* **Tech Stack**: detects common frameworks and services (React, Next.js, Vue, Angular, jQuery, WordPress, Shopify, Tailwind CSS, Bootstrap, Google Analytics, Stripe).
* **SEO Meta**: title, meta description, canonical URL, a search-result preview and the heading outline.
* **A11y Audit** (accessibility check): color contrast (WCAG AA), images without alt text, buttons and links without an accessible name, form fields without labels, heading order, duplicate ids, page language and zoom.

### 🧰 Developer, SEO, content and utilities
* **Developer**: API Tester, Cookie Editor, Storage Inspector, Layout Tools, Code Injection, JSON Formatter, Page Toggles.
* **Design**: Dark Mode, Pattern Background, Design Prompt, Google Fonts, Grid Overlay, Vision Simulator.
* **SEO & performance**: Social Preview, Broken Link Checker, Redirect Path, Page Speed, Email Finder.
* **Data & content**: Table Capture, Web Scraper, Page to Markdown, Reader Mode, Save as PDF, Picture-in-Picture.
* **Utilities**: QR Code, Encoder / Decoder, Regex Tester, Form Filler, UTM Builder, Todo Tasks, Sticky Notes, Tab Manager, Open Multiple URLs, Clear Browsing Data.

Plus a **command palette** to open any tool by name, a **settings** panel, and a sidebar you can dock left or right.

---

## ⌨️ Keyboard Shortcuts

| Action | macOS | Windows / Linux |
| :--- | :--- | :--- |
| **Open or hide the sidebar** | `Command` + `Shift` + `E` | `Ctrl` + `Shift` + `E` |
| **Open the command palette** | `Option` + `Shift` + `K` | `Alt` + `Shift` + `K` |
| **Open the toolbar popup** | `Option` + `Shift` + `S` | `Alt` + `Shift` + `S` |
| **Command palette** (only while the sidebar is showing) | `Command` + `Shift` + `P` | `Ctrl` + `Shift` + `P` |
| **Close the active tool** | `Esc` | `Esc` |

The first three are browser commands; change them at `chrome://extensions/shortcuts`. The palette command also opens the sidebar if it is hidden. While the sidebar is closed, `Ctrl`/`Command`+`Shift`+`P` is left to the page (for example vscode.dev). If another extension already uses a key, Chrome leaves that command unassigned and the popup shows a hint.

---

## 🔐 Permissions

| Permission | Why |
| :--- | :--- |
| Content script and host access on all sites | The sidebar runs on whatever site you're working on; the screenshot tool captures the visible tab from a click inside the sidebar. |
| `scripting` | Adds the toolkit to tabs that were open before installation, so they don't need a reload. |
| `storage` | Keeps preferences (sidebar on/off, auto-show, collapsed state, dock side, sidebar layout, tool settings and each tool's last options), your recent picked colors, and what you create with the tools (notes, tasks, snippets, form profiles, scraper recipes, API Tester history, saved tab sessions) on your device. See PRIVACY.md for the full list of keys. |
| `downloads` | Saves extracted images and screenshots into `Downloads/Inspectr/`. |
| `declarativeNetRequestWithHostAccess` | Lets the Responsive Viewer preview sites that refuse framing. While the viewer is open, one session rule removes `X-Frame-Options` and `Content-Security-Policy` from sub-frame responses of the current page's origin, in that tab only. The rule is removed when the viewer closes, the tab navigates or the tab closes. Redirect Path also adds short-lived rules, limited to the extension's own trace requests, to read each redirect hop; they are removed when the trace ends. |

Four more permissions are optional and never granted at install: `cookies` (Cookie Editor), `tabs` (Tab Manager), `browsingData` (Clear Browsing Data) and `userScripts` (Code Injection). Each is requested only when you open that tool, from an Inspectr page that explains it; see [PRIVACY.md](PRIVACY.md).

The service worker only accepts messages from the extension's own content scripts in a tab, only downloads `http(s)`, `blob:` and `data:image/` URLs with image or text file types, and captures only the requesting tab's window when that tab is active.

---

## 📦 Project Layout

```
Super-WebDev-Pro/
├── manifest.json            # MV3 manifest
├── background.js            # Service worker: screenshots, downloads, shortcuts, first run, viewer frame rule
├── popup.html / popup.js    # Toolbar popup
├── welcome.html / .js       # First-run page
├── privacy-policy.html      # Bundled privacy policy (same text as PRIVACY.md)
├── styles.css               # Popup styles
├── assets/                  # Icons
├── dist/content.js          # esbuild bundle of src/ (generated)
├── src/
│   ├── settings-store.js    # Setting defaults and live values
│   ├── content.js           # Content-script entry and message router
│   ├── state.js             # Shared state
│   ├── utils.js             # Helpers (HTML escaping, color conversion)
│   ├── core/tool-manager.js # Tool registry, activation and command palette
│   ├── ui/                  # Sidebar HUD, drawer, highlight, toast
│   └── features/            # One module per tool
├── tests/                   # Playwright end-to-end tests and fixtures
└── store/                   # Web Store listing copy, image plan, submission checklist
```

---

## ⚙️ Development

Requires Node.js 18+ and npm.

```bash
git clone https://github.com/fineanmol/Super-WebDev-Pro.git
cd Super-WebDev-Pro
npm install

npm run build      # bundle src/ into dist/content.js
npm run watch      # rebuild on change
npm run test:e2e   # headless Chromium end-to-end tests
npm run package    # build and write inspectr.zip for the Web Store, then list its contents
```

Load it in Chrome:
1. Open `chrome://extensions/`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the repository folder.

Chrome doesn't allow extensions on `chrome://` pages or the Chrome Web Store. For local `file://` pages, turn on **Allow access to file URLs** in the extension's details.

---

## 🛡️ License

MIT; see [LICENSE](LICENSE).
