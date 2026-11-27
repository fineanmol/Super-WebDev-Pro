// Main-content extraction (a small Readability-style scorer) and a cleaning
// cloner shared by Page to Markdown, Reader Mode and Save as PDF.
//
// cleanClone() walks the LIVE tree, so it can drop what the user cannot see
// (display:none, aria-hidden, our HUD), and copies only a whitelist of
// elements and attributes: the result never carries scripts, event handlers,
// inline styles or javascript: URLs, and is safe to insert into the HUD.
import { state } from "../../state.js";
import { cleanText } from "./common.js";

const POSITIVE = /article|body|content|entry|hentry|h-entry|main|page|post|text|blog|story|prose|markdown|readme/i;
const NEGATIVE = /\b(ad|ads|advert|adsbox|author|banner|breadcrumbs?|byline|dateline|combx|comment|com-|contact|cookie|consent|footer|footnote|gdpr|masthead|media-?share|meta|modal|nav|newsletter|outbrain|pager|pagination|popup|promo|related|remark|rss|scroll|share|shoutbox|sidebar|skyscraper|social|sponsor|subscribe|tags?|taboola|tool|widget)\b/i;
const UNLIKELY_ROLES = new Set(["navigation", "banner", "complementary", "contentinfo", "search", "dialog", "alertdialog", "menu", "menubar"]);

const DROP_TAGS = new Set(["script", "style", "noscript", "template", "iframe", "frame", "object", "embed", "form", "button", "input", "select", "textarea", "option", "label", "nav", "aside", "footer", "dialog", "link", "meta", "svg", "canvas", "math", "map", "slot"]);

// Elements kept as-is (others are unwrapped: their children are kept).
const KEEP_TAGS = new Set(["a", "abbr", "address", "article", "b", "blockquote", "br", "caption", "cite", "code", "col", "colgroup", "dd", "del", "details", "dfn", "div", "dl", "dt", "em", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "i", "img", "picture", "ins", "kbd", "li", "main", "mark", "ol", "p", "pre", "q", "s", "samp", "section", "small", "span", "strike", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "time", "tr", "u", "ul", "var", "video", "audio", "source"]);

const KEEP_ATTRS = { a: ["href", "title"], img: ["src", "alt", "title", "width", "height"], td: ["colspan", "rowspan", "align"], th: ["colspan", "rowspan", "align", "scope"], ol: ["start", "reversed"], time: ["datetime"], abbr: ["title"], code: ["class"], pre: ["class"], video: ["src", "poster"], audio: ["src"], source: ["src", "type"], q: ["cite"], blockquote: ["cite"] };

export function safeUrl(raw, kind = "link") {
  if (!raw) return "";
  try {
    const u = new URL(String(raw).trim(), document.baseURI);
    if (u.protocol === "http:" || u.protocol === "https:") return u.href;
    if (kind === "link" && u.protocol === "mailto:") return u.href;
    if (kind === "image" && u.protocol === "data:" && /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)/i.test(u.href)) return u.href;
  } catch (e) {}
  return "";
}

function isHud(el) {
  return state.hostEl && (el === state.hostEl || state.hostEl.contains(el));
}

function hidden(el) {
  if (el.hidden || el.getAttribute("aria-hidden") === "true") return true;
  const cs = getComputedStyle(el);
  return cs.display === "none" || cs.visibility === "hidden";
}

function classAndId(el) {
  return `${typeof el.className === "string" ? el.className : ""} ${el.id || ""}`;
}

export function linkDensity(el) {
  const len = (el.textContent || "").trim().length;
  if (!len) return 0;
  let links = 0;
  el.querySelectorAll("a").forEach((a) => { links += (a.textContent || "").trim().length; });
  return links / len;
}

function imageSrc(img) {
  const lazy = img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original");
  const cur = img.currentSrc || img.getAttribute("src") || "";
  if (lazy && (!cur || /^data:/.test(cur))) return safeUrl(lazy, "image");
  return safeUrl(cur, "image") || safeUrl(lazy, "image");
}

function cloneImg(n) {
  const src = imageSrc(n);
  if (!src) return null;
  const img = document.createElement("img");
  img.setAttribute("src", src);
  for (const a of ["alt", "title", "width", "height"]) if (n.hasAttribute(a)) img.setAttribute(a, n.getAttribute(a));
  return img;
}

// Clones `root` keeping only readable content.
// opts.junk: also drop clutter blocks (share bars, related lists, ...).
const CHROME_TAGS = new Set(["nav", "aside", "footer"]);

export function cleanClone(root, { junk = true, keepHeader = true, keepChrome = false, includeSelf = false } = {}) {
  const doc = document;
  const walk = (node, out, depth) => {
    for (const n of Array.isArray(node) ? node : Array.from(node.childNodes)) {
      if (n.nodeType === 3) { out.appendChild(doc.createTextNode(n.data)); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (isHud(n)) continue;
      if (DROP_TAGS.has(tag) && !(keepChrome && CHROME_TAGS.has(tag))) continue;
      if (hidden(n)) continue;
      const role = n.getAttribute("role");
      if (!keepChrome && role && UNLIKELY_ROLES.has(role)) continue;
      if (junk && tag !== "table" && !/^(h[1-6]|pre|code|li|td|th|tr|tbody|thead|p)$/.test(tag)) {
        const ci = classAndId(n);
        if (NEGATIVE.test(ci) && !POSITIVE.test(ci)) {
          const len = (n.textContent || "").trim().length;
          if (len < 600 || linkDensity(n) > 0.4) continue;
        }
      }
      if (tag === "header" && !keepHeader) continue;
      if (tag === "img" || tag === "picture") {
        const src = tag === "img" ? n : n.querySelector("img");
        const img = src && cloneImg(src);
        if (img) out.appendChild(img);
        continue;
      }
      if (n.shadowRoot && !n.firstElementChild) {
        // Open shadow DOM with content only inside it (web components).
        const wrap = doc.createElement("div");
        walk(n.shadowRoot, wrap, depth + 1);
        out.appendChild(wrap);
        continue;
      }
      if (!KEEP_TAGS.has(tag)) {
        walk(n, out, depth + 1);
        continue;
      }
      const el = doc.createElement(tag);
      for (const a of KEEP_ATTRS[tag] || []) {
        if (!n.hasAttribute(a)) continue;
        let v = n.getAttribute(a);
        if (a === "href") { v = safeUrl(v, "link"); if (!v) continue; }
        if (a === "src" || a === "poster") { v = safeUrl(v, tag === "img" ? "image" : "media"); if (!v) continue; }
        if (a === "class") v = (v.match(/(?:language|lang|highlight-source)-[\w+#-]+/g) || []).join(" ");
        if (v) el.setAttribute(a, v);
      }
      if (tag === "a" && n.getAttribute("href") && n.getAttribute("href").startsWith("#")) el.removeAttribute("href");
      if (tag === "details") el.setAttribute("open", "");
      walk(n, el, depth + 1);
      out.appendChild(el);
    }
  };
  const container = doc.createElement("div");
  walk(includeSelf ? [root] : root, container, 0);
  return container;
}

// Text-heavy blocks score their parent and grandparent; the best container
// (minus link-heavy clutter) wins.
export function findMainContent() {
  const body = document.body;
  if (!body) return null;
  const scores = new Map();
  const base = (el) => {
    let s = 0;
    const tag = el.localName;
    if (tag === "article") s += 15;
    else if (tag === "main") s += 8;
    else if (tag === "div" || tag === "section") s += 4;
    else if (tag === "pre" || tag === "td" || tag === "blockquote") s += 3;
    else if (tag === "ul" || tag === "ol" || tag === "form" || tag === "dl") s -= 3;
    else if (/^h[1-6]$/.test(tag) || tag === "th") s -= 5;
    const ci = classAndId(el);
    if (NEGATIVE.test(ci)) s -= 25;
    if (POSITIVE.test(ci)) s += 25;
    const role = el.getAttribute("role");
    if (role === "main" || role === "article") s += 15;
    if (role && UNLIKELY_ROLES.has(role)) s -= 40;
    return s;
  };
  const add = (el, v) => {
    if (!el || el === document.documentElement || isHud(el)) return;
    if (!scores.has(el)) scores.set(el, base(el));
    scores.set(el, scores.get(el) + v);
  };
  const blocks = body.querySelectorAll("p, pre, blockquote, td, li, h2, h3");
  let i = 0;
  for (const b of blocks) {
    if (++i > 4000) break;
    if (isHud(b) || b.closest("nav, aside, footer, [role=navigation], [role=complementary], [role=contentinfo]")) continue;
    const text = (b.textContent || "").trim();
    if (text.length < 25 && !/^h[23]$/.test(b.localName)) continue;
    if (!b.getClientRects().length) continue;
    const s = /^h[23]$/.test(b.localName) ? 2 : 1 + (text.split(/[,，、]/).length - 1) + Math.min(Math.floor(text.length / 100), 3);
    add(b.parentElement, s);
    add(b.parentElement && b.parentElement.parentElement, s / 2);
    const ggp = b.parentElement && b.parentElement.parentElement && b.parentElement.parentElement.parentElement;
    add(ggp, s / 3);
  }
  let top = null;
  let best = -Infinity;
  for (const [el, s] of scores) {
    const final = s * (1 - linkDensity(el));
    if (final > best) { best = final; top = el; }
  }
  const semantic = body.querySelector("article, [role=article], main, [role=main], [itemprop=articleBody]");
  if (!top || (top.textContent || "").trim().length < 250) top = semantic || top || body;
  // A paragraph-only winner inside an article: widen to the article so its
  // headings, lists and figures come along.
  const art = top.closest && top.closest("article, [role=article], main, [role=main], [itemprop=articleBody]");
  if (art && art !== body && (art.textContent || "").length < (top.textContent || "").length * 3) top = art;
  return top;
}

function meta(...names) {
  for (const n of names) {
    const el = document.querySelector(`meta[property="${n}"], meta[name="${n}"], meta[itemprop="${n}"]`);
    const v = el && el.getAttribute("content");
    if (v && v.trim()) return cleanText(v);
  }
  return "";
}

export function pageMeta() {
  const h1 = document.querySelector("article h1, main h1, h1");
  const title = cleanText(meta("og:title", "twitter:title") || (h1 && h1.textContent) || document.title || location.hostname);
  let byline = meta("author", "article:author", "parsely-author");
  if (!byline) {
    const b = document.querySelector("[rel=author], [itemprop=author], .byline, .author, .post-author");
    if (b && !isHud(b)) byline = cleanText(b.textContent).slice(0, 120);
  }
  const timeEl = document.querySelector("article time[datetime], main time[datetime], time[datetime]");
  const published = meta("article:published_time", "datePublished", "date") || (timeEl ? timeEl.getAttribute("datetime") : "");
  return {
    title,
    byline: byline.replace(/^by\s+/i, ""),
    siteName: meta("og:site_name", "application-name") || location.hostname.replace(/^www\./, ""),
    published,
    description: meta("description", "og:description"),
    lang: document.documentElement.getAttribute("lang") || "",
    url: location.href,
  };
}

// The article: { meta, source (live element), content (clean detached div),
// words, minutes, images, headings }.
export function extractArticle({ element = null, whole = false } = {}) {
  const source = element || (whole ? document.body : findMainContent()) || document.body;
  const content = cleanClone(source, { junk: !element && !whole, keepChrome: !!element || whole, includeSelf: !!element });
  const info = pageMeta();
  // Drop a leading heading that only repeats the title.
  const firstH = element || whole ? null : content.querySelector("h1, h2");
  if (firstH && cleanText(firstH.textContent).toLowerCase() === info.title.toLowerCase()
      && content.textContent.indexOf(firstH.textContent) < 200) {
    firstH.remove();
  }
  // Remove empty wrappers left behind.
  content.querySelectorAll("div, span, section, p, li").forEach((el) => {
    if (!el.textContent.trim() && !el.querySelector("img, video, audio, br, hr, table, pre")) el.remove();
  });
  const text = cleanText(content.textContent);
  const words = text ? (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length : 0;
  const images = content.querySelectorAll("img").length;
  const minutes = Math.max(1, Math.round(words / 230 + images * 0.08));
  const headings = Array.from(content.querySelectorAll("h1, h2, h3")).map((h) => ({ level: +h.localName[1], text: cleanText(h.textContent) })).filter((h) => h.text);
  return { meta: info, source, content, words, minutes, images, headings };
}
