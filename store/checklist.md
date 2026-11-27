# Submission checklist

1. ~~Decide on the name.~~ **Resolved: Inspectr** (item name "Inspectr — Web Developer
   Toolkit"), with the Graphite & Signal Teal palette. Names searched on the Chrome Web Store and
   the web (November 2026):
   - **Inspectr** (chosen): no Chrome Web Store extension with this name turned up.
   - Inspecta: rejected. "Inspecta – visual QA and CSS editor" (inspecta.design) is a featured
     store extension in the same category (CSS inspect/edit, eyedropper, distance measuring).
   - Inspecto, Inspectra, Inspex, InspectX: rejected, existing store extensions.
   - SuperDev Pro (original) and Inspectr (first rename) were dropped: the first collides with a
     paid extension, the second was not liked.

   Before the first upload, search the store once more for "Inspectr", since listings change.
   Renamed everywhere user-visible (manifest, popup, welcome page, sidebar, About, downloads folder
   `Downloads/Inspectr/`, docs, package `inspectr.zip`). Internal ids such as
   `super-webdev-hud-host` and the GitHub repository URL are unchanged.
2. Bump `version` in `manifest.json` (and `package.json`) for every upload.
3. `npm ci && npm run package`. The command builds `dist/content.js`, writes `inspectr.zip` and
   prints its contents. The archive must contain only:
   `manifest.json`, `background.js`, `popup.html`, `popup.js`, `styles.css`, `welcome.html`,
   `welcome.js`, `privacy-policy.html`, `dist/content.js`, `assets/*.png`.
4. Load the unpacked folder in `chrome://extensions`, check the service worker shows no errors, and
   try the popup on a normal site and on a `chrome://` page.
5. Run `npm run test:e2e`.
6. Publish the privacy policy at a public URL (GitHub Pages or the repo's `PRIVACY.md`).
7. Fill the dashboard from `store/listing.md`: description, single purpose, permission
   justifications (including `declarativeNetRequestWithHostAccess` for the Responsive Viewer),
   remote code "No", data usage (nothing ticked), privacy policy URL.
8. Upload the screenshots and promo tile described in `store/screenshots.md`.
9. Set visibility. Consider "Unlisted" for a first review round.
