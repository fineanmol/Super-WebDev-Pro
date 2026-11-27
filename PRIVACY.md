# Privacy Policy for Pagewright

*Last updated: November 27, 2026*

Pagewright ("the extension") is a set of web-developer tools that runs inside your browser on the page you are viewing. This policy describes exactly what the extension does with data. If the behaviour of the extension changes, this policy is updated in the same release.

## Summary

- The extension has no server. The developer does not receive, collect, store, sell or share any data about you or the pages you visit.
- No analytics, tracking, advertising or crash reporting is included.
- No remote code is loaded. All extension code ships inside the package.
- A few tools contact a third-party service, but only when you use that specific feature. They are listed in "Requests made when you use certain tools" below.

## Data the extension reads

To work, the tools read the content and styles of the page you are viewing (for example element CSS, fonts, colors, image URLs, meta tags, and the scripts a page loads for tech-stack detection). This happens locally, in the page, and only to show you the result. None of it is transmitted by the extension.

## Data stored on your device

The extension uses `chrome.storage.local` to remember a small number of preferences on your device:

- whether the sidebar is turned on (`hudEnabled`);
- whether the sidebar should appear by itself on every page you load (`autoShowSidebar`, off by default);
- whether the sidebar was last left collapsed or expanded (`sidebarCollapsed`);
- which side of the page the sidebar is docked to (`sidebarPosition`);
- your tool settings (`colorFormat`, `colorAutoCopy`, `extractBgImages`, `extractMetaTags`, `screenshotFormat`, `screenshotAutoDownload`, `exportInlineCSS`, `cssHighlightBoxModel`, `deleteConfirm`);
- the last colors you picked with the Color Picker (`colorHistory`, up to a short list of color values).

These values are not synced to your Google account and are not sent anywhere. Removing the extension deletes them.

Edits you make with the tools (changed CSS or text, moved, hidden or swapped elements) exist only in the open page and are gone when you reload it.

## Screenshots, downloads and the clipboard

- **Screenshots** of the visible part of the tab are captured with Chrome's `tabs.captureVisibleTab` API when you press the capture button, and shown to you in a preview. They are kept in memory only, written to disk only if you save them, and never uploaded.
- **Downloads**: images you download with the image extractor are saved through Chrome's downloads API into a `Pagewright` folder inside your Downloads folder. Chrome fetches each image from the server that hosts it, exactly as if you had saved it yourself. An element you export as an HTML file is saved as a normal browser download.
- **Copy** buttons write the value you chose (a color, a CSS rule, an image URL) to your clipboard. The extension never reads your clipboard.

## Requests made when you use certain tools

These features contact a third party only when you use them:

- **Font Changer**: when you apply a font, the page loads that font from Google Fonts (`fonts.googleapis.com` and `fonts.gstatic.com`). Google receives the request, including your IP address and browser details, under the [Google Privacy Policy](https://policies.google.com/privacy).
- **Export to CodePen**: clicking "Export to CodePen" sends the HTML and CSS of the element you selected to `codepen.io` and opens CodePen in a new tab. CodePen's own terms and privacy policy apply.
- **Image Swap with a URL**: if you replace an image with a web address, the page loads the image from that address.
- **Responsive Viewer**: previews load the current page again inside frames, so the website you are viewing receives those requests. Many sites send headers (`X-Frame-Options`, `Content-Security-Policy`) that forbid being shown in a frame. While the viewer is open, the extension removes those two response headers, and only from the preview frames: the rule applies to frame requests in that one tab, to the page's own site only. It is removed when you close the viewer, navigate the tab or close it. The top-level page and every other tab keep their headers. Nothing about these requests is recorded or sent anywhere.
- **Open image**: opening an extracted image in a new tab loads it from its original server.

Images you swap in from a local file are read in the browser and are not uploaded.

## Permissions

| Permission | Why it is needed |
| :--- | :--- |
| Access to all sites (`<all_urls>` host permission and content script) | The sidebar and its tools run on whichever website you are working on, and the screenshot tool captures the visible tab when you press its button inside the sidebar. |
| `scripting` | Adds the toolkit to tabs that were already open when you installed the extension (or when you first use it on such a tab), so you don't have to reload them. When you open Tech Stack, it also reads which known libraries the page has loaded (for example React or jQuery) and their version numbers. That check runs on your device and nothing is sent anywhere. |
| `storage` | Remembers the preferences listed above on your device. |
| `downloads` | Saves the images you download with the image extractor (and screenshots you choose to save) to your Downloads folder. |
| `declarativeNetRequestWithHostAccess` | Used only by the Responsive Viewer. While the viewer is open, it removes the `X-Frame-Options` and `Content-Security-Policy` headers from the viewer's own preview frames (frame requests to the current page's site, in that tab only), so sites that refuse framing can still be previewed. The rule is deleted when the viewer closes, the tab navigates or the tab closes. It does not block, redirect or read any request, and it never touches the top-level page or other tabs. |

## Children

The extension is a developer tool and is not directed at children. It does not knowingly collect information from anyone.

## Changes

Changes to this policy are published with the extension and in its repository, with a new "Last updated" date.

## Limited use

Data is used only to provide the extension's stated features. It is not sold, not used for advertising, and not used to determine creditworthiness or for lending purposes. Use and transfer of user data comply with the Chrome Web Store User Data Policy, including its Limited Use requirements.

## Contact

Questions or deletion requests: <admin@nightowldevelopers.com>, or open an issue at <https://github.com/fineanmol/Super-WebDev-Pro/issues>. The developer cannot delete copies held by third-party services you used (such as CodePen); contact those services directly.
