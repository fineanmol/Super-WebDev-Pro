# Store images plan

The Web Store needs at least one screenshot, and the small promo tile is required for featuring.
Nothing here is produced yet: capture the images after the current round of `src/` fixes lands, so
they show the shipped UI.

## Specs

| Asset | Size | Format | Required |
| :--- | :--- | :--- | :--- |
| Screenshots (1 to 5) | 1280x800 (or 640x400) | PNG or JPEG, no alpha, square corners, no padding | at least 1 |
| Small promo tile | 440x280 | PNG or JPEG | yes, for the listing to look complete |
| Marquee promo tile | 1400x560 | PNG or JPEG | optional |
| Store icon | 128x128 (96x96 artwork, 16px transparent padding) | PNG | yes (`assets/icon128.png`) |

Rules the store enforces: show the real product UI, no misleading claims ("#1", "best"), no
browser or OS chrome needed, and text in the image must be readable at the shown size.

## How to capture

- Use a 1280x800 viewport at device scale factor 1 in headless Chromium with the unpacked
  extension loaded (same setup as `tests/e2e/run.mjs`). Don't screenshot your own desktop.
- Use a neutral demo page you have rights to, for example `tests/fixtures/index.html` served
  locally, or a page you built for the demo. Don't use third-party brands, logos or real customer
  sites.
- Hide personal bookmarks, profile pictures and other tabs. Headless capture avoids them.
- The sidebar no longer appears by itself (Auto-show is off by default). Open it before each shot
  through the popup message path, as the harness does with `env.openSidebar`, or with Ctrl+Shift+E.
- Keep the sidebar docked right in every shot so the set looks consistent.

## Shot list

1. **CSS Inspector** (lead image). Hover a card on the demo page so the box highlight and tooltip
   are visible, with the drawer open showing editable properties. Caption: "Inspect and edit CSS live".
2. **Color tools**. Color Palette drawer open with swatches, plus a Color Picker result showing
   HEX/RGB/HSL. Caption: "Grab any color in HEX, RGB or HSL".
3. **Page Ruler + Outliner**. A measurement box between two elements with the pixel readout.
   Caption: "Measure spacing to the pixel".
4. **Responsive Viewer**. Three device frames side by side. Caption: "Preview phone, tablet and
   desktop at once".
5. **Diagnostics**. Tech Stack or SEO Meta drawer with results on the demo page. Caption: "See the
   stack, meta tags and basic accessibility issues".

Captions are optional overlays; if used, put them in a band at the top of the image, at least 32px
type, and keep the UI underneath unobscured.

## Small promo tile (440x280)

The icon (lightning bolt on the purple gradient) on the left, "Pagewright" and one line such as
"Inspect, measure and tweak any page" on the right, on the dark `#0c0c0e` background used by the
popup. No screenshots in the tile; at this size they're unreadable.
