# Privacy Policy for Inspectr

*Last updated: November 27, 2026*

Inspectr ("the extension") is a set of web-developer tools that runs inside your browser on the page you are viewing. This policy describes exactly what the extension does with data. If the behaviour of the extension changes, this policy is updated in the same release.

## Summary

- The extension has no server. The developer does not receive, collect, store, sell or share any data about you or the pages you visit.
- No analytics, tracking, advertising or crash reporting is included.
- No remote code is loaded. All extension code ships inside the package.
- A few tools contact a third-party service, but only when you use that specific feature. They are listed in "Requests made when you use certain tools" below.

## Data the extension reads

To work, the tools read the content and styles of the page you are viewing (for example element CSS, fonts, colors, image URLs, meta tags, and the scripts a page loads for tech-stack detection). This happens locally, in the page, and only to show you the result. None of it is transmitted by the extension.

## Data stored on your device

The extension uses `chrome.storage.local` to remember your preferences, and what you create with the tools, on your device:

- whether the sidebar is turned on (`hudEnabled`);
- whether the sidebar should appear by itself on every page you load (`autoShowSidebar`, off by default);
- whether the sidebar was last left collapsed or expanded (`sidebarCollapsed`);
- which side of the page the sidebar is docked to (`sidebarPosition`);
- your tool settings (`colorFormat`, `colorAutoCopy`, `extractBgImages`, `extractMetaTags`, `screenshotFormat`, `screenshotAutoDownload`, `exportInlineCSS`, `cssHighlightBoxModel`, `deleteConfirm`);
- the last colors you picked with the Color Picker (`colorHistory`, up to a short list of color values);
- how you arranged the sidebar: favorite tools, hidden tools, their order and which tool groups are open (`toolLayout`);
- what the tools remember between visits, only if you use them: Grid Overlay, Vision Simulator, Pattern Background, Google Fonts, Design Prompt, Page to Markdown, Reader Mode, Save as PDF, Table Capture, QR Code, Encoder / Decoder, Regex Tester, Form Filler, Open Multiple URLs and Todo Tasks keep their last options (`gridOverlaySettings`, `visionSimulatorPrefs`, `patternBackgroundPrefs`, `googleFontsPrefs`, `designPromptPrefs`, `pageToMarkdownPrefs`, `readerPrefs`, `savePdfPrefs`, `tableCapturePrefs`, `qrCodePrefs`, `encoderDecoderPrefs`, `regexTesterPrefs`, `formFillerPrefs`, `multiUrlPrefs`, `todoTasksPrefs`). Some of these hold text you typed into the tool (for example the Regex Tester's pattern and test text);
- content you create with a tool: your Todo Tasks (`todoTasks`), Sticky Notes with the address and title of the page each note belongs to (`stickyNotes`), Form Filler profiles (`formFillerProfiles`), UTM Builder presets and recent links (`utmBuilder`), Web Scraper recipes for each site (`webScraperRecipes`), Code Injection snippets and the sites they apply to (`codeInjection`), and the list of sites you turned Dark Mode on for (`darkModeSites`);
- the API Tester's current request and your last 20 requests (`apiTesterDraft`, `apiTesterHistory`): addresses, headers, bodies and any token or password you enter for authentication, so you can send them again;
- Tab Manager sessions you choose to save: the addresses and titles of the tabs in each session (`tabSessions`).

These values are not synced to your Google account and are not sent anywhere. Removing the extension deletes all of them; the API Tester's history can also be cleared on its own with its Clear button.

Edits you make with the tools (changed CSS or text, moved, hidden or swapped elements) exist only in the open page and are gone when you reload it.

## Screenshots, downloads and the clipboard

- **Screenshots** of the visible part of the tab are captured with Chrome's `tabs.captureVisibleTab` API when you press the capture button, and shown to you in a preview. They are kept in memory only, written to disk only if you save them, and never uploaded.
- **Downloads**: images you download with the image extractor are saved through Chrome's downloads API into a `Inspectr` folder inside your Downloads folder. Chrome fetches each image from the server that hosts it, exactly as if you had saved it yourself. Files you export from the tools (an element as HTML, tables and scraped data, Markdown, JSON and so on) are created in the browser and saved as normal downloads; they are not uploaded.
- **Copy** buttons write the value you chose (a color, a CSS rule, an image URL) to your clipboard. The extension never reads your clipboard.

## Requests made when you use certain tools

These features make network requests only when you use them. The extension never sends what it reads or stores to the developer or to any analytics service:

- **Font Changer**: when you apply a font, the page loads that font from Google Fonts (`fonts.googleapis.com` and `fonts.gstatic.com`). Google receives the request, including your IP address and browser details, under the [Google Privacy Policy](https://policies.google.com/privacy).
- **Export to CodePen**: clicking "Export to CodePen" sends the HTML and CSS of the element you selected to `codepen.io` and opens CodePen in a new tab. CodePen's own terms and privacy policy apply.
- **Image Swap with a URL**: if you replace an image with a web address, the page loads the image from that address.
- **Responsive Viewer**: previews load the current page again inside frames, so the website you are viewing receives those requests. Many sites send headers (`X-Frame-Options`, `Content-Security-Policy`) that forbid being shown in a frame. While the viewer is open, the extension removes those two response headers, and only from the preview frames: the rule applies to frame requests in that one tab, to the page's own site only. It is removed when you close the viewer, navigate the tab or close it. The top-level page and every other tab keep their headers. Nothing about these requests is recorded or sent anywhere.
- **Open image**: opening an extracted image in a new tab loads it from its original server.
- **Google Fonts**: live previews and "Try on page" load font stylesheets and files from Google Fonts (`fonts.googleapis.com` and `fonts.gstatic.com`), under the same Google Privacy Policy. Turn live previews off to browse the built-in list without any request.
- **API Tester**: sends the request you build to the address you enter, from the extension, only when you press Send. Your cookies for that site are included only if you turn that on.
- **Broken Link Checker**: when you start a check, requests each link on the page (a HEAD request, then a GET when the server refuses HEAD) to read its status code. Cookies are sent only if you turn that on.
- **Redirect Path**: when you trace a URL, requests it and each address it redirects to, to show every hop and status code. Cookies are sent only if you turn that on.
- **Social Preview**: loads the page's share image (`og:image` / `twitter:image`) to show it and to check its size and type.
- **Open Multiple URLs** and **Tab Manager**: open the addresses you list or saved, in new tabs.

Images you swap in from a local file are read in the browser and are not uploaded.

## Permissions

| Permission | Why it is needed |
| :--- | :--- |
| Access to all sites (`<all_urls>` host permission and content script) | The sidebar and its tools run on whichever website you are working on, and the screenshot tool captures the visible tab when you press its button inside the sidebar. |
| `scripting` | Adds the toolkit to tabs that were already open when you installed the extension (or when you first use it on such a tab), so you don't have to reload them. When you open Tech Stack, it also reads which known libraries the page has loaded (for example React or jQuery) and their version numbers. That check runs on your device and nothing is sent anywhere. |
| `storage` | Remembers the preferences and the content listed above on your device. |
| `downloads` | Saves the files you ask for into an Inspectr folder in your Downloads: images from the image extractor, screenshots, and Design Prompt briefs. Other exports (for example CSV, JSON, Markdown or HTML files from the data and developer tools) are saved as normal browser downloads. |
| `declarativeNetRequestWithHostAccess` | Used by two tools. The Responsive Viewer removes the `X-Frame-Options` and `Content-Security-Policy` headers from its own preview frames (frame requests to the current page's site, in that tab only), so sites that refuse framing can still be previewed; the rule is deleted when the viewer closes, the tab navigates or the tab closes. Redirect Path adds short-lived rules, for the extension's own trace requests only (never a tab's), that hide the `Location` header and catch the redirect target so each hop's status code can be shown; they are removed as soon as the trace finishes. Neither touches the pages you browse, other tabs or other extensions, and nothing is recorded or sent anywhere. |

### Optional permissions

These are not granted when you install Inspectr. Each one is requested only when you open the tool
that needs it: the tool asks first, and a separate Inspectr page explains the permission before
Chrome shows its own prompt. You can say no (the rest of the toolkit keeps working) and remove a
permission again at any time on that page or at chrome://extensions.

| Optional permission | Requested when you open | Why it is needed |
| :--- | :--- | :--- |
| `cookies` | Cookie Editor | To show, edit, add and delete the cookies of the site you are working on. Cookie values are shown only to you and never sent anywhere. |
| `tabs` | Tab Manager | To list the titles and addresses of your open tabs so you can search, group, save and reopen them. The list stays on your device. |
| `browsingData` | Clear Browsing Data | To clear the cache, cookies, storage or history of a site when you press Clear. It only removes data; nothing is read or sent anywhere. |
| `userScripts` | Code Injection | To run the CSS and JavaScript snippets you write, on the sites you choose. Your snippets stay on your device; Inspectr never downloads code. Chrome also asks you to turn on "Allow user scripts" for Inspectr. |

## Children

The extension is a developer tool and is not directed at children. It does not knowingly collect information from anyone.

## Changes

Changes to this policy are published with the extension and in its repository, with a new "Last updated" date.

## Limited use

Data is used only to provide the extension's stated features. It is not sold, not used for advertising, and not used to determine creditworthiness or for lending purposes. Use and transfer of user data comply with the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Contact

Questions or deletion requests: <admin@nightowldevelopers.com>, or open an issue at <https://github.com/fineanmol/Super-WebDev-Pro/issues>. The developer cannot delete copies held by third-party services you used (such as CodePen); contact those services directly.
