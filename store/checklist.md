# Submission checklist

1. ~~Decide on the name.~~ **Resolved: Pagewright** (item name "Pagewright — Web Developer
   Toolkit"). The old name "SuperDev Pro" collides with an existing paid extension. Candidates were
   searched on the Chrome Web Store and the web (November 2026):
   - **Pagewright** (chosen): no Chrome Web Store or Firefox add-on with this name. The only
     same-named product found is a small MIT Markdown book editor on GitHub (Mavengence/pagewright),
     a different category. Nearest store name is "WebWright", an AI browsing agent, which is a
     different word and product.
   - PageScope: Konica Minolta's printer software brand ("PageScope Web Connection"), plus
     "Page-oscope by MobileMoxie" on the store. Rejected.
   - DevDock: at least four store extensions already use it (one is a dev toolkit in the side
     panel). Rejected.
   - Inspekt: two store extensions, "INSPEKT" (front-end debugging) and "Inspekt | Website Design
     Inspector". Rejected.
   - Pagesmith: Pagesmith.ai, a paid AI website builder. Rejected.

   Before the first upload, search the store once more for "Pagewright", since listings change.
   Renamed everywhere user-visible (manifest, popup, welcome page, sidebar, About, downloads folder
   `Downloads/Pagewright/`, docs, package `pagewright.zip`). Internal ids such as
   `super-webdev-hud-host` and the GitHub repository URL are unchanged.
2. Bump `version` in `manifest.json` (and `package.json`) for every upload.
3. `npm ci && npm run package`. The command builds `dist/content.js`, writes `pagewright.zip` and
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
