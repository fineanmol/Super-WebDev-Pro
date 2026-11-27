import { state } from '../state.js';
import { openDrawer, closeDrawer } from '../ui/drawer.js';
import { ensureHUD } from '../ui/hud.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, updateInspectorTooltip, isHUDElement } from '../ui/highlight.js';
import { deactivateCurrentTool, trackListener } from '../core/tool-manager.js';
import { escapeHTML, safeImageUrl } from '../utils.js';
import { getSetting } from '../settings-store.js';

export   function setupExtractImages() {
    const imagesMap = new Map();
    let seq = 0;

    // Every URL is resolved against the page and restricted to http(s),
    // blob: and data:image/ before it is listed.
    const addImage = (raw, type, alt = "") => {
      const src = safeImageUrl(raw);
      if (!src) return;
      if (!imagesMap.has(src)) {
        imagesMap.set(src, {
          id: `img-${++seq}`,
          src,
          type,
          alt: alt || "",
          width: 0,
          height: 0,
          sizeClass: "Unknown"
        });
      }
    };

    const srcsetUrls = (srcset) => String(srcset || "")
      .split(/,\s+(?=\S)/)
      .map(c => c.trim().split(/\s+/)[0])
      .filter(Boolean);

    if (getSetting("extractMetaTags")) {
      // 1. Favicons / touch icons
      document.querySelectorAll("link[rel*='icon']").forEach(el => {
        addImage(el.getAttribute("href"), "Favicon");
      });

      // 2. Social preview images (often site-relative)
      document.querySelectorAll("meta[property='og:image'], meta[property='og:image:url'], meta[name='twitter:image'], meta[property='twitter:image']").forEach(el => {
        addImage(el.getAttribute("content"), "OG");
      });
    }

    // 3. <img> tags, including every srcset candidate (2x, wide variants)
    document.querySelectorAll("img").forEach(img => {
      addImage(img.currentSrc || img.getAttribute("src"), "Image", img.alt);
      if (img.getAttribute("src")) addImage(img.getAttribute("src"), "Image", img.alt);
      srcsetUrls(img.getAttribute("srcset")).forEach(u => addImage(u, "Image", img.alt));
    });
    document.querySelectorAll("picture source[srcset]").forEach(srcEl => {
      srcsetUrls(srcEl.getAttribute("srcset")).forEach(u => addImage(u, "Image"));
    });

    // 4. Background images
    if (getSetting("extractBgImages")) {
      document.querySelectorAll("*").forEach(el => {
        if (el.id === "super-webdev-hud-host") return;
        const bg = window.getComputedStyle(el).backgroundImage;
        if (bg && bg !== "none") {
          const re = /url\(\s*(["']?)(.*?)\1\s*\)/g;
          let m;
          while ((m = re.exec(bg))) addImage(m[2], "Background");
        }
      });
    }

    // 5. Inline SVGs
    document.querySelectorAll("svg").forEach(svg => {
      if (svg.parentElement && svg.parentElement.closest("svg")) return; // Skip nested
      try {
        const svgString = new XMLSerializer().serializeToString(svg);
        const encoded = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgString)));
        addImage(encoded, "SVG", "Inline SVG");
      } catch(e) {}
    });

    let imagesList = Array.from(imagesMap.values());
    let activeTypeFilter = "All";
    let activeSizeFilter = "All";
    let searchQuery = "";

    // Shared predicate so the grid and "Download all" stay consistent.
    const matchesFilters = (img) => {
      if (activeTypeFilter !== "All" && img.type !== activeTypeFilter) return false;

      // Size filter — only applied once an image's real dimensions are known
      // (width is 0 until the <img> loads). Unmeasured images are kept so a
      // size filter never wrongly hides everything right after the panel opens.
      if (activeSizeFilter !== "All" && img.width > 0) {
        if (activeSizeFilter === "Small" && img.width > 200) return false;
        if (activeSizeFilter === "Medium" && (img.width <= 200 || img.width > 800)) return false;
        if (activeSizeFilter === "Large" && img.width <= 800) return false;
      }

      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return img.src.toLowerCase().includes(q) || img.alt.toLowerCase().includes(q);
      }
      return true;
    };

    // Debounced re-render so a burst of image loads triggers a single grid
    // reconcile instead of one per image.
    let reconcileTimer = null;
    const scheduleSizeReconcile = (slot) => {
      if (reconcileTimer) clearTimeout(reconcileTimer);
      reconcileTimer = setTimeout(() => {
        reconcileTimer = null;
        renderGrid(slot);
      }, 250);
    };

    const renderGrid = (slot) => {
      const filtered = imagesList.filter(matchesFilters);

      const listHTML = filtered.map(img => `
        <div class="img-card">
          <div class="img-card-preview">
            <img src="${escapeHTML(img.src)}" alt="${escapeHTML(img.alt)}" />
            <span class="img-card-type">${escapeHTML(img.type)}</span>
          </div>
          <div class="img-card-body">
            <div class="img-card-meta">
              <span class="img-card-name" title="${escapeHTML(img.src)}">${escapeHTML(fileNameFor(img, 0))}</span>
              <span class="img-res">-</span>
            </div>
            <div class="img-card-actions">
              <button type="button" class="img-icon-btn extract-img-copy-btn" data-url="${escapeHTML(img.src)}" aria-label="Copy image URL" title="Copy URL"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg></button>
              <button type="button" class="img-icon-btn extract-img-open-btn" data-url="${escapeHTML(img.src)}" aria-label="Open image in new tab" title="Open in new tab"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg></button>
              <button type="button" class="img-dl-btn extract-img-dl-btn" data-url="${escapeHTML(img.src)}" aria-label="Download image" title="Download"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg><span>Save</span></button>
            </div>
          </div>
        </div>
      `).join("");

      slot.querySelector("#images-grid-slot").innerHTML = listHTML || '<div class="img-empty">No images match these filters.</div>';
      slot.querySelector("#img-count-slot").textContent = filtered.length;

      // Re-attach event listeners
      slot.querySelectorAll(".img-card img").forEach(imgEl => {
        const updateRes = () => {
          imgEl.setAttribute('data-loaded', 'true');
          const resLabel = imgEl.parentElement.nextElementSibling.querySelector('.img-res');
          if (resLabel) {
            resLabel.textContent = `${imgEl.naturalWidth}x${imgEl.naturalHeight}`;
          }
          // Persist real dimensions back to the model so size filters work.
          const entry = imagesList.find(im => im.src === imgEl.getAttribute("src"));
          if (entry) {
            const firstMeasure = entry.width === 0;
            entry.width = imgEl.naturalWidth;
            entry.height = imgEl.naturalHeight;
            // If a size filter is active, reconcile the grid once dimensions
            // become known so newly-measured images filter in/out correctly.
            if (firstMeasure && activeSizeFilter !== "All") {
              scheduleSizeReconcile(slot);
            }
          }
        };
        if (imgEl.complete) {
          updateRes();
        } else {
          imgEl.onload = updateRes;
        }
      });

      slot.querySelectorAll(".extract-img-copy-btn").forEach(btn => {
        btn.onclick = () => {
          navigator.clipboard.writeText(btn.getAttribute("data-url"));
          showToast("Copied image URL!");
        };
      });
      slot.querySelectorAll(".extract-img-open-btn").forEach(btn => {
        btn.onclick = () => {
          const url = btn.getAttribute("data-url");
          // Browsers refuse to open data: URLs as top-level pages.
          if (url.startsWith("data:")) {
            showToast("Inline images can't be opened in a tab; use Download");
            return;
          }
          window.open(url, "_blank", "noopener,noreferrer");
        };
      });
      slot.querySelectorAll(".extract-img-dl-btn").forEach((btn, idx) => {
        btn.onclick = () => {
          const url = btn.getAttribute("data-url");
          const entry = imagesList.find(im => im.src === url);
          requestDownload(url, fileNameFor(entry || { src: url, type: "Image" }, idx + 1));
          showToast("Download started...");
        };
      });
    };

    // One chip per type actually found, in a stable order.
    const TYPE_ORDER = ["Image", "Background", "SVG", "Favicon", "OG"];
    const presentTypes = TYPE_ORDER.filter(t => imagesList.some(im => im.type === t));
    const typeChips = ["All", ...presentTypes].map(t => `
      <button type="button" class="img-chip type-filter-chip ${activeTypeFilter === t ? "active" : ""}" data-type="${t}" aria-pressed="${activeTypeFilter === t}">${t}</button>
    `).join("");

    const sizeChips = ["All", "Small", "Medium", "Large"].map(s => `
      <button type="button" class="img-chip img-chip-size size-filter-chip ${activeSizeFilter === s ? "active" : ""}" data-size="${s}" aria-pressed="${activeSizeFilter === s}">${s}</button>
    `).join("");

    // Scoped to the drawer slot (inside the HUD's shadow root). Every box uses
    // border-box and min-width:0 so nothing grows past the drawer edge.
    const styles = `
      <style>
        .img-tool, .img-tool * { box-sizing: border-box; }
        .img-search { position: relative; margin-bottom: 10px; }
        .img-search svg { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); pointer-events: none; }
        .img-search input { width: 100%; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 8px 10px 8px 30px; color: var(--text-primary); font-size: 12px; outline: none; }
        .img-search input:focus { border-color: var(--accent-purple); }
        .img-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
        .img-chip { background: rgba(255,255,255,0.06); color: var(--text-primary); border: 1px solid transparent; border-radius: 12px; padding: 3px 10px; font-size: 12px; cursor: pointer; }
        .img-chip.active { background: var(--accent-purple); color: #0b1115; }
        .img-chip-size { background: none; color: var(--text-secondary); border-color: rgba(255,255,255,0.12); }
        .img-chip-size.active { background: rgba(255,255,255,0.16); color: var(--text-primary); }
        .img-toolbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin: 4px 0 12px; padding-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,0.06); }
        .img-count { font-size: 12px; color: var(--text-primary); font-weight: 600; }
        .img-count span { color: var(--accent-purple); }
        .img-toolbar-actions { display: flex; gap: 6px; }
        .img-small-btn { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 6px; padding: 4px 8px; color: var(--text-primary); font-size: 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
        #images-grid-slot { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
        .img-card { min-width: 0; background: #15151b; border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; }
        .img-card-preview { position: relative; height: 104px; display: flex; justify-content: center; align-items: center; padding: 8px;
          background-color: #3a3a44;
          background-image: linear-gradient(45deg, #4a4a55 25%, transparent 25%), linear-gradient(-45deg, #4a4a55 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #4a4a55 75%), linear-gradient(-45deg, transparent 75%, #4a4a55 75%);
          background-size: 14px 14px; background-position: 0 0, 0 7px, 7px -7px, -7px 0; }
        .img-tool[data-bg="light"] .img-card-preview { background-color: #ffffff; background-image: linear-gradient(45deg, #e4e4e7 25%, transparent 25%), linear-gradient(-45deg, #e4e4e7 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e4e4e7 75%), linear-gradient(-45deg, transparent 75%, #e4e4e7 75%); }
        .img-tool[data-bg="dark"] .img-card-preview { background-color: #0b0b10; background-image: none; }
        .img-card-preview img { max-width: 100%; max-height: 100%; object-fit: contain; }
        .img-card-type { position: absolute; top: 6px; left: 6px; background: var(--accent-purple); color: #0b1115; font-size: 12px; font-weight: 600; padding: 2px 6px; border-radius: 4px; text-transform: uppercase; }
        .img-card-body { padding: 8px; display: flex; flex-direction: column; gap: 6px; border-top: 1px solid rgba(255,255,255,0.05); background: #0a0a0f; min-width: 0; }
        .img-card-meta { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
        .img-card-name { color: var(--text-secondary); min-width: 0; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .img-res { color: #fff; font-weight: 600; flex-shrink: 0; }
        .img-card-actions { display: flex; gap: 4px; min-width: 0; }
        .img-icon-btn { flex: 0 0 26px; height: 26px; background: rgba(255,255,255,0.06); border: none; border-radius: 6px; cursor: pointer; color: var(--text-secondary); display: inline-flex; align-items: center; justify-content: center; padding: 0; }
        .img-icon-btn:hover { color: var(--text-primary); background: rgba(255,255,255,0.12); }
        .img-dl-btn { flex: 1 1 auto; min-width: 0; height: 26px; background: var(--accent-purple); border: none; border-radius: 6px; cursor: pointer; color: #0b1115; display: inline-flex; align-items: center; justify-content: center; gap: 4px; font-weight: 600; font-size: 12px; padding: 0 6px; overflow: hidden; }
        .img-empty { font-size: 12px; color: var(--text-secondary); text-align: center; padding: 20px; grid-column: 1 / -1; }
      </style>`;

    const contentHTML = `${styles}
      <div class="img-tool" data-bg="checker">
        <div class="img-search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          <input type="text" id="img-search-input" placeholder="Search by URL or alt text" aria-label="Search images" />
        </div>
        <div class="img-chips" id="type-filters-slot" role="group" aria-label="Filter by type">${typeChips}</div>
        <div class="img-chips" id="size-filters-slot" role="group" aria-label="Filter by width">${sizeChips}</div>

        <div class="img-toolbar">
          <div class="img-count">Found <span id="img-count-slot">${imagesList.length}</span> images</div>
          <div class="img-toolbar-actions">
            <button type="button" id="img-bg-toggle" class="img-small-btn" title="Change the preview background (helps with dark or white icons)">Background: checker</button>
            <button type="button" id="extract-dl-all-btn" class="img-small-btn">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
              Download all
            </button>
          </div>
        </div>

        <div id="images-grid-slot"></div>
      </div>
    `;

    openDrawer("Extract Images", "Media asset download center", contentHTML, (slot) => {
      renderGrid(slot);

      // Search
      slot.querySelector("#img-search-input").addEventListener("input", (e) => {
        searchQuery = e.target.value;
        renderGrid(slot);
      });

      // Type chips
      slot.querySelectorAll(".type-filter-chip").forEach(chip => {
        chip.onclick = () => {
          slot.querySelectorAll(".type-filter-chip").forEach(c => {
            c.classList.remove("active");
            c.setAttribute("aria-pressed", "false");
          });
          chip.classList.add("active");
          chip.setAttribute("aria-pressed", "true");
          activeTypeFilter = chip.getAttribute("data-type");
          renderGrid(slot);
        };
      });

      // Size chips
      slot.querySelectorAll(".size-filter-chip").forEach(chip => {
        chip.onclick = () => {
          slot.querySelectorAll(".size-filter-chip").forEach(c => {
            c.classList.remove("active");
            c.setAttribute("aria-pressed", "false");
          });
          chip.classList.add("active");
          chip.setAttribute("aria-pressed", "true");
          activeSizeFilter = chip.getAttribute("data-size");
          renderGrid(slot);
        };
      });

      // Preview background: checker -> light -> dark, for icons that would
      // otherwise vanish against the default backdrop.
      const tool = slot.querySelector(".img-tool");
      const bgBtn = slot.querySelector("#img-bg-toggle");
      const BG_MODES = ["checker", "light", "dark"];
      bgBtn.onclick = () => {
        const next = BG_MODES[(BG_MODES.indexOf(tool.dataset.bg) + 1) % BG_MODES.length];
        tool.dataset.bg = next;
        bgBtn.textContent = `Background: ${next}`;
      };

      // Download All
      const dlAllBtn = slot.querySelector("#extract-dl-all-btn");
      dlAllBtn.onclick = () => {
        showToast("Downloading filtered images...");
        const filtered = imagesList.filter(matchesFilters);
        filtered.forEach((img, idx) => {
          setTimeout(() => requestDownload(img.src, fileNameFor(img, idx + 1)), idx * 150);
        });
      };
    });
  }

  // 11. Page Ruler

const MIME_EXT = { "svg+xml": "svg", "jpeg": "jpg", "jpg": "jpg", "png": "png", "gif": "gif", "webp": "webp", "avif": "avif", "x-icon": "ico", "vnd.microsoft.icon": "ico", "bmp": "bmp" };
const KNOWN_EXT = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i;

// A download name that keeps the image's real type: the URL's own file name
// when it has an image extension, otherwise one derived from the data: MIME.
function fileNameFor(img, n) {
  const src = img.src || "";
  const dataMatch = /^data:image\/([a-z0-9.+-]+)/i.exec(src);
  if (dataMatch) {
    const ext = MIME_EXT[dataMatch[1].toLowerCase()] || "png";
    return `${(img.type || "image").toLowerCase()}-${n || 1}.${ext}`;
  }
  try {
    const u = new URL(src);
    const base = decodeURIComponent(u.pathname.split("/").pop() || "").replace(/[^\w.\-]+/g, "_").slice(-80);
    if (KNOWN_EXT.test(base)) return base;
    return `${base || "image"}${n ? "-" + n : ""}.png`;
  } catch (e) {
    return `image-${n || 1}.png`;
  }
}

function requestDownload(url, filename) {
  chrome.runtime.sendMessage({ action: "downloadFile", url, filename }, (res) => {
    if (chrome.runtime.lastError || (res && res.error)) {
      showToast(`Download failed: ${(res && res.error) || chrome.runtime.lastError.message}`);
    }
  });
}
