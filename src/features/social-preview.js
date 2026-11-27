// Social Preview: how this page looks when its link is shared. Reads the
// Open Graph, Twitter/X card and standard meta tags with each network's own
// fallback order, renders a preview per network, and audits the tags (missing
// values, lengths, image size, type and aspect ratio). A draft mode lets you
// try other titles/descriptions/images and copy the resulting tags.
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { showToast } from "../ui/toast.js";
import { registerCleanup, markKeyHandled } from "../core/tool-manager.js";
import { escapeHTML, copyText, safeImageUrl } from "../utils.js";
import { sendBg } from "../core/bg.js";
import { SEO_CSS, wireTabs, fmtBytes } from "./seo/ui.js";

const TOOL = "social-preview";

const meta = (sel) => {
  const el = document.head ? document.head.querySelector(sel) || document.querySelector(sel) : document.querySelector(sel);
  return el ? (el.getAttribute("content") || el.getAttribute("href") || "").trim() : "";
};
const prop = (p) => meta(`meta[property="${p}"], meta[name="${p}"]`);
const abs = (v) => { if (!v) return ""; try { return new URL(v, document.baseURI).href; } catch (e) { return v; } };
const isAbsolute = (v) => /^https?:\/\//i.test(v || "");

export function readSocialTags() {
  const titleTag = (document.querySelector("head > title, title")?.textContent || "").replace(/\s+/g, " ").trim();
  const iconEl = document.querySelector('link[rel~="icon"][href], link[rel="shortcut icon"][href], link[rel="apple-touch-icon"][href]');
  return {
    title: titleTag,
    description: meta('meta[name="description"]'),
    canonical: (document.querySelector('link[rel="canonical"]')?.href) || "",
    favicon: iconEl ? iconEl.href : abs("/favicon.ico"),
    themeColor: meta('meta[name="theme-color"]'),
    og: {
      title: prop("og:title"),
      description: prop("og:description"),
      imageRaw: prop("og:image") || prop("og:image:url") || prop("og:image:secure_url"),
      imageAlt: prop("og:image:alt"),
      imageWidth: prop("og:image:width"),
      imageHeight: prop("og:image:height"),
      url: prop("og:url"),
      type: prop("og:type"),
      siteName: prop("og:site_name"),
      locale: prop("og:locale"),
    },
    tw: {
      card: prop("twitter:card"),
      title: prop("twitter:title"),
      description: prop("twitter:description"),
      imageRaw: prop("twitter:image") || prop("twitter:image:src"),
      imageAlt: prop("twitter:image:alt"),
      site: prop("twitter:site"),
      creator: prop("twitter:creator"),
    },
    imageSrc: abs((document.querySelector('link[rel="image_src"]')?.getAttribute("href")) || ""),
  };
}

// The values each network would use, with where each one came from.
function resolve(tags, draft) {
  const pick = (...pairs) => {
    for (const [v, from] of pairs) if (v) return { v, from };
    return { v: "", from: "missing" };
  };
  const host = location.hostname.replace(/^www\./, "");
  const ogImage = draft.image || tags.og.imageRaw;
  const twImage = draft.image || tags.tw.imageRaw;
  const title = draft.title;
  const desc = draft.description;
  return {
    host,
    url: abs(tags.og.url) || tags.canonical || location.href,
    siteName: tags.og.siteName || host,
    favicon: tags.favicon,
    themeColor: /^#[0-9a-f]{3,8}$/i.test(tags.themeColor) ? tags.themeColor : "",
    google: {
      title: pick([title, "draft"], [tags.title, "<title>"], [tags.og.title, "og:title"]),
      description: pick([desc, "draft"], [tags.description, "meta description"], [tags.og.description, "og:description"]),
    },
    og: {
      title: pick([title, "draft"], [tags.og.title, "og:title"], [tags.title, "<title>"]),
      description: pick([desc, "draft"], [tags.og.description, "og:description"], [tags.description, "meta description"]),
      image: pick([ogImage && abs(ogImage), draft.image ? "draft" : "og:image"], [tags.imageSrc, "link rel=image_src"]),
    },
    tw: {
      card: tags.tw.card || "summary", // X's default without twitter:card
      title: pick([title, "draft"], [tags.tw.title, "twitter:title"], [tags.og.title, "og:title"], [tags.title, "<title>"]),
      description: pick([desc, "draft"], [tags.tw.description, "twitter:description"], [tags.og.description, "og:description"], [tags.description, "meta description"]),
      image: pick([twImage && abs(twImage), draft.image ? "draft" : "twitter:image"], [tags.og.imageRaw && abs(tags.og.imageRaw), "og:image"]),
    },
  };
}

// --- checks -----------------------------------------------------------------
function lenCheck(list, label, value, { min = 0, max, hardMax = Infinity }) {
  const n = [...(value || "")].length;
  if (!n) return;
  if (n > hardMax) list.push({ level: "bad", text: `${label} is ${n} characters; it will be cut off (keep it under ${max}).` });
  else if (n > max) list.push({ level: "warn", text: `${label} is ${n} characters; most previews show about ${max}.` });
  else if (min && n < min) list.push({ level: "warn", text: `${label} is only ${n} characters; ${min}–${max} gives networks more to show.` });
  else list.push({ level: "good", text: `${label} length is fine (${n} characters).` });
}

function auditTags(tags, r, img) {
  const out = [];
  if (!tags.title) out.push({ level: "bad", text: "No <title> tag: search results will invent one." });
  else lenCheck(out, "<title>", tags.title, { min: 25, max: 60, hardMax: 70 });
  if (!tags.description) out.push({ level: "warn", text: "No meta description: Google will pick a snippet from the page." });
  else lenCheck(out, "Meta description", tags.description, { min: 70, max: 160, hardMax: 200 });

  if (!tags.og.title) out.push({ level: "warn", text: "og:title is missing; networks fall back to <title>." });
  else lenCheck(out, "og:title", tags.og.title, { max: 60, hardMax: 95 });
  if (!tags.og.description) out.push({ level: "warn", text: "og:description is missing." });
  else lenCheck(out, "og:description", tags.og.description, { min: 50, max: 160, hardMax: 300 });

  if (!tags.og.imageRaw && !tags.tw.imageRaw) out.push({ level: "bad", text: "No og:image or twitter:image: shares show no picture." });
  else {
    const raw = tags.og.imageRaw || tags.tw.imageRaw;
    if (!isAbsolute(raw)) out.push({ level: "warn", text: `Image URL "${raw}" is relative; use an absolute https:// URL, some crawlers do not resolve it.` });
    if (/^http:/i.test(abs(raw)) && location.protocol === "https:") out.push({ level: "warn", text: "Image is served over http on an https page." });
  }
  if (img) {
    if (img.pending) out.push({ level: "info", text: "Checking the image…" });
    else if (!img.ok) out.push({ level: "bad", text: `The share image could not be loaded (${img.error || "HTTP " + img.status}).` });
    else {
      if (/svg/i.test(img.type)) out.push({ level: "bad", text: "The share image is SVG; Facebook, X, LinkedIn and Slack do not render SVG previews. Use PNG, JPEG or WebP." });
      if (img.width && img.height) {
        const ratio = img.width / img.height;
        if (img.width < 200 || img.height < 200) out.push({ level: "bad", text: `Image is ${img.width}×${img.height}px; below the 200×200px minimum most networks accept.` });
        else if (img.width < 1200 || img.height < 600) out.push({ level: "warn", text: `Image is ${img.width}×${img.height}px; 1200×630px is recommended for large cards.` });
        else out.push({ level: "good", text: `Image is ${img.width}×${img.height}px.` });
        if (Math.abs(ratio - 1.91) > 0.25 && Math.abs(ratio - 1) > 0.05) out.push({ level: "warn", text: `Aspect ratio is ${ratio.toFixed(2)}:1; large cards crop to about 1.91:1.` });
      }
      if (img.bytes > 8 * 1024 * 1024) out.push({ level: "bad", text: `Image is ${fmtBytes(img.bytes)}; over Facebook's 8 MB and X's 5 MB limits.` });
      else if (img.bytes > 5 * 1024 * 1024) out.push({ level: "bad", text: `Image is ${fmtBytes(img.bytes)}; over X's 5 MB limit.` });
      else if (img.bytes > 1024 * 1024) out.push({ level: "warn", text: `Image is ${fmtBytes(img.bytes)}; under 1 MB loads faster in chat apps.` });
    }
  }
  if ((tags.og.imageRaw || tags.tw.imageRaw) && !tags.og.imageAlt && !tags.tw.imageAlt) out.push({ level: "info", text: "Add og:image:alt so screen-reader users know what the image shows." });
  if (!tags.og.url) out.push({ level: "info", text: "og:url is missing; the shared URL is used as-is." });
  else if (tags.canonical && abs(tags.og.url) !== tags.canonical) out.push({ level: "warn", text: "og:url and the canonical URL differ; likes and shares may be split." });
  if (!tags.og.type) out.push({ level: "info", text: 'og:type is missing (defaults to "website").' });
  if (!tags.tw.card) out.push({ level: "info", text: 'twitter:card is missing; X shows a small "summary" card.' });
  else if (!/^(summary|summary_large_image|app|player)$/.test(tags.tw.card)) out.push({ level: "bad", text: `twitter:card "${tags.tw.card}" is not a valid card type.` });
  if (!tags.og.siteName) out.push({ level: "info", text: "og:site_name is missing; Slack and Discord show the domain instead." });
  return out;
}

const LEVEL_BADGE = { good: ["seo-good", "OK"], warn: ["seo-warn", "Check"], bad: ["seo-bad", "Fix"], info: ["seo-info", "Tip"] };

// --- previews ---------------------------------------------------------------
const PREVIEW_CSS = `
<style>
  .sp-card { border-radius:12px; overflow:hidden; font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  .sp-light { --p-bg:#ffffff; --p-fg:#1b1f23; --p-sub:#565f6b; --p-line:#d9dde3; --p-link:#1a4fd1; --p-soft:#f1f3f5; }
  .sp-dark { --p-bg:#16181c; --p-fg:#e8eaed; --p-sub:#a0a8b3; --p-line:#2f3439; --p-link:#8ab4f8; --p-soft:#202327; }
  .sp-frame { background:var(--p-bg); color:var(--p-fg); padding:12px; border-radius:12px; border:1px solid var(--p-line); }
  .sp-img { display:block; width:100%; object-fit:cover; background:var(--p-soft); }
  .sp-ph { display:flex; align-items:center; justify-content:center; text-align:center; color:var(--p-sub); background:var(--p-soft); font-size:12px; padding:8px; box-sizing:border-box; }
  .sp-clamp1, .sp-clamp2, .sp-clamp3 { display:-webkit-box; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
  .sp-clamp1 { -webkit-line-clamp:1; } .sp-clamp2 { -webkit-line-clamp:2; } .sp-clamp3 { -webkit-line-clamp:3; }
  .sp-sub { color:var(--p-sub); font-size:12px; }
  .sp-src { margin-top:6px; font-size:12px; color:var(--text-secondary); }
  .sp-fav { width:18px; height:18px; border-radius:50%; background:var(--p-soft); flex:none; object-fit:contain; }
</style>`;

function imgTag(url, cls, style, alt) {
  const safe = safeImageUrl(url);
  if (!safe) return `<div class="sp-ph ${cls}" style="${style}">No image</div>`;
  return `<img class="sp-img ${cls}" style="${style}" src="${escapeHTML(safe)}" alt="${escapeHTML(alt || "")}" referrerpolicy="no-referrer" data-sp-img>`;
}

function sourceLine(...fields) {
  return `<div class="sp-src">Uses ${fields.map(([label, f]) => `${label}: <b>${escapeHTML(f.from)}</b>`).join(" · ")}</div>`;
}

const e = escapeHTML;

function renderGoogle(r) {
  let path = "";
  try { const u = new URL(r.url); path = u.pathname.split("/").filter(Boolean).map(decodeURIComponent).join(" › "); } catch (x) {}
  const t = r.google.title.v || r.host;
  const d = r.google.description.v;
  return `<div class="sp-frame">
      <div style="display:flex; gap:8px; align-items:center; margin-bottom:6px;">
        ${safeImageUrl(r.favicon) ? `<img class="sp-fav" src="${e(safeImageUrl(r.favicon))}" alt="" data-sp-img>` : `<span class="sp-fav"></span>`}
        <div style="min-width:0;"><div class="sp-clamp1" style="font-size:13px;">${e(r.siteName)}</div>
        <div class="sp-sub sp-clamp1">${e(r.host)}${path ? " › " + e(path) : ""}</div></div>
      </div>
      <div class="sp-clamp1" style="color:var(--p-link); font-size:17px; line-height:1.3;">${e(t)}</div>
      <div class="sp-clamp2" style="font-size:13px; line-height:1.45; color:var(--p-sub); margin-top:3px;">${d ? e(d) : "<i>Google picks a snippet from the page text.</i>"}</div>
    </div>${sourceLine(["title", r.google.title], ["description", r.google.description])}`;
}

function renderX(r) {
  const large = r.tw.card === "summary_large_image";
  const img = r.tw.image.v;
  const body = large
    ? `<div style="position:relative;">${imgTag(img, "", "aspect-ratio:2/1;", "")}
         <span style="position:absolute; left:8px; bottom:8px; background:rgba(0,0,0,.72); color:#fff; font-size:12px; padding:1px 6px; border-radius:4px; max-width:85%;" class="sp-clamp1">${e(r.tw.title.v || r.host)}</span></div>`
    : `<div style="display:flex; border:1px solid var(--p-line); border-radius:12px; overflow:hidden;">
         ${imgTag(img, "", "width:84px; height:84px; flex:none; border-right:1px solid var(--p-line);", "")}
         <div style="padding:8px 10px; min-width:0;"><div class="sp-sub">${e(r.host)}</div>
           <div class="sp-clamp1" style="font-size:13px;">${e(r.tw.title.v || r.host)}</div>
           <div class="sp-clamp2 sp-sub">${e(r.tw.description.v)}</div></div></div>`;
  return `<div class="sp-frame">
      <div style="${large ? "border:1px solid var(--p-line); border-radius:14px; overflow:hidden;" : ""}">${body}</div>
      ${large ? `<div class="sp-sub" style="margin-top:4px;">From ${e(r.host)}</div>` : ""}
    </div>${sourceLine(["card", { from: r.tw.card }], ["title", r.tw.title], ["image", r.tw.image])}`;
}

function renderFacebook(r) {
  return `<div class="sp-frame" style="padding:0; overflow:hidden;">
      ${imgTag(r.og.image.v, "", "aspect-ratio:1.91/1;", "")}
      <div style="padding:8px 12px; background:var(--p-soft); border-top:1px solid var(--p-line);">
        <div class="sp-sub sp-clamp1" style="text-transform:uppercase; letter-spacing:.02em;">${e(r.host)}</div>
        <div class="sp-clamp2" style="font-size:15px; font-weight:600; line-height:1.3;">${e(r.og.title.v || r.host)}</div>
        <div class="sp-sub sp-clamp1">${e(r.og.description.v)}</div>
      </div>
    </div>${sourceLine(["title", r.og.title], ["image", r.og.image])}`;
}

function renderLinkedIn(r) {
  return `<div class="sp-frame" style="padding:0; overflow:hidden;">
      ${imgTag(r.og.image.v, "", "aspect-ratio:1.91/1;", "")}
      <div style="padding:8px 12px; border-top:1px solid var(--p-line);">
        <div class="sp-clamp2" style="font-size:14px; font-weight:600; line-height:1.35;">${e(r.og.title.v || r.host)}</div>
        <div class="sp-sub sp-clamp1" style="margin-top:2px;">${e(r.host)}</div>
      </div>
    </div>${sourceLine(["title", r.og.title], ["image", r.og.image])}`;
}

function renderSlack(r) {
  return `<div class="sp-frame">
      <div style="border-left:4px solid var(--p-line); padding-left:10px;">
        <div style="display:flex; gap:6px; align-items:center;">
          ${safeImageUrl(r.favicon) ? `<img class="sp-fav" style="border-radius:3px; width:16px; height:16px;" src="${e(safeImageUrl(r.favicon))}" alt="" data-sp-img>` : ""}
          <b style="font-size:13px;">${e(r.siteName)}</b></div>
        <div class="sp-clamp2" style="color:var(--p-link); font-weight:700; font-size:14px; margin-top:2px;">${e(r.og.title.v || r.host)}</div>
        <div class="sp-clamp3" style="font-size:13px; line-height:1.4;">${e(r.og.description.v)}</div>
        ${r.og.image.v ? `<div style="margin-top:6px; max-width:240px; border-radius:8px; overflow:hidden;">${imgTag(r.og.image.v, "", "aspect-ratio:1.91/1;", "")}</div>` : ""}
      </div>
    </div>${sourceLine(["site", { from: r.siteName === r.host ? "domain" : "og:site_name" }], ["title", r.og.title], ["image", r.og.image])}`;
}

function renderDiscord(r) {
  const large = r.tw.card === "summary_large_image";
  const color = r.themeColor || "#4f545c";
  const img = r.og.image.v || r.tw.image.v;
  return `<div class="sp-frame sp-dark" style="background:#2b2d31; border-color:#3a3c42; color:#dbdee1; --p-sub:#b5bac1; --p-soft:#1e1f22; --p-link:#00a8fc;">
      <div style="border-left:4px solid ${e(color)}; background:#232428; border-radius:4px; padding:8px 10px; display:flex; gap:8px;">
        <div style="min-width:0; flex:1;">
          <div class="sp-sub sp-clamp1">${e(r.siteName)}</div>
          <div class="sp-clamp2" style="color:var(--p-link); font-weight:600; font-size:14px;">${e(r.og.title.v || r.host)}</div>
          <div class="sp-clamp3" style="font-size:13px; line-height:1.4;">${e(r.og.description.v)}</div>
          ${large && img ? `<div style="margin-top:6px; border-radius:4px; overflow:hidden;">${imgTag(img, "", "aspect-ratio:1.91/1;", "")}</div>` : ""}
        </div>
        ${!large && img ? `<div style="width:64px; flex:none; border-radius:4px; overflow:hidden;">${imgTag(img, "", "width:64px; height:64px;", "")}</div>` : ""}
      </div>
    </div>${sourceLine(["accent", { from: r.themeColor ? "theme-color" : "default" }], ["title", r.og.title])}`;
}

const NETWORKS = [
  ["google", "Google", renderGoogle],
  ["x", "X", renderX],
  ["facebook", "Facebook", renderFacebook],
  ["linkedin", "LinkedIn", renderLinkedIn],
  ["slack", "Slack", renderSlack],
  ["discord", "Discord", renderDiscord],
];

function metaSnippet(tags, r) {
  const lines = [];
  const add = (attr, key, val) => { if (val) lines.push(`<meta ${attr}="${key}" content="${String(val).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}">`); };
  add("property", "og:type", tags.og.type || "website");
  add("property", "og:url", r.url);
  add("property", "og:site_name", r.siteName);
  add("property", "og:title", r.og.title.v);
  add("property", "og:description", r.og.description.v);
  add("property", "og:image", r.og.image.v);
  add("property", "og:image:alt", tags.og.imageAlt);
  add("name", "twitter:card", tags.tw.card || (r.og.image.v ? "summary_large_image" : "summary"));
  add("name", "twitter:site", tags.tw.site);
  add("name", "twitter:title", r.tw.title.v);
  add("name", "twitter:description", r.tw.description.v);
  add("name", "twitter:image", r.tw.image.v);
  return lines.join("\n");
}

export function setupSocialPreview() {
  const tags = readSocialTags();
  const draft = { title: "", description: "", image: "" };
  const ui = { tab: "google", theme: "light" };
  const imgCache = new Map(); // url -> info
  let alive = true;
  registerCleanup(() => { alive = false; });

  const html = `${SEO_CSS}${PREVIEW_CSS}
    <div class="seo-wrap" id="sp-root">
      <div class="seo-row" style="justify-content:space-between;">
        <span id="sp-score" class="seo-badge seo-neutral" aria-live="polite"></span>
        <button class="seo-btn" id="sp-theme" aria-pressed="false" title="Switch previews between light and dark (T)">Dark previews</button>
      </div>
      <div class="seo-tabs" role="tablist" aria-label="Network" id="sp-tabs">
        ${NETWORKS.map(([id, label], i) => `<button class="seo-tab" role="tab" data-tab="${id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${label}</button>`).join("")}
      </div>
      <div id="sp-preview" role="tabpanel" aria-label="Preview"></div>
      <div class="seo-card">
        <h4>Checks</h4>
        <div class="seo-list" id="sp-checks"></div>
      </div>
      <details class="seo-card" id="sp-draft">
        <summary style="cursor:pointer; font-weight:700;">Try other text or image</summary>
        <div class="seo-list" style="margin-top:8px;">
          <label class="seo-muted">Title <input class="seo-input" style="width:100%; box-sizing:border-box;" id="sp-d-title" maxlength="300" autocomplete="off"></label>
          <label class="seo-muted">Description <textarea class="seo-input" style="width:100%; box-sizing:border-box; min-height:54px; resize:vertical;" id="sp-d-desc" maxlength="600"></textarea></label>
          <label class="seo-muted">Image URL <input class="seo-input" style="width:100%; box-sizing:border-box;" id="sp-d-image" maxlength="2048" autocomplete="off" placeholder="https://…"></label>
          <div class="seo-row"><button class="seo-btn" id="sp-d-reset">Reset to page tags</button></div>
        </div>
      </details>
      <div class="seo-card">
        <h4>Tags found</h4>
        <dl class="seo-kv" id="sp-tags"></dl>
      </div>
      <div class="seo-row">
        <button class="seo-btn primary" id="sp-copy" title="Copy a complete set of Open Graph and X tags">Copy meta tags</button>
        <button class="seo-btn" id="sp-reload" title="Read the tags again (R)">Re-read tags</button>
      </div>
      <div class="seo-muted">Previews are approximations. Networks cache previews; after changing tags, ask each one to re-scrape.</div>
    </div>`;

  openDrawer(toolName(TOOL), "How the page looks when shared", html, (slot) => {
    const $ = (s) => slot.querySelector(s);

    const currentImage = (r) => r.og.image.v || r.tw.image.v;

    const ensureImageInfo = (url) => {
      if (!url || !/^https?:/i.test(url) || imgCache.has(url)) return;
      imgCache.set(url, { pending: true });
      sendBg("seo:imageInfo", { url }).then(
        (info) => { imgCache.set(url, info || { ok: false, error: "No answer" }); if (alive) render(); },
        (err) => { imgCache.set(url, { ok: false, error: err.message }); if (alive) render(); }
      );
    };

    const render = () => {
      const r = resolve(tags, draft);
      const net = NETWORKS.find((n) => n[0] === ui.tab) || NETWORKS[0];
      const imgUrl = currentImage(r);
      ensureImageInfo(imgUrl);
      const info = imgUrl ? imgCache.get(imgUrl) : null;

      const preview = $("#sp-preview");
      preview.className = `sp-card ${ui.theme === "dark" ? "sp-dark" : "sp-light"}`;
      preview.innerHTML = net[2](r);
      preview.setAttribute("aria-label", `${net[1]} preview`);
      preview.querySelectorAll("img[data-sp-img]").forEach((im) => {
        im.addEventListener("error", () => {
          const ph = document.createElement("div");
          ph.className = "sp-ph";
          ph.style.cssText = im.style.cssText + (im.classList.contains("sp-fav") ? "" : "min-height:60px;");
          ph.textContent = im.classList.contains("sp-fav") ? "" : "Image not loaded here (missing, or blocked by this page)";
          if (im.classList.contains("sp-fav")) ph.className = "sp-fav";
          im.replaceWith(ph);
        }, { once: true });
      });

      const checks = auditTags(tags, r, info && imgUrl ? info : null);
      if (draft.title || draft.description || draft.image) checks.unshift({ level: "info", text: "Showing your draft text; the page itself is unchanged." });
      $("#sp-checks").innerHTML = checks.map((c) => {
        const [cls, word] = LEVEL_BADGE[c.level];
        return `<div class="seo-row tight sp-check" data-level="${c.level}" style="flex-wrap:nowrap; align-items:flex-start;"><span class="seo-badge ${cls}" style="min-width:42px; justify-content:center;">${word}</span><span class="seo-muted" style="color:var(--text-primary);">${e(c.text)}</span></div>`;
      }).join("");
      const bad = checks.filter((c) => c.level === "bad").length;
      const warn = checks.filter((c) => c.level === "warn").length;
      const score = $("#sp-score");
      score.className = `seo-badge ${bad ? "seo-bad" : warn ? "seo-warn" : "seo-good"}`;
      score.textContent = bad ? `${bad} to fix · ${warn} to check` : warn ? `${warn} to check` : "Ready to share";

      const rows = [
        ["<title>", tags.title], ["description", tags.description],
        ["og:title", tags.og.title], ["og:description", tags.og.description], ["og:image", tags.og.imageRaw],
        ["og:url", tags.og.url], ["og:type", tags.og.type], ["og:site_name", tags.og.siteName],
        ["twitter:card", tags.tw.card], ["twitter:title", tags.tw.title], ["twitter:image", tags.tw.imageRaw],
        ["twitter:site", tags.tw.site], ["theme-color", tags.themeColor],
      ];
      if (info && info.ok) rows.push(["image file", `${info.width ? `${info.width}×${info.height}px · ` : ""}${fmtBytes(info.bytes)} · ${info.type || "unknown type"}`]);
      $("#sp-tags").innerHTML = rows.map(([k, v]) => `<dt>${e(k)}</dt><dd class="${v ? "" : "seo-muted"}">${v ? e(v) : "not set"}</dd>`).join("");
    };

    const tabs = wireTabs($("#sp-tabs"), (id) => { ui.tab = id; render(); });
    const toggleTheme = () => {
      ui.theme = ui.theme === "dark" ? "light" : "dark";
      $("#sp-theme").setAttribute("aria-pressed", ui.theme === "dark" ? "true" : "false");
      $("#sp-theme").textContent = ui.theme === "dark" ? "Light previews" : "Dark previews";
      render();
    };
    $("#sp-theme").onclick = toggleTheme;

    let t = null;
    const onDraft = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        draft.title = $("#sp-d-title").value.trim();
        draft.description = $("#sp-d-desc").value.trim();
        const img = $("#sp-d-image").value.trim();
        draft.image = img && safeImageUrl(img) && /^https?:/i.test(safeImageUrl(img)) ? safeImageUrl(img) : "";
        if (alive) render();
      }, 150);
    };
    registerCleanup(() => clearTimeout(t));
    for (const id of ["#sp-d-title", "#sp-d-desc", "#sp-d-image"]) {
      $(id).addEventListener("input", onDraft);
      $(id).addEventListener("keydown", (ev) => {
        if (ev.key === "Escape" && ev.target.value) { ev.preventDefault(); markKeyHandled(ev); ev.target.value = ""; onDraft(); }
      });
    }
    $("#sp-d-reset").onclick = () => {
      for (const id of ["#sp-d-title", "#sp-d-desc", "#sp-d-image"]) $(id).value = "";
      onDraft();
    };
    $("#sp-copy").onclick = () => copyText(metaSnippet(tags, resolve(tags, draft)), showToast, "Copied meta tags");
    $("#sp-reload").onclick = () => {
      Object.assign(tags, readSocialTags());
      imgCache.clear();
      render();
      showToast("Tags re-read");
    };
    $("#sp-root").addEventListener("keydown", (ev) => {
      if (ev.target.matches("input, textarea") || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === "t") { ev.preventDefault(); toggleTheme(); }
      else if (ev.key === "r") { ev.preventDefault(); $("#sp-reload").click(); }
      else if (/^[1-6]$/.test(ev.key)) { ev.preventDefault(); tabs.select(NETWORKS[+ev.key - 1][0]); }
    });
    render();
  });

}
