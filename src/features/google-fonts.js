// Google Fonts: browse and search a bundled list of popular Google Fonts
// families (no API key, works offline for browsing), preview them, try one on
// the page's headings / body text / a picked element, keep favourites and copy
// the embed code (<link>, @import, font-family).
//
// Live previews and "Try on page" load the font stylesheet from
// fonts.googleapis.com, only when the user has those on. Everything this tool
// adds to the page (font <link>s, one <style>, an inline font-family on a
// picked element) is removed when it is closed or the user undoes it.
// For a one-click swap of the whole page there is the Font Changer tool; this
// one links to it instead of duplicating it.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup, activateTool } from "../core/tool-manager.js";
import { escapeHTML, copyText, formatElementSelector, getFirstFontFamily } from "../utils.js";
import { dzStyle, storageGet, storageSet, clamp, startElementPicker } from "./design/common.js";
import FONT_DATA from "./design/google-fonts-list.json";

const ID = "google-fonts";
const STORE_KEY = "googleFontsPrefs";
const PAGE_SIZE = 30;

const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "s", label: "Sans", css: "sans-serif", long: "Sans serif" },
  { id: "r", label: "Serif", css: "serif", long: "Serif" },
  { id: "d", label: "Display", css: "sans-serif", long: "Display" },
  { id: "h", label: "Script", css: "cursive", long: "Handwriting" },
  { id: "m", label: "Mono", css: "monospace", long: "Monospace" },
];

function parseWeights(spec) {
  const m = /^(\d+)\.\.(\d+)$/.exec(spec);
  if (m) {
    const out = [];
    for (let w = +m[1]; w <= +m[2]; w += 100) out.push(w);
    return out;
  }
  return spec.split(",").map(Number).filter((n) => n > 0);
}

export const FONTS = FONT_DATA.fonts.map(([family, cat, w, v], rank) => ({
  family, cat, weights: parseWeights(w), variable: v === 1, range: /\.\./.test(w) ? w : null, rank,
}));

const catOf = (f) => CATEGORIES.find((c) => c.id === f.cat) || CATEGORIES[1];

// Default weights for a snippet: regular + bold where the family has them.
export function defaultWeights(font) {
  const pick = [400, 700].filter((w) => font.weights.includes(w));
  return pick.length ? pick : [font.weights[0]];
}

const familyParam = (family) => encodeURIComponent(family).replace(/%20/g, "+");

// css2 API URL for one family with the given weights (or the full variable range).
export function fontUrl(font, weights, { variable = false } = {}) {
  let fam = familyParam(font.family);
  if (variable && font.variable && font.range) fam += `:wght@${font.range}`;
  else if (font.weights.length > 1) fam += `:wght@${[...weights].sort((a, b) => a - b).join(";")}`;
  return `https://fonts.googleapis.com/css2?family=${fam}&display=swap`;
}

export function snippets(font, weights, opts = {}) {
  const url = fontUrl(font, weights, opts);
  const fallback = catOf(font).css;
  return {
    link: `<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="${url}" rel="stylesheet">`,
    import: `@import url('${url}');`,
    css: `font-family: "${font.family}", ${fallback};`,
  };
}

// Search: every word must appear in the family name or category name.
export function searchFonts(query, { cat = "all", favorites = null } = {}) {
  const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
  return FONTS.filter((f) => {
    if (cat !== "all" && f.cat !== cat) return false;
    if (favorites && !favorites.includes(f.family)) return false;
    const hay = `${f.family} ${catOf(f).long || ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }).sort((a, b) => {
    // Names that start with the query rank first, then popularity.
    const q = words.join(" ");
    const sa = q && a.family.toLowerCase().startsWith(q) ? 0 : 1;
    const sb = q && b.family.toLowerCase().startsWith(q) ? 0 : 1;
    return sa - sb || a.rank - b.rank;
  });
}

const TARGETS = {
  headings: { label: "Headings", css: "h1, h2, h3, h4, h5, h6" },
  body: { label: "Body text", css: "body, p, li, dd, dt, td, th, blockquote, figcaption, label, input, textarea, select, button" },
  all: { label: "Everything", css: 'body, body *:not(code):not(pre):not(kbd):not(samp):not(i):not(svg):not(svg *):not([class*="icon"]):not([class*="Icon"])' },
  element: { label: "Picked element", css: null },
};

const DEFAULT_PREFS = { favorites: [], previewText: "", size: 22, live: true, target: "headings", cat: "all" };

function normalizePrefs(raw) {
  const p = { ...DEFAULT_PREFS };
  if (!raw || typeof raw !== "object") return p;
  if (Array.isArray(raw.favorites)) p.favorites = raw.favorites.filter((f) => FONTS.some((x) => x.family === f)).slice(0, 200);
  if (typeof raw.previewText === "string") p.previewText = raw.previewText.slice(0, 120);
  const n = Number(raw.size);
  if (Number.isFinite(n)) p.size = Math.round(clamp(n, 12, 64));
  if (typeof raw.live === "boolean") p.live = raw.live;
  if (TARGETS[raw.target]) p.target = raw.target;
  if (CATEGORIES.some((c) => c.id === raw.cat)) p.cat = raw.cat;
  return p;
}

// First font family of the page's main text and headings.
function pageFamilies() {
  const out = new Set();
  const els = [document.body, ...document.querySelectorAll("h1, h2, h3, p, a, button, li")].slice(0, 300);
  for (const el of els) {
    if (!el) continue;
    const fam = getFirstFontFamily(getComputedStyle(el).fontFamily);
    if (fam) out.add(fam.toLowerCase());
  }
  return out;
}

export async function setupGoogleFonts() {
  let prefs = normalizePrefs(await storageGet(STORE_KEY));
  if (state.activeTool !== ID) return;

  const head = document.head || document.documentElement;
  const links = new Map(); // url -> <link>
  let applyStyle = null;
  let applied = null; // { family, target, el?, prev? }
  let stopPicker = null;
  let selected = FONTS[0];
  let weights = defaultWeights(selected);
  let useVariable = false;
  let query = "";
  let favOnly = false;
  let shown = PAGE_SIZE;
  let snippetTab = "link";
  let embedOpen = false;
  const onPage = pageFamilies();

  const addLink = (url) => {
    if (links.has(url)) return links.get(url);
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = url;
    l.dataset.inspectr = "google-fonts";
    head.appendChild(l);
    links.set(url, l);
    return l;
  };

  const undoApply = () => {
    if (applyStyle) { applyStyle.remove(); applyStyle = null; }
    if (applied && applied.el) {
      const { el, prev } = applied;
      if (prev[0]) el.style.setProperty("font-family", prev[0], prev[1]);
      else el.style.removeProperty("font-family");
      if (!prev[2] && !el.getAttribute("style")) el.removeAttribute("style");
    }
    applied = null;
  };

  registerCleanup(() => {
    if (stopPicker) stopPicker();
    undoApply();
    for (const l of links.values()) l.remove();
    links.clear();
  });

  let saveTimer = null;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => storageSet(STORE_KEY, prefs), 250); };
  registerCleanup(() => { if (saveTimer) { clearTimeout(saveTimer); storageSet(STORE_KEY, prefs); } });

  const applyFont = (font, target, el = null) => {
    undoApply();
    addLink(fontUrl(font, font.weights.length > 1 ? font.weights.filter((w) => w >= 300 && w <= 800).slice(0, 6) : font.weights));
    const stack = `"${font.family}", ${catOf(font).css}`;
    if (target === "element") {
      if (!el) return false;
      applied = { family: font.family, target, el, prev: [el.style.getPropertyValue("font-family"), el.style.getPropertyPriority("font-family"), el.hasAttribute("style")] };
      el.style.setProperty("font-family", stack, "important");
    } else {
      applyStyle = document.createElement("style");
      applyStyle.id = "inspectr-google-fonts-apply";
      applyStyle.textContent = `${TARGETS[target].css} { font-family: ${stack} !important; }`;
      document.documentElement.appendChild(applyStyle);
      applied = { family: font.family, target };
    }
    return true;
  };

  const html = `${dzStyle()}
    <style>
      .gf-list { display: flex; flex-direction: column; gap: 6px; }
      .gf-row { display: flex; align-items: stretch; gap: 4px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.03); }
      .gf-row[aria-selected="true"] { border-color: var(--accent-purple); background: rgba(94,234,212,0.08); }
      .gf-main { flex: 1; min-width: 0; text-align: left; background: none; border: 0; color: var(--text-primary); padding: 8px 10px; cursor: pointer; border-radius: 10px; font-family: inherit; }
      .gf-main:hover { background: rgba(255,255,255,0.05); }
      .gf-meta { display: flex; gap: 6px; align-items: center; font-size: 12px; color: var(--text-secondary); margin-bottom: 2px; flex-wrap: wrap; }
      .gf-fam { font-size: 13px; font-weight: 700; color: var(--text-primary); font-family: inherit; }
      .gf-sample { display: block; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.3; }
      .gf-star { background: none; border: 0; color: var(--text-secondary); font-size: 18px; width: 38px; cursor: pointer; border-radius: 10px; flex-shrink: 0; }
      .gf-star[aria-pressed="true"] { color: #fde047; }
      .gf-star:hover { background: rgba(255,255,255,0.06); }
      .gf-tag-on { background: rgba(14,165,233,0.2); color: #bae6fd; }
      .gf-weights { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; }
      .gf-weights label { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; padding: 3px 7px; border-radius: 8px; background: rgba(255,255,255,0.06); cursor: pointer; }
      .gf-weights input { accent-color: var(--accent-purple); margin: 0; }
      .gf-embed { margin-top: 8px; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 8px; }
      .gf-embed > summary { cursor: pointer; font-size: 12px; font-weight: 700; color: var(--text-primary); padding: 4px 0; }
      .gf-big { font-size: 26px; line-height: 1.2; margin: 4px 0 8px; word-break: break-word; }
    </style>
    <div class="dz" id="gf-root">
      <div class="dz-card">
        <input type="search" class="dz-input" id="gf-search" placeholder="Search ${FONTS.length} families (e.g. inter, serif, mono)" aria-label="Search fonts" autocomplete="off" spellcheck="false" style="width:100%; margin-bottom:8px;">
        <div class="dz-seg" role="group" aria-label="Category" id="gf-cats">
          ${CATEGORIES.map((c) => `<button type="button" data-cat="${c.id}" aria-pressed="false">${c.label}</button>`).join("")}
        </div>
        <div class="dz-row">
          <button type="button" class="dz-btn small" id="gf-favs" aria-pressed="false">★ Favourites <span id="gf-fav-count">0</span></button>
          <label class="dz-check" style="margin:0;"><input type="checkbox" id="gf-live"> Live previews</label>
        </div>
        <div class="dz-row" style="margin-top:8px; flex-wrap:nowrap;">
          <input type="text" class="dz-input dz-grow" id="gf-text" placeholder="Preview text" aria-label="Preview text" maxlength="120">
          <input type="range" class="dz-range" id="gf-size" min="12" max="64" step="1" aria-label="Preview size" style="width:90px;">
          <output class="dz-val" id="gf-size-val" for="gf-size" style="width:40px;"></output>
        </div>
      </div>

      <div class="dz-card" id="gf-selected"></div>

      <p class="dz-muted" id="gf-count" aria-live="polite" style="margin:0 0 6px;"></p>
      <div class="gf-list" id="gf-list" role="listbox" aria-label="Fonts"></div>
      <div id="gf-more-wrap" style="text-align:center; margin:10px 0;"></div>

      <div class="dz-card" style="margin-top:12px;">
        <div class="dz-h">Whole-page swap</div>
        <p class="dz-muted" style="margin-bottom:8px;">For a quick one-click change of the entire page font, use Font Changer.</p>
        <button type="button" class="dz-btn" id="gf-open-changer">Open Font Changer</button>
      </div>
      <p class="dz-muted" id="gf-privacy">The font list is built in. Live previews and "Try on page" load font files from fonts.googleapis.com; turn Live previews off to keep browsing fully offline.</p>
    </div>`;

  openDrawer(toolName(ID), "Browse, preview and embed web fonts", html, (slot) => {
    const $ = (sel) => slot.querySelector(sel);
    const list = $("#gf-list");

    const previewText = () => prefs.previewText || "The quick brown fox jumps over the lazy dog";

    // One stylesheet per batch of families, subset to the glyphs shown.
    const loadPreviews = (fonts) => {
      if (!prefs.live || !fonts.length) return;
      const text = Array.from(new Set((fonts.map((f) => f.family).join("") + previewText()).split(""))).join("");
      for (let i = 0; i < fonts.length; i += 15) {
        const fams = fonts.slice(i, i + 15).map((f) => `family=${familyParam(f.family)}`).join("&");
        addLink(`https://fonts.googleapis.com/css2?${fams}&text=${encodeURIComponent(text)}&display=swap`);
      }
    };

    const results = () => searchFonts(query, { cat: prefs.cat, favorites: favOnly ? prefs.favorites : null });

    const rowHTML = (f) => {
      const fav = prefs.favorites.includes(f.family);
      const sel = f.family === selected.family;
      return `
        <div class="gf-row" role="option" aria-selected="${sel}" data-family="${escapeHTML(f.family)}">
          <button type="button" class="gf-main" tabindex="${sel ? 0 : -1}" aria-label="${escapeHTML(f.family)}, ${escapeHTML(catOf(f).long)}">
            <span class="gf-meta"><span class="gf-fam">${escapeHTML(f.family)}</span><span class="dz-tag">${escapeHTML(catOf(f).long)}</span><span>${f.weights.length} weight${f.weights.length === 1 ? "" : "s"}${f.variable ? " · variable" : ""}</span>${onPage.has(f.family.toLowerCase()) ? '<span class="dz-tag gf-tag-on">on this page</span>' : ""}</span>
            <span class="gf-sample" style="font-family:'${escapeHTML(f.family.replace(/'/g, ""))}', ${catOf(f).css}; font-size:${prefs.size}px;"></span>
          </button>
          <button type="button" class="gf-star" aria-pressed="${fav}" aria-label="${fav ? "Remove" : "Add"} ${escapeHTML(f.family)} ${fav ? "from" : "to"} favourites" title="${fav ? "Remove from" : "Add to"} favourites (F)">${fav ? "★" : "☆"}</button>
        </div>`;
    };

    const renderList = () => {
      const res = results();
      const page = res.slice(0, shown);
      $("#gf-count").textContent = `${res.length} ${res.length === 1 ? "family" : "families"}${favOnly ? " in favourites" : ""}`;
      if (!res.length) {
        const why = favOnly && !prefs.favorites.length
          ? "No favourites yet. Star a font (☆) to keep it here."
          : `No fonts match “${escapeHTML(query)}”${prefs.cat !== "all" ? ` in ${escapeHTML(catOf({ cat: prefs.cat }).long)}` : ""}. Try a shorter name or another category.`;
        list.innerHTML = `<div class="dz-empty" id="gf-empty">${why}</div>`;
        $("#gf-more-wrap").textContent = "";
        return;
      }
      list.innerHTML = page.map(rowHTML).join("");
      list.querySelectorAll(".gf-sample").forEach((el) => { el.textContent = previewText(); });
      if (!list.querySelector('.gf-main[tabindex="0"]')) list.querySelector(".gf-main").setAttribute("tabindex", "0");
      const more = $("#gf-more-wrap");
      more.innerHTML = res.length > shown ? `<button type="button" class="dz-btn small" id="gf-more">Show ${Math.min(PAGE_SIZE, res.length - shown)} more</button>` : "";
      loadPreviews(page);
    };

    const renderSelected = () => {
      const f = selected;
      const snip = snippets(f, weights, { variable: useVariable });
      const box = $("#gf-selected");
      box.innerHTML = `
        <div class="dz-h">Selected <span class="dz-tag">${escapeHTML(catOf(f).long)}</span></div>
        <div class="gf-big" id="gf-sel-name" title="Selected font" style="font-family:'${escapeHTML(f.family.replace(/'/g, ""))}', ${catOf(f).css};"></div>
        <div class="dz-row" style="margin:8px 0; flex-wrap:nowrap;">
          <select class="dz-select dz-input dz-grow" id="gf-target" aria-label="Where to try the font">
            ${Object.entries(TARGETS).map(([k, t]) => `<option value="${k}" ${prefs.target === k ? "selected" : ""}>${t.label}</option>`).join("")}
          </select>
          <button type="button" class="dz-btn primary small" id="gf-apply">${prefs.target === "element" ? "Pick & try" : "Try on page"}</button>
          <button type="button" class="dz-btn small" id="gf-undo" ${applied ? "" : "disabled"}>Undo</button>
        </div>
        <p class="dz-muted" id="gf-applied" aria-live="polite">${applied ? `${escapeHTML(applied.family)} is on ${escapeHTML(applied.el ? formatElementSelector(applied.el) : TARGETS[applied.target].label.toLowerCase())}.` : "Nothing changed on the page yet."}</p>
        <details class="gf-embed" id="gf-embed" ${embedOpen ? "open" : ""}>
        <summary>Embed code</summary>
        <div class="dz-label">Weights to embed</div>
        <div class="gf-weights" id="gf-weights">
          ${f.weights.map((w) => `<label><input type="checkbox" value="${w}" ${weights.includes(w) ? "checked" : ""} ${useVariable ? "disabled" : ""}> ${w}</label>`).join("")}
        </div>
        ${f.variable && f.range ? `<label class="dz-check"><input type="checkbox" id="gf-variable" ${useVariable ? "checked" : ""}> Variable font: embed the full ${escapeHTML(f.range)} range</label>` : ""}
        <div class="dz-seg" role="group" aria-label="Snippet" id="gf-snip-tabs" style="margin:8px 0 6px;">
          <button type="button" data-snip="link" aria-pressed="${snippetTab === "link"}" title="HTML &lt;link&gt; tags">&lt;link&gt;</button>
          <button type="button" data-snip="import" aria-pressed="${snippetTab === "import"}" title="CSS @import">@import</button>
          <button type="button" data-snip="css" aria-pressed="${snippetTab === "css"}" title="CSS font-family rule">CSS rule</button>
        </div>
        <pre class="dz-code" id="gf-snippet" tabindex="0" aria-label="Embed code"></pre>
        <div class="dz-row" style="margin-top:8px;">
          <button type="button" class="dz-btn small primary" id="gf-copy">Copy</button>
          <button type="button" class="dz-btn small" id="gf-copy-all">Copy all three</button>
        </div>
        </details>`;
      $("#gf-embed").addEventListener("toggle", (e) => { embedOpen = e.target.open; });
      $("#gf-sel-name").textContent = f.family;
      $("#gf-snippet").textContent = snip[snippetTab];
      if (prefs.live) addLink(fontUrl(f, f.weights.length > 1 ? defaultWeights(f) : f.weights));
    };

    const renderTop = () => {
      slot.querySelectorAll("#gf-cats button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cat === prefs.cat ? "true" : "false"));
      $("#gf-favs").setAttribute("aria-pressed", favOnly ? "true" : "false");
      $("#gf-fav-count").textContent = String(prefs.favorites.length);
      $("#gf-live").checked = prefs.live;
      $("#gf-size").value = String(prefs.size);
      $("#gf-size-val").textContent = `${prefs.size}px`;
    };

    const select = (family, { focus = false } = {}) => {
      const f = FONTS.find((x) => x.family === family);
      if (!f) return;
      selected = f;
      weights = defaultWeights(f);
      useVariable = false;
      renderSelected();
      list.querySelectorAll(".gf-row").forEach((r) => {
        const on = r.dataset.family === family;
        r.setAttribute("aria-selected", on ? "true" : "false");
        r.querySelector(".gf-main").setAttribute("tabindex", on ? "0" : "-1");
      });
      if (focus) { const r = list.querySelector(`.gf-row[data-family="${CSS.escape(family)}"] .gf-main`); if (r) r.focus(); }
    };

    const toggleFav = (family) => {
      const has = prefs.favorites.includes(family);
      prefs = { ...prefs, favorites: has ? prefs.favorites.filter((x) => x !== family) : [...prefs.favorites, family] };
      storageSet(STORE_KEY, prefs);
      showToast(has ? `Removed ${family} from favourites` : `Added ${family} to favourites`, has ? "off" : "ok");
      renderTop();
      if (favOnly) renderList();
      else {
        const row = list.querySelector(`.gf-row[data-family="${CSS.escape(family)}"]`);
        if (row) { const tmp = document.createElement("div"); tmp.innerHTML = rowHTML(FONTS.find((x) => x.family === family)); const fresh = tmp.firstElementChild; fresh.querySelector(".gf-sample").textContent = previewText(); row.replaceWith(fresh); }
      }
    };

    // ---- events
    let searchTimer = null;
    $("#gf-search").addEventListener("input", (e) => {
      clearTimeout(searchTimer);
      const value = e.target.value; // the event's target is cleared once dispatch ends
      searchTimer = setTimeout(() => { query = value; shown = PAGE_SIZE; renderList(); }, 120);
    });
    $("#gf-search").addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        clearTimeout(searchTimer);
        if (query !== e.target.value) { query = e.target.value; shown = PAGE_SIZE; renderList(); }
        const first = list.querySelector(".gf-main");
        if (first) first.focus();
      } else if (e.key === "Enter") {
        e.preventDefault();
        clearTimeout(searchTimer);
        query = e.target.value; shown = PAGE_SIZE; renderList();
        const first = list.querySelector(".gf-row");
        if (first) select(first.dataset.family);
      }
    });
    $("#gf-cats").onclick = (e) => {
      const b = e.target.closest("[data-cat]");
      if (!b) return;
      prefs = { ...prefs, cat: b.dataset.cat };
      shown = PAGE_SIZE;
      save(); renderTop(); renderList();
    };
    $("#gf-favs").onclick = () => { favOnly = !favOnly; shown = PAGE_SIZE; renderTop(); renderList(); };
    $("#gf-live").onchange = (e) => {
      prefs = { ...prefs, live: e.target.checked };
      save();
      if (prefs.live) { renderList(); renderSelected(); }
    };
    $("#gf-text").value = prefs.previewText;
    $("#gf-text").addEventListener("input", (e) => {
      prefs = { ...prefs, previewText: e.target.value.slice(0, 120) };
      list.querySelectorAll(".gf-sample").forEach((el) => { el.textContent = previewText(); });
      save();
    });
    $("#gf-text").addEventListener("change", () => renderList());
    $("#gf-size").addEventListener("input", (e) => {
      prefs = { ...prefs, size: Number(e.target.value) };
      $("#gf-size-val").textContent = `${prefs.size}px`;
      list.querySelectorAll(".gf-sample").forEach((el) => { el.style.fontSize = `${prefs.size}px`; });
      save();
    });
    list.addEventListener("click", (e) => {
      const row = e.target.closest(".gf-row");
      if (!row) return;
      if (e.target.closest(".gf-star")) toggleFav(row.dataset.family);
      else select(row.dataset.family);
    });
    list.addEventListener("keydown", (e) => {
      const row = e.target.closest(".gf-row");
      if (!row) return;
      const rows = Array.from(list.querySelectorAll(".gf-row"));
      const i = rows.indexOf(row);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (e.key === "ArrowUp" && i === 0) { $("#gf-search").focus(); return; }
        const next = rows[clamp(i + (e.key === "ArrowDown" ? 1 : -1), 0, rows.length - 1)];
        rows.forEach((r) => r.querySelector(".gf-main").setAttribute("tabindex", r === next ? "0" : "-1"));
        next.querySelector(".gf-main").focus();
      } else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const fam = row.dataset.family;
        toggleFav(fam);
        const again = list.querySelector(`.gf-row[data-family="${CSS.escape(fam)}"] .gf-main`);
        if (again) again.focus();
      }
    });
    $("#gf-more-wrap").onclick = (e) => {
      if (!e.target.closest("#gf-more")) return;
      shown += PAGE_SIZE;
      renderList();
    };

    const sel = $("#gf-selected");
    sel.addEventListener("change", (e) => {
      if (e.target.closest("#gf-weights")) {
        const checked = Array.from(sel.querySelectorAll("#gf-weights input:checked")).map((i) => Number(i.value));
        if (!checked.length) { e.target.checked = true; showToast("Keep at least one weight", "error"); return; }
        weights = checked;
        $("#gf-snippet").textContent = snippets(selected, weights, { variable: useVariable })[snippetTab];
      } else if (e.target.id === "gf-variable") {
        useVariable = e.target.checked;
        renderSelected();
      } else if (e.target.id === "gf-target") {
        prefs = { ...prefs, target: e.target.value };
        save();
        $("#gf-apply").textContent = prefs.target === "element" ? "Pick & try" : "Try on page";
      }
    });
    sel.addEventListener("click", (e) => {
      const tab = e.target.closest("[data-snip]");
      if (tab) { snippetTab = tab.dataset.snip; renderSelected(); return; }
      if (e.target.closest("#gf-copy")) {
        copyText(snippets(selected, weights, { variable: useVariable })[snippetTab], showToast, "Embed code copied");
      } else if (e.target.closest("#gf-copy-all")) {
        const s = snippets(selected, weights, { variable: useVariable });
        copyText(`<!-- HTML -->\n${s.link}\n\n/* CSS */\n${s.import}\n\n${s.css}`, showToast, "All snippets copied");
      } else if (e.target.closest("#gf-undo")) {
        undoApply();
        renderSelected();
        showToast("Page fonts restored", "off");
      } else if (e.target.closest("#gf-apply")) {
        const font = selected;
        if (prefs.target === "element") {
          if (stopPicker) stopPicker();
          $("#gf-apply").textContent = "Click an element… (Esc cancels)";
          stopPicker = startElementPicker({
            label: font.family,
            onPick: (el) => {
              stopPicker = null;
              applyFont(font, "element", el);
              if (state.activeTool !== ID) return;
              renderSelected();
              showToast(`${font.family} on ${formatElementSelector(el)}`);
            },
            onCancel: () => { stopPicker = null; if (state.activeTool === ID) renderSelected(); },
          });
        } else {
          applyFont(font, prefs.target);
          renderSelected();
          showToast(`${font.family} on ${TARGETS[prefs.target].label.toLowerCase()}`);
        }
      }
    });
    $("#gf-open-changer").onclick = () => activateTool("fonts-changer");

    renderTop();
    renderSelected();
    renderList();
    $("#gf-search").focus();
  });
}
