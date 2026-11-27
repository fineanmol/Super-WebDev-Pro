// Email Finder: lists the contact details a page publishes. Emails from
// mailto: links, visible text, obfuscated "name at domain dot com" forms,
// Cloudflare-protected addresses and JSON-LD; phone numbers from tel: links
// and text; social profile links. Everything stays on the page: nothing is
// sent anywhere.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { showToast } from "../ui/toast.js";
import { registerCleanup, markKeyHandled } from "../core/tool-manager.js";
import { escapeHTML, copyText } from "../utils.js";
import { SEO_CSS, toCsv, downloadText, hostSlug, locateElement, hideHighlight, wireTabs, onActivate } from "./seo/ui.js";

const TOOL = "email-finder";
const MAX_TEXT = 2_000_000;

const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}/g;
// Obfuscated forms. Every repetition starts with an explicit separator token,
// so the patterns stay linear on long text (no nested ambiguous quantifiers).
//   "jane [at] example [dot] com", "jane(at)example(dot)co(dot)uk", "jane {at} example.com"
const OBF_BRACKET_RE = /([A-Za-z0-9._%+-]{1,64})\s*[[({<]\s*at\s*[\])}>]\s*([A-Za-z0-9-]{1,63}(?:(?:\s*[[({<]\s*dot\s*[\])}>]\s*|\.)[A-Za-z0-9-]{1,63}){1,5})/gi;
//   "jane at example dot com" (plain words need "dot", not ".", to avoid "look at example.com")
const OBF_WORDS_RE = /([A-Za-z0-9._%+-]{1,64}) +at +([A-Za-z0-9-]{1,63}(?: +dot +[A-Za-z0-9-]{1,63}){1,5})\b/gi;
const DOT_TOKEN_RE = /\s*[[({<]\s*dot\s*[\])}>]\s*| +dot +/gi;
const PHONE_RE = /(?:(?<![\w+])\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]\d{2,5}){1,4}(?!\w)/g;
const FILE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|css|js|mjs|json|xml|ico|woff2?|ttf)$/i;
const PLACEHOLDER = /^(?:you|your|name|user|username|email|example|someone|test|john\.?doe|jane\.?doe)@(?:example|domain|email|yourdomain|company)\./i;

const SOCIAL = [
  ["X / Twitter", /^(?:www\.|mobile\.)?(?:twitter|x)\.com$/, /^\/(?!intent|share|home|search|hashtag|i\/)([A-Za-z0-9_]{1,15})\/?$/],
  ["Facebook", /^(?:www\.|m\.|web\.)?facebook\.com$|^fb\.com$/, /^\/(?!sharer|share|dialog|plugins|tr\b)([^/?#]+)/],
  ["Instagram", /^(?:www\.)?instagram\.com$/, /^\/(?!p\/|reel\/|explore)([A-Za-z0-9_.]+)\/?$/],
  ["LinkedIn", /^(?:[a-z]{2,3}\.|www\.)?linkedin\.com$/, /^\/(?:in|company|school|showcase)\/[^/]+/],
  ["GitHub", /^(?:www\.)?github\.com$/, /^\/(?!(?:sponsors|features|about|login|join|signup|pricing|platform|marketplace|trending|enterprise|team|topics|collections|explore|events|solutions|resources|security|customer-stories|readme|site|contact|orgs|organizations|settings|notifications|codespaces|copilot|apps|new|search|pulls|issues|mobile|education|nonprofit|partners|premium-support|newsroom|why-github|home)(?:\/|$))([A-Za-z0-9-]+)(?:\/[^/]+)?\/?$/],
  ["YouTube", /^(?:www\.|m\.)?youtube\.com$/, /^\/(?:@[^/]+|c\/[^/]+|channel\/[^/]+|user\/[^/]+)/],
  ["TikTok", /^(?:www\.)?tiktok\.com$/, /^\/@[^/]+\/?$/],
  ["Threads", /^(?:www\.)?threads\.(?:net|com)$/, /^\/@[^/]+\/?$/],
  ["Bluesky", /^bsky\.app$/, /^\/profile\/[^/]+\/?$/],
  ["Mastodon", /^(?:mastodon\.[a-z.]+|mstdn\.[a-z.]+|fosstodon\.org|hachyderm\.io)$/, /^\/@[^/]+\/?$/],
  ["Pinterest", /^(?:[a-z]{2}\.|www\.)?pinterest\.[a-z.]+$/, /^\/(?!pin\/)([A-Za-z0-9_]+)\/?$/],
  ["Reddit", /^(?:www\.|old\.)?reddit\.com$/, /^\/(?:r|user|u)\/[^/]+\/?$/],
  ["Telegram", /^(?:t\.me|telegram\.me)$/, /^\/(?!share)[A-Za-z0-9_]{3,}\/?$/],
  ["WhatsApp", /^(?:wa\.me|api\.whatsapp\.com)$/, /^\/\d{6,}|^\/send/],
  ["Discord", /^(?:discord\.gg|discord\.com)$/, /^\/(?:invite\/)?[A-Za-z0-9-]+\/?$/],
  ["Dribbble", /^(?:www\.)?dribbble\.com$/, /^\/[A-Za-z0-9_-]+\/?$/],
  ["Behance", /^(?:www\.)?behance\.net$/, /^\/[A-Za-z0-9_-]+\/?$/],
];

function isOurs(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  return !!(el && state.hostEl && (el === state.hostEl || state.hostEl.contains(el)));
}

function normalizeEmail(raw) {
  let e = String(raw || "").trim().replace(/^mailto:/i, "");
  e = e.split("?")[0];
  try { e = decodeURIComponent(e); } catch (x) {}
  e = e.replace(/^[.\s]+|[.\s]+$/g, "");
  const at = e.lastIndexOf("@");
  if (at < 1) return null;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1).toLowerCase();
  if (!/^[A-Za-z0-9._%+-]{1,64}$/.test(local) || local.startsWith(".") || local.includes("..")) return null;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(domain)) return null;
  if (FILE_EXT.test(e)) return null; // image@2x.png and friends
  return `${local}@${domain}`;
}

function cfDecode(hex) {
  if (!/^[0-9a-f]{4,}$/i.test(hex) || hex.length % 2) return null;
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

function normalizePhone(raw) {
  const s = String(raw || "").replace(/^tel:/i, "").trim();
  let v;
  try { v = decodeURIComponent(s); } catch (e) { v = s; }
  const digits = v.replace(/[^\d]/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return { display: v.replace(/\s+/g, " ").trim(), key: (v.trim().startsWith("+") ? "+" : "") + digits };
}

// Rejects dates, version numbers, prices and long id strings that the phone
// pattern would otherwise pick up from body text.
function plausibleTextPhone(m, context) {
  const digits = m.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return false;
  if (/^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/.test(m.trim()) || /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/.test(m.trim())) return false;
  if (/^\d{1,2}\.\d{1,3}\.\d{1,3}(?:\.\d+)*$/.test(m.trim())) return false; // 1.2.3 versions, not 415.555.0145
  if (/[$€£¥]\s*$/.test(context.before)) return false;
  // Plain digit runs without separators or a + prefix are rarely phone numbers.
  if (!/[\s().-]/.test(m.trim()) && !m.trim().startsWith("+")) return false;
  return /(?:tel|phone|call|fon|mobile|cell|fax|whatsapp|☎|📞|\+)/i.test(context.before + m) || /^\+|^\(/.test(m.trim()) || /\d{3}[\s.-]\d{3,4}[\s.-]\d{3,4}/.test(m);
}

function socialOf(href, opts = {}) {
  let u;
  try { u = new URL(href, location.href); } catch (e) { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  const here = (location.hostname || "").toLowerCase();
  for (const [network, hostRe, pathRe] of SOCIAL) {
    // On the network's own site (github.com, x.com…) its links are the site's
    // navigation, not the page owner's contact profiles.
    if (opts.skipOwnNetwork && hostRe.test(here) && hostRe.test(host)) return null;
    if (hostRe.test(host) && pathRe.test(u.pathname)) {
      const clean = `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
      return { network, url: clean, key: clean.toLowerCase().replace(/^https?:\/\/(www\.|m\.|mobile\.)?/, "") };
    }
  }
  return null;
}

export function scanContacts(root = document) {
  const found = { email: new Map(), phone: new Map(), social: new Map() };
  const add = (kind, key, value, source, el, extra = {}) => {
    const map = found[kind];
    let rec = map.get(key);
    if (!rec) {
      rec = { kind, value, sources: new Set(), count: 0, els: [], ...extra };
      map.set(key, rec);
    }
    rec.count++;
    rec.sources.add(source);
    if (el && rec.els.length < 20 && !rec.els.includes(el)) rec.els.push(el);
  };

  // Links: mailto:, tel:, social profiles.
  for (const a of root.querySelectorAll("a[href], area[href]")) {
    if (isOurs(a)) continue;
    const href = a.getAttribute("href") || "";
    if (/^\s*mailto:/i.test(href)) {
      const list = href.replace(/^\s*mailto:/i, "").split("?")[0].split(/[,;]/);
      for (const part of list) {
        const e = normalizeEmail(part);
        if (e) add("email", e.toLowerCase(), e, "mailto link", a);
      }
      // cc= / bcc= addresses
      const q = href.split("?")[1];
      if (q) {
        for (const [k, v] of new URLSearchParams(q)) {
          if (/^b?cc$/i.test(k)) for (const part of v.split(/[,;]/)) { const e = normalizeEmail(part); if (e) add("email", e.toLowerCase(), e, "mailto link", a); }
        }
      }
    } else if (/^\s*(?:tel|callto):/i.test(href)) {
      const p = normalizePhone(href.replace(/^\s*callto:/i, "tel:"));
      if (p) add("phone", p.key, p.display, "tel link", a);
    } else {
      const s = socialOf(href, { skipOwnNetwork: true });
      if (s) add("social", s.key, s.url, "link", a, { network: s.network });
    }
  }

  // Cloudflare email protection.
  for (const el of root.querySelectorAll("[data-cfemail]")) {
    const e = normalizeEmail(cfDecode(el.getAttribute("data-cfemail")));
    if (e) add("email", e.toLowerCase(), e, "Cloudflare-protected", el);
  }
  for (const a of root.querySelectorAll('a[href*="/cdn-cgi/l/email-protection#"]')) {
    const e = normalizeEmail(cfDecode((a.getAttribute("href") || "").split("#")[1] || ""));
    if (e) add("email", e.toLowerCase(), e, "Cloudflare-protected", a);
  }

  // Visible text, node by node so each hit can point at its element.
  const walker = document.createTreeWalker(root.body || root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA)$/.test(p.tagName)) return NodeFilter.FILTER_REJECT;
      if (isOurs(n)) return NodeFilter.FILTER_REJECT;
      return n.data.length > 4 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  let total = 0;
  for (let n = walker.nextNode(); n && total < MAX_TEXT; n = walker.nextNode()) {
    const text = n.data;
    total += text.length;
    const el = n.parentElement;
    for (const m of text.matchAll(EMAIL_RE)) {
      const e = normalizeEmail(m[0]);
      if (e) add("email", e.toLowerCase(), e, "page text", el);
    }
    if (/\bat\b/i.test(text)) {
      for (const re of [OBF_BRACKET_RE, OBF_WORDS_RE]) {
        re.lastIndex = 0;
        for (const m of text.matchAll(re)) {
          const domain = m[2].replace(DOT_TOKEN_RE, ".");
          if (!domain.includes(".")) continue;
          const e = normalizeEmail(`${m[1]}@${domain}`);
          if (e) add("email", e.toLowerCase(), e, "obfuscated text", el, { raw: m[0].trim() });
        }
      }
    }
    if (/\d{3}/.test(text)) {
      for (const m of text.matchAll(PHONE_RE)) {
        const before = text.slice(Math.max(0, m.index - 24), m.index);
        if (!plausibleTextPhone(m[0], { before })) continue;
        const p = normalizePhone(m[0]);
        if (p) add("phone", p.key, p.display, "page text", el);
      }
    }
  }

  // Structured data (schema.org contact points).
  for (const s of root.querySelectorAll('script[type="application/ld+json"]')) {
    const text = (s.textContent || "").slice(0, 200000);
    for (const m of text.matchAll(/"(email|telephone|faxNumber)"\s*:\s*"([^"]{3,120})"/g)) {
      if (m[1] === "email") {
        const e = normalizeEmail(m[2]);
        if (e) add("email", e.toLowerCase(), e, "structured data", null);
      } else {
        const p = normalizePhone(m[2]);
        if (p) add("phone", p.key, p.display, "structured data", null);
      }
    }
    for (const m of text.matchAll(/"sameAs"\s*:\s*(\[[^\]]*\]|"[^"]+")/g)) {
      for (const u of m[1].match(/https?:\/\/[^"\s]+/g) || []) {
        const so = socialOf(u);
        if (so) add("social", so.key, so.url, "structured data", null, { network: so.network });
      }
    }
  }

  const out = (map) => Array.from(map.values()).map((r) => ({ ...r, sources: Array.from(r.sources) }));
  const emails = out(found.email).map((r) => ({ ...r, placeholder: PLACEHOLDER.test(r.value), sameSite: r.value.split("@")[1] && location.hostname.endsWith(r.value.split("@")[1].replace(/^www\./, "")) }));
  return {
    email: emails.sort((a, b) => (a.placeholder - b.placeholder) || (b.sameSite - a.sameSite) || a.value.localeCompare(b.value)),
    phone: out(found.phone),
    social: out(found.social).sort((a, b) => a.network.localeCompare(b.network)),
  };
}

const KIND_LABEL = { email: "Emails", phone: "Phones", social: "Social" };

export function setupEmailFinder() {
  let data = scanContacts();
  let tab = "email";
  let query = "";

  const html = `${SEO_CSS}
    <div class="seo-wrap" id="ef-root">
      <div class="seo-stats" id="ef-stats"></div>
      <div class="seo-row">
        <input class="seo-input seo-grow" id="ef-search" type="search" placeholder="Filter results" aria-label="Filter results" autocomplete="off">
        <button class="seo-btn" id="ef-rescan" title="Scan the page again (R)">Rescan</button>
      </div>
      <div class="seo-tabs" role="tablist" aria-label="Result type" id="ef-tabs">
        <button class="seo-tab" role="tab" data-tab="email" aria-selected="true" tabindex="0">Emails</button>
        <button class="seo-tab" role="tab" data-tab="phone" aria-selected="false" tabindex="-1">Phones</button>
        <button class="seo-tab" role="tab" data-tab="social" aria-selected="false" tabindex="-1">Social</button>
      </div>
      <div class="seo-list" id="ef-list" aria-live="polite"></div>
      <div class="seo-row">
        <button class="seo-btn primary" id="ef-copy" title="Copy the listed values, one per line">Copy list</button>
        <button class="seo-btn" id="ef-copy-all" title="Copy emails, phones and profiles">Copy all</button>
        <button class="seo-btn" id="ef-csv" title="Download everything as CSV">Export CSV</button>
      </div>
      <div class="seo-muted">Click a result to find it on the page. Addresses are read locally and never sent anywhere.</div>
    </div>`;

  openDrawer(toolName(TOOL), "Emails, phones and social profiles", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    const visible = () => data[tab].filter((r) => !query || r.value.toLowerCase().includes(query) || (r.network || "").toLowerCase().includes(query));

    const renderStats = () => {
      $("#ef-stats").innerHTML = ["email", "phone", "social"].map((k) =>
        `<button class="seo-stat" data-kind="${k}" aria-pressed="${k === tab}"><b>${data[k].length}</b><span>${KIND_LABEL[k]}</span></button>`).join("");
      $("#ef-stats").querySelectorAll(".seo-stat").forEach((b) => { b.onclick = () => tabs.select(b.dataset.kind); });
    };

    const renderList = () => {
      const rows = visible();
      const list = $("#ef-list");
      if (!data[tab].length) {
        list.innerHTML = `<div class="seo-empty">No ${tab === "email" ? "email addresses" : tab === "phone" ? "phone numbers" : "social profile links"} found on this page.${tab === "email" ? "<br>Checked links, text, obfuscated forms and structured data." : ""}</div>`;
        return;
      }
      if (!rows.length) {
        list.innerHTML = `<div class="seo-empty">Nothing matches “${escapeHTML(query)}”.</div>`;
        return;
      }
      list.innerHTML = rows.map((r, i) => {
        const tags = [];
        if (r.network) tags.push(`<span class="seo-badge seo-info">${escapeHTML(r.network)}</span>`);
        for (const s of r.sources) tags.push(`<span class="seo-badge seo-neutral">${escapeHTML(s)}</span>`);
        if (r.placeholder) tags.push(`<span class="seo-badge seo-warn">placeholder</span>`);
        if (r.sameSite) tags.push(`<span class="seo-badge seo-good">this site</span>`);
        if (r.count > 1) tags.push(`<span class="seo-badge seo-neutral">×${r.count}</span>`);
        return `<div class="seo-item ef-item" ${r.els.length ? 'role="button" tabindex="0"' : ""} data-i="${i}" aria-label="${escapeHTML(r.value)}">
          <div class="seo-row tight" style="justify-content:space-between; flex-wrap:nowrap;">
            <span class="seo-mono seo-break ef-value">${escapeHTML(r.value)}</span>
            <button class="seo-btn ef-copy-one" data-i="${i}" title="Copy" aria-label="Copy ${escapeHTML(r.value)}" style="padding:3px 8px;">Copy</button>
          </div>
          ${r.raw ? `<div class="seo-muted">written as “${escapeHTML(r.raw)}”</div>` : ""}
          <div class="seo-row tight">${tags.join("")}</div>
        </div>`;
      }).join("");
      list.querySelectorAll(".ef-item").forEach((row) => {
        const r = rows[+row.dataset.i];
        let hit = 0;
        if (r.els.length) {
          onActivate(row, (e) => {
            if (e.target.closest(".ef-copy-one")) return;
            const el = r.els[hit++ % r.els.length];
            if (!locateElement(el, "#5eead4", r.value)) showToast("That element is no longer on the page", "error");
          });
        }
      });
      list.querySelectorAll(".ef-copy-one").forEach((b) => {
        b.onclick = (e) => { e.stopPropagation(); copyText(rows[+b.dataset.i].value, showToast, "Copied"); };
      });
    };

    const render = () => { renderStats(); renderList(); };
    const tabs = wireTabs($("#ef-tabs"), (id) => { tab = id; hideHighlight(); render(); });

    $("#ef-search").addEventListener("input", (e) => { query = e.target.value.trim().toLowerCase(); renderList(); });
    $("#ef-search").addEventListener("keydown", (e) => {
      if (e.key === "Escape" && e.target.value) { e.preventDefault(); markKeyHandled(e); e.target.value = ""; query = ""; renderList(); }
    });
    const rescan = () => { data = scanContacts(); render(); showToast(`Found ${data.email.length} emails, ${data.phone.length} phones, ${data.social.length} profiles`); };
    $("#ef-rescan").onclick = rescan;
    $("#ef-copy").onclick = () => {
      const rows = visible();
      if (!rows.length) { showToast("Nothing to copy", "error"); return; }
      copyText(rows.map((r) => r.value).join("\n"), showToast, `Copied ${rows.length} ${KIND_LABEL[tab].toLowerCase()}`);
    };
    $("#ef-copy-all").onclick = () => {
      const parts = [];
      if (data.email.length) parts.push("Emails", ...data.email.map((r) => r.value), "");
      if (data.phone.length) parts.push("Phones", ...data.phone.map((r) => r.value), "");
      if (data.social.length) parts.push("Social", ...data.social.map((r) => `${r.network}: ${r.value}`), "");
      if (!parts.length) { showToast("Nothing to copy", "error"); return; }
      copyText(parts.join("\n").trim(), showToast, "Copied all contacts");
    };
    $("#ef-csv").onclick = () => {
      const rows = [["type", "value", "network", "sources", "occurrences", "page"]];
      for (const k of ["email", "phone", "social"]) for (const r of data[k]) rows.push([k, r.value, r.network || "", r.sources.join("; "), r.count, location.href]);
      if (rows.length === 1) { showToast("Nothing to export", "error"); return; }
      downloadText(`contacts-${hostSlug()}.csv`, toCsv(rows));
      showToast(`Exported ${rows.length - 1} rows as CSV`);
    };
    slot.querySelector("#ef-root").addEventListener("keydown", (e) => {
      if (e.target.matches("input")) return;
      if (e.key === "r" && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); rescan(); }
    });

    // Start on the first kind that has results.
    const first = ["email", "phone", "social"].find((k) => data[k].length) || "email";
    tabs.select(first);
  });

  registerCleanup(() => hideHighlight());
}
