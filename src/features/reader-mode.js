// Reader Mode: a distraction-free view of the page's main article over the
// page (the page itself is not modified). Font, size, width, line spacing
// and theme are adjustable from the drawer or the keyboard and remembered.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { trackListener, registerCleanup } from "../core/tool-manager.js";
import { escapeHTML, isTypingTarget } from "../utils.js";
import { styleTag, storageGet, storageSet, plural } from "./data/common.js";
import { extractArticle } from "./data/extract.js";

const ID = "reader-mode";
const PREF_KEY = "readerPrefs";
const OVERLAY_ID = "inspectr-reader-overlay";
const THEMES = [["light", "Light"], ["sepia", "Sepia"], ["dark", "Dark"], ["graphite", "Graphite"]];
const FONTS = [["serif", "Serif"], ["sans", "Sans"], ["mono", "Mono"]];
const WIDTHS = [["narrow", "Narrow"], ["medium", "Medium"], ["wide", "Wide"]];
const SPACING = [["compact", "Tight"], ["normal", "Normal"], ["relaxed", "Airy"]];
const DEFAULTS = { theme: "light", font: "serif", size: 19, width: "medium", spacing: "normal" };
const MIN_SIZE = 14;
const MAX_SIZE = 30;

const READER_CSS = `
  #${OVERLAY_ID} { position:fixed; inset:0; z-index:2147483600; display:flex; flex-direction:column; font-family:'Outfit', system-ui, sans-serif;
    --rd-bg:#fbfbf8; --rd-fg:#1d232a; --rd-muted:#4b5563; --rd-link:#0b5fae; --rd-rule:#e2e2dc; --rd-code:#f0efe9; --rd-accent:#0f766e; }
  #${OVERLAY_ID}[data-theme="sepia"] { --rd-bg:#f4ecd8; --rd-fg:#3b2f22; --rd-muted:#5c4a35; --rd-link:#7a3e00; --rd-rule:#dccfb2; --rd-code:#eadfc4; --rd-accent:#8a4b08; }
  #${OVERLAY_ID}[data-theme="dark"] { --rd-bg:#121417; --rd-fg:#e8e8e8; --rd-muted:#b4b8bf; --rd-link:#8cc8ff; --rd-rule:#2b2f36; --rd-code:#1d2127; --rd-accent:#93c5fd; }
  #${OVERLAY_ID}[data-theme="graphite"] { --rd-bg:#0b1115; --rd-fg:#e7eef2; --rd-muted:#a9b8c2; --rd-link:#5eead4; --rd-rule:#1f2c35; --rd-code:#111c23; --rd-accent:#5eead4; }
  #${OVERLAY_ID} .rd-progress { height:3px; background:transparent; flex-shrink:0; }
  #${OVERLAY_ID} .rd-progress > div { height:100%; width:0; background:var(--rd-accent); transition:width .1s linear; }
  #${OVERLAY_ID} .rd-scroll { flex:1; overflow-y:auto; overscroll-behavior:contain; background:var(--rd-bg); color:var(--rd-fg); outline:none; }
  #${OVERLAY_ID} .rd-page { padding:56px 32px 120px; box-sizing:border-box; }
  #${OVERLAY_ID}.rd-right .rd-page { padding-right:calc(var(--panel-w, 320px) + var(--sidebar-w, 56px) + 56px); }
  #${OVERLAY_ID}.rd-left .rd-page { padding-left:calc(var(--panel-w, 320px) + var(--sidebar-w, 56px) + 56px); }
  #${OVERLAY_ID} article { margin:0 auto; max-width:var(--rd-width, 680px); font-size:var(--rd-size, 19px); line-height:var(--rd-lh, 1.65); }
  #${OVERLAY_ID}[data-font="serif"] article { font-family:Charter, 'Iowan Old Style', Georgia, Cambria, 'Times New Roman', serif; }
  #${OVERLAY_ID}[data-font="sans"] article { font-family:system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
  #${OVERLAY_ID}[data-font="mono"] article { font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:calc(var(--rd-size, 19px) * .9); }
  #${OVERLAY_ID} .rd-site { font:600 13px/1.4 system-ui, sans-serif; letter-spacing:.06em; text-transform:uppercase; color:var(--rd-accent); margin:0 0 10px; }
  #${OVERLAY_ID} .rd-title { font-size:2em; line-height:1.18; margin:0 0 14px; font-weight:700; color:var(--rd-fg); }
  #${OVERLAY_ID} .rd-meta { font:14px/1.5 system-ui, sans-serif; color:var(--rd-muted); display:flex; flex-wrap:wrap; gap:4px 14px; padding-bottom:22px; margin-bottom:28px; border-bottom:1px solid var(--rd-rule); }
  #${OVERLAY_ID} .rd-note { font:14px/1.5 system-ui, sans-serif; color:var(--rd-muted); border:1px dashed var(--rd-rule); border-radius:8px; padding:10px 14px; margin-bottom:24px; }
  #${OVERLAY_ID} .rd-body h1, #${OVERLAY_ID} .rd-body h2, #${OVERLAY_ID} .rd-body h3, #${OVERLAY_ID} .rd-body h4 { line-height:1.25; margin:1.6em 0 .6em; color:var(--rd-fg); }
  #${OVERLAY_ID} .rd-body h1 { font-size:1.6em; } #${OVERLAY_ID} .rd-body h2 { font-size:1.4em; } #${OVERLAY_ID} .rd-body h3 { font-size:1.2em; }
  #${OVERLAY_ID} .rd-body p, #${OVERLAY_ID} .rd-body ul, #${OVERLAY_ID} .rd-body ol, #${OVERLAY_ID} .rd-body blockquote, #${OVERLAY_ID} .rd-body pre, #${OVERLAY_ID} .rd-body table, #${OVERLAY_ID} .rd-body figure { margin:0 0 1.1em; }
  #${OVERLAY_ID} .rd-body div, #${OVERLAY_ID} .rd-body section, #${OVERLAY_ID} .rd-body dl, #${OVERLAY_ID} .rd-body details { margin:0 0 1.1em; }
  #${OVERLAY_ID} .rd-body li > p, #${OVERLAY_ID} .rd-body li > div { margin:0 0 .4em; }
  #${OVERLAY_ID} .rd-body a { color:var(--rd-link); text-decoration:underline; text-underline-offset:2px; }
  #${OVERLAY_ID} .rd-body img, #${OVERLAY_ID} .rd-body video { max-width:100%; height:auto; border-radius:6px; display:block; margin:0 auto; }
  #${OVERLAY_ID} .rd-body figcaption { font:14px/1.5 system-ui, sans-serif; color:var(--rd-muted); text-align:center; margin-top:8px; }
  #${OVERLAY_ID} .rd-body blockquote { border-left:3px solid var(--rd-accent); padding:.1em 0 .1em 1em; color:var(--rd-muted); font-style:italic; }
  #${OVERLAY_ID} .rd-body code, #${OVERLAY_ID} .rd-body kbd { font-family:ui-monospace, Menlo, Consolas, monospace; font-size:.88em; background:var(--rd-code); padding:.1em .35em; border-radius:4px; }
  #${OVERLAY_ID} .rd-body pre { background:var(--rd-code); padding:14px 16px; border-radius:8px; overflow-x:auto; line-height:1.45; }
  #${OVERLAY_ID} .rd-body pre code { background:none; padding:0; font-size:.85em; }
  #${OVERLAY_ID} .rd-body table { border-collapse:collapse; width:100%; font-size:.9em; display:block; overflow-x:auto; }
  #${OVERLAY_ID} .rd-body th, #${OVERLAY_ID} .rd-body td { border:1px solid var(--rd-rule); padding:6px 10px; text-align:left; }
  #${OVERLAY_ID} .rd-body hr { border:0; border-top:1px solid var(--rd-rule); margin:2em 0; }
  #${OVERLAY_ID} .rd-end { font:14px/1.5 system-ui, sans-serif; color:var(--rd-muted); margin-top:40px; padding-top:18px; border-top:1px solid var(--rd-rule); overflow-wrap:anywhere; }
  #${OVERLAY_ID} .rd-end a { color:var(--rd-link); }
`;

export async function setupReaderMode() {
  const saved = await storageGet(PREF_KEY, {});
  if (state.activeTool !== ID) return;
  const p = { ...DEFAULTS, ...(saved && typeof saved === "object" ? saved : {}) };
  if (!THEMES.some(([v]) => v === p.theme)) p.theme = DEFAULTS.theme;
  if (!FONTS.some(([v]) => v === p.font)) p.font = DEFAULTS.font;
  if (!WIDTHS.some(([v]) => v === p.width)) p.width = DEFAULTS.width;
  if (!SPACING.some(([v]) => v === p.spacing)) p.spacing = DEFAULTS.spacing;
  p.size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, Number(p.size) || DEFAULTS.size));

  let a = extractArticle();
  let fallback = false;
  if (a.words < 40) {
    const whole = extractArticle({ whole: true });
    if (whole.words > a.words) { a = whole; fallback = true; }
  }

  // ---- Overlay -------------------------------------------------------------
  const overlay = document.createElement("div");
  overlay.id = OVERLAY_ID;
  overlay.setAttribute("role", "region");
  overlay.setAttribute("aria-label", "Reader view");
  overlay.className = state.sidebarPosition === "left" ? "rd-left" : "rd-right";
  const dateText = a.meta.published ? formatDate(a.meta.published) : "";
  overlay.innerHTML = `<style>${READER_CSS}</style>
    <div class="rd-progress" aria-hidden="true"><div></div></div>
    <div class="rd-scroll" tabindex="-1">
      <div class="rd-page">
        <article lang="${escapeHTML(a.meta.lang)}">
          <p class="rd-site">${escapeHTML(a.meta.siteName)}</p>
          <h1 class="rd-title">${escapeHTML(a.meta.title)}</h1>
          <div class="rd-meta">
            ${a.meta.byline ? `<span class="rd-byline">${escapeHTML(a.meta.byline)}</span>` : ""}
            ${dateText ? `<span>${escapeHTML(dateText)}</span>` : ""}
            <span class="rd-time">${a.minutes} min read</span>
            <span>${plural(a.words, "word")}</span>
          </div>
          ${fallback ? `<div class="rd-note">This page does not look like an article, so everything readable is shown.</div>` : ""}
          ${a.words === 0 ? `<div class="rd-note">There is no readable text on this page.</div>` : ""}
          <div class="rd-body"></div>
          <div class="rd-end">Original page: <a target="_blank" rel="noopener noreferrer"></a></div>
        </article>
      </div>
    </div>`;
  const body = overlay.querySelector(".rd-body");
  // Clean, whitelisted clone (see extract.js): append its nodes directly.
  while (a.content.firstChild) body.appendChild(a.content.firstChild);
  body.querySelectorAll("a[href]").forEach((el) => { el.target = "_blank"; el.rel = "noopener noreferrer"; });
  const endLink = overlay.querySelector(".rd-end a");
  endLink.href = location.href;
  endLink.textContent = location.href;
  state.shadowRoot.appendChild(overlay);
  registerCleanup(() => overlay.remove());

  const scroller = overlay.querySelector(".rd-scroll");
  const bar = overlay.querySelector(".rd-progress > div");
  const onScroll = () => {
    const max = scroller.scrollHeight - scroller.clientHeight;
    bar.style.width = `${max > 0 ? Math.round((scroller.scrollTop / max) * 100) : 100}%`;
  };
  scroller.addEventListener("scroll", onScroll, { passive: true });

  const apply = () => {
    overlay.dataset.theme = p.theme;
    overlay.dataset.font = p.font;
    overlay.style.setProperty("--rd-size", `${p.size}px`);
    overlay.style.setProperty("--rd-width", { narrow: "560px", medium: "680px", wide: "860px" }[p.width]);
    overlay.style.setProperty("--rd-lh", { compact: "1.45", normal: "1.65", relaxed: "1.9" }[p.spacing]);
    if (root) {
      root.querySelectorAll("[data-pref]").forEach((b) => b.setAttribute("aria-pressed", String(p[b.dataset.pref] === b.dataset.val)));
      root.querySelector("#rd-size").textContent = `${p.size}px`;
      root.querySelector("#rd-smaller").disabled = p.size <= MIN_SIZE;
      root.querySelector("#rd-bigger").disabled = p.size >= MAX_SIZE;
    }
    onScroll();
    storageSet(PREF_KEY, { ...p });
  };

  // ---- Drawer --------------------------------------------------------------
  const seg = (key, opts, label) => `<div class="dt-label">${label}<div class="dt-seg" role="group" aria-label="${label}">${opts.map(([v, l]) => `<button data-pref="${key}" data-val="${v}" aria-pressed="false">${l}</button>`).join("")}</div></div>`;
  const toc = a.headings.slice(0, 40);
  let root = null;
  openDrawer(toolName(ID), "Esc returns to the page", `${styleTag()}
    <div class="dt" id="rd-root">
      <div class="dt-section">
        <div class="dt-h"><span id="rd-stats">${a.minutes} min read</span><span class="dt-count">${plural(a.words, "word")}</span></div>
        <p class="dt-muted">${escapeHTML(a.meta.title)}</p>
      </div>
      ${seg("theme", THEMES, "Theme")}
      ${seg("font", FONTS, "Font")}
      <div class="dt-label">Text size
        <div class="dt-row">
          <button class="dt-btn" id="rd-smaller" aria-label="Smaller text" title="Smaller (-)">A−</button>
          <div class="dt-grow" id="rd-size" style="text-align:center;font-weight:700;color:var(--text-primary)" aria-live="polite"></div>
          <button class="dt-btn" id="rd-bigger" aria-label="Larger text" title="Larger (+)">A+</button>
        </div>
      </div>
      ${seg("width", WIDTHS, "Line width")}
      ${seg("spacing", SPACING, "Line spacing")}
      ${toc.length >= 2 ? `<div class="dt-section"><div class="dt-h">Contents</div><div class="dt-list" id="rd-toc">${toc.map((h, i) => `<button class="dt-item" data-h="${i}" style="padding-left:${10 + (h.level - 1) * 12}px"><span class="dt-item-title">${escapeHTML(h.text)}</span></button>`).join("")}</div></div>` : ""}
      <p class="dt-muted">Keys: <span class="dt-kbd">+</span> <span class="dt-kbd">−</span> size · <span class="dt-kbd">T</span> theme · <span class="dt-kbd">F</span> font · <span class="dt-kbd">W</span> width · <span class="dt-kbd">Esc</span> exit</p>
    </div>`, (slot) => { root = slot.querySelector("#rd-root"); });
  if (!root) return;

  const cycle = (key, list) => {
    const i = list.findIndex(([v]) => v === p[key]);
    p[key] = list[(i + 1) % list.length][0];
    apply();
    showToast(`${key[0].toUpperCase() + key.slice(1)}: ${list.find(([v]) => v === p[key])[1]}`);
  };
  const resize = (d) => { p.size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, p.size + d)); apply(); };

  root.querySelectorAll("[data-pref]").forEach((b) => { b.onclick = () => { p[b.dataset.pref] = b.dataset.val; apply(); }; });
  root.querySelector("#rd-smaller").onclick = () => resize(-1);
  root.querySelector("#rd-bigger").onclick = () => resize(1);
  const bodyHeadings = Array.from(body.querySelectorAll("h1, h2, h3")).filter((h) => h.textContent.trim());
  root.querySelectorAll("[data-h]").forEach((b) => {
    b.onclick = () => {
      const h = bodyHeadings[+b.dataset.h];
      if (h) scroller.scrollTo({ top: h.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 24, behavior: "instant" });
    };
  });

  trackListener(document, "keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e)) return;
    const k = e.key;
    if (k === "+" || k === "=") resize(1);
    else if (k === "-" || k === "_") resize(-1);
    else if (k === "t" || k === "T") cycle("theme", THEMES);
    else if (k === "f" || k === "F") cycle("font", FONTS);
    else if (k === "w" || k === "W") cycle("width", WIDTHS);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  apply();
  try { scroller.focus({ preventScroll: true }); } catch (e) {}
}

function formatDate(s) {
  const ymd = String(s).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = ymd ? new Date(+ymd[1], +ymd[2] - 1, +ymd[3]) : new Date(s);
  if (Number.isNaN(d.getTime())) return String(s).slice(0, 40);
  try {
    return d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  } catch (e) {
    return d.toDateString();
  }
}
