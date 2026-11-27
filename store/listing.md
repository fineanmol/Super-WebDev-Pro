# Chrome Web Store listing: Pagewright

Copy for the Developer Dashboard. Every claim here matches the code in `src/features/` as of
version 1.0.0. If a tool changes, update this file, `README.md` and `PRIVACY.md` together.

---

## Item name (max 75)

```
Pagewright — Web Developer Toolkit
```

> Name chosen to avoid the existing paid "Pagewright" extension. Search evidence is recorded in
> `store/checklist.md`, item 1.

## Summary / short description (max 132)

Same text as the manifest `description` (128 characters):

```
Free web dev toolkit: inspect and edit CSS, pick colors, swap fonts, measure, export elements, grab images and take screenshots.
```

## Category and language

- Category: **Developer Tools**
- Language: English

## Detailed description

```
Pagewright puts a set of design and front-end tools in a sidebar on the page you're working on. Inspect a button's CSS, change it, measure the gap next to it, grab its color and export it, without opening DevTools.

Everything runs in your browser. There's no account, no server and no tracking.

INSPECT AND EDIT
• CSS Inspector: hover to see an element's tag, classes and box, click to view and edit its styles live, then copy the CSS.
• Text Editor: click any text on the page and rewrite it in place, with a list of your edits and a reset.
• Move Element: drag elements around (or nudge them with the arrow keys) to try out layouts, and undo each move.
• Delete Element: hide distracting or blocking elements, and bring them back from the history list.
• Image Swap: replace any image with a URL or a file from your computer.
• Export Element: save an element as a standalone HTML file with its computed CSS, or open it in CodePen.

COLORS AND FONTS
• Color Picker: Chrome's eyedropper for any pixel on screen, with HEX, RGB and HSL values and auto-copy.
• Color Palette: the most-used text and background colors on the page, ready to copy.
• List Fonts: every font family on the page and how many elements use it.
• Font Changer: preview the page in popular Google Fonts (Roboto, Inter, Montserrat, Playfair Display, Poppins, Open Sans, Lora, Source Code Pro).

LAYOUT AND CAPTURE
• Page Ruler: crosshair guides and click-and-drag measurement in pixels.
• Page Outliner: outline every element to see how a layout is built.
• Responsive Viewer: see the page side by side at phone, tablet and desktop sizes (iPhone SE, iPhone 14 Pro and Pro Max, Pixel 7, iPad Mini, iPad Pro, MacBook Air, 1080p). Works on sites that normally refuse to be framed: while the viewer is open, frame-blocking headers are removed from its own previews in that tab only.
• Extract Images: list every image, favicon, Open Graph image and CSS background on the page, filter by type and size, and download them.
• Screenshot: capture the visible part of the page.

DIAGNOSTICS
• Tech Stack: spots common frameworks and services such as React, Next.js, Vue, Angular, jQuery, WordPress, Shopify, Tailwind CSS, Bootstrap, Google Analytics and Stripe.
• SEO Meta: title, meta description, canonical URL, a search-result preview and the heading outline.
• A11y Audit (accessibility check): flags low color contrast (WCAG AA), images without alt text, buttons and links without an accessible name, form fields without labels, skipped heading levels, duplicate ids, a missing page language and blocked zoom.

WORKS THE WAY YOU DO
• The sidebar stays out of the way until you ask for it: open it from the toolbar button, with Ctrl+Shift+E (Cmd+Shift+E on Mac), or turn on Auto-show in Settings to have it on every page.
• Command palette (Alt+Shift+K) to jump to any tool by name.
• Collapse or expand the sidebar; the choice is remembered.
• Dock the sidebar on the left or right; the choice is remembered.
• The sidebar lives in a Shadow DOM, so it doesn't pick up or change the page's styles.

PRIVACY
Pagewright has no server and collects nothing. Your preferences stay in Chrome's local storage on your device. A few tools reach a third party only when you use them: Font Changer loads fonts from Google Fonts, and "Export to CodePen" sends the selected element's code to CodePen. Full policy: https://github.com/fineanmol/Super-WebDev-Pro/blob/main/PRIVACY.md

Open source under the MIT License: https://github.com/fineanmol/Super-WebDev-Pro
```

Notes on the copy:

- Don't add competitor names (VisBug, CSS Peeper, ColorZilla...) to the description. The Web Store
  treats them as keyword spam.
- Don't reintroduce "50+ tools", "1,100+ fonts", Firefox support, or tap-target checks.
  None of them exists in the code.

## Single purpose (Privacy practices tab)

```
Pagewright helps web developers and designers inspect, measure and temporarily adjust the design of the web page they are viewing. Every tool (CSS inspection and editing, colors, fonts, measuring, layout outlines, element export, image extraction, screenshots and page diagnostics) serves that one purpose and works only on the current page.
```

## Permission justifications (Privacy practices tab)

**Host permission (`<all_urls>`) and the content script on all URLs**

```
The toolkit's sidebar and tools run inside whichever website the developer is working on, so the content script must be able to load on any site. The host permission also lets the screenshot tool call chrome.tabs.captureVisibleTab when the user clicks its button inside the page's sidebar; activeTab is not granted for clicks in page UI, so without the host permission the capture fails. Page content is only read locally to display results to the user and is never transmitted.
```

**scripting**

```
Used with chrome.scripting.executeScript to add the extension's own bundled content script (dist/content.js) to tabs that were already open when the extension was installed, and when the user opens a tool from the toolbar popup on such a tab. This saves the user from reloading every tab. When the user opens the Tech Stack tool, it also runs a small function bundled in background.js in the page's main world to read whether well-known library globals exist (for example window.React or jQuery.fn.jquery) and their version strings; only short strings are returned and nothing leaves the browser. No remote code is executed.
```

**storage**

```
Stores the user's preferences locally (whether the sidebar is on, whether it shows automatically on every page, whether it was left collapsed, which side it is docked to, tool settings such as color format and auto-copy, and the last few colors picked with the Color Picker) with chrome.storage.local. Nothing is synced or sent off the device.
```

**downloads**

```
Saves files the user explicitly asks to download: images from the Extract Images tool and screenshots. Files go into a "Pagewright" folder in the user's Downloads directory. Only http(s), blob: and data:image URLs with image or text file types are accepted.
```

**declarativeNetRequestWithHostAccess**

```
Used only by the Responsive Viewer, which shows the current page side by side at several device sizes inside iframes. Many sites send X-Frame-Options or a Content-Security-Policy frame-ancestors directive, which makes those preview frames blank. When the user opens the viewer, the service worker adds one session rule that removes the X-Frame-Options and Content-Security-Policy response headers, limited to sub_frame requests, to the tab where the viewer is open (tabIds), and to the current page's own origin. The rule is deleted when the viewer closes, when the tab navigates or closes, and stale rules are cleaned up when the service worker starts. The top-level page and all other tabs are never affected. No request is blocked, redirected or read, and nothing is recorded or sent anywhere.
```

## Remote code

```
No, I am not using remote code.
```

All JavaScript is bundled in the package. Font Changer adds a Google Fonts stylesheet `<link>` to
the page; that's CSS loaded by the page, not code executed by the extension.

## Data usage (Privacy practices tab)

Tick **none** of the data categories. The extension doesn't collect or transmit:
personally identifiable information, health, financial, authentication, personal communications,
location, web history, user activity or website content.

Certify all three statements:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

Privacy policy URL: publish `privacy-policy.html` (for example with GitHub Pages) or link to
`https://github.com/fineanmol/Super-WebDev-Pro/blob/main/PRIVACY.md`. The two files have the same text.

## Links

- Homepage: https://github.com/fineanmol/Super-WebDev-Pro
- Support: https://github.com/fineanmol/Super-WebDev-Pro/issues
