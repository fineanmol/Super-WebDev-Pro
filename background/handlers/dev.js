// Background handlers for the "dev" tool group (API Tester, Cookie Editor,
// Code Injection).
//
// Content scripts call these with sendBg("dev:<actionName>", payload) from
// src/core/bg.js. The router in background.js has already checked that the
// sender is one of our own content scripts in a real tab (sender.tab.id is
// set). Every field of `request` is validated here: it comes from a tab we do
// not control.

import { outsideTrace } from "./seo.js";

// ---------------------------------------------------------------------------
// Shared validation helpers
// ---------------------------------------------------------------------------

const str = (v, max = 2048) => (typeof v === "string" ? v.slice(0, max) : "");
const bool = (v) => v === true;

function httpUrl(value) {
  if (typeof value !== "string" || value.length > 8192) return null;
  let u;
  try { u = new URL(value); } catch (e) { return null; }
  return u.protocol === "http:" || u.protocol === "https:" ? u : null;
}

function tabUrl(sender) {
  const u = httpUrl(sender.tab && sender.tab.url ? sender.tab.url : sender.url);
  if (!u) throw new Error("This page has no cookies Inspectr can manage (only http and https pages do).");
  return u;
}

// ---------------------------------------------------------------------------
// API Tester: fetch from the service worker (host permissions cover http/s,
// so CORS does not apply).
// ---------------------------------------------------------------------------

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const MAX_BODY_OUT = 5 * 1024 * 1024; // response bytes returned to the page
const MAX_BODY_IN = 10 * 1024 * 1024; // request body
const HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,256}$/;

function toBase64(bytes) {
  let s = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}

function isTextual(ct) {
  return !ct || /^text\/|json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|yaml|csv|html|svg/i.test(ct);
}

async function apiRequest(request) {
  const method = str(request.method, 10).toUpperCase();
  if (!METHODS.has(method)) throw new Error(`Unsupported method ${method || "(none)"}`);
  const url = httpUrl(request.url);
  if (!url) throw new Error("Enter a full http:// or https:// URL.");
  const headers = new Headers();
  const skipped = [];
  for (const pair of Array.isArray(request.headers) ? request.headers.slice(0, 100) : []) {
    if (!Array.isArray(pair)) continue;
    const name = str(pair[0], 256).trim();
    const value = str(pair[1], 16384);
    if (!name) continue;
    if (!HEADER_NAME_RE.test(name) || /[\r\n\0]/.test(value)) throw new Error(`Invalid header: ${name.slice(0, 60)}`);
    try { headers.append(name, value); } catch (e) { skipped.push(name); }
  }
  let body;
  const b = request.body && typeof request.body === "object" ? request.body : { type: "none" };
  if (method !== "GET" && method !== "HEAD") {
    if (b.type === "form" || b.type === "multipart") {
      const pairs = (Array.isArray(b.pairs) ? b.pairs : []).slice(0, 500).filter((p) => Array.isArray(p) && str(p[0], 1024));
      if (b.type === "form") {
        body = new URLSearchParams(pairs.map((p) => [str(p[0], 1024), str(p[1], MAX_BODY_IN)]));
      } else {
        body = new FormData();
        for (const p of pairs) body.append(str(p[0], 1024), str(p[1], MAX_BODY_IN));
      }
    } else if (b.type === "json" || b.type === "raw") {
      if (typeof b.text === "string" && b.text.length > MAX_BODY_IN) throw new Error("Request body is larger than 10 MB.");
      body = str(b.text, MAX_BODY_IN);
      if (b.type === "json" && !headers.has("content-type")) headers.set("content-type", "application/json");
    }
  }
  const timeoutMs = Math.min(Math.max(Number(request.timeoutMs) || 30000, 1000), 300000);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = performance.now();
  let res;
  try {
    res = await fetch(url.href, {
      method,
      headers,
      body,
      redirect: request.followRedirects === false ? "manual" : "follow",
      credentials: bool(request.sendCookies) ? "include" : "omit",
      cache: "no-store",
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if (ctrl.signal.aborted) throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)} s`);
    throw new Error(`Network error: ${e.message || e}. The server may be down, the address wrong, or the request blocked.`);
  }
  const tHeaders = performance.now();
  const outHeaders = [];
  res.headers.forEach((v, k) => outHeaders.push([k, v]));
  const ct = res.headers.get("content-type") || "";
  let bytes = new Uint8Array(0);
  let size = 0;
  let truncated = false;
  try {
    if (res.body && method !== "HEAD") {
      const reader = res.body.getReader();
      const chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size <= MAX_BODY_OUT) chunks.push(value);
        else { truncated = true; if (size > 50 * MAX_BODY_OUT) { reader.cancel(); break; } }
      }
      const kept = Math.min(size, MAX_BODY_OUT);
      bytes = new Uint8Array(kept);
      let off = 0;
      for (const c of chunks) { const part = c.subarray(0, kept - off); bytes.set(part, off); off += part.length; if (off >= kept) break; }
    }
  } catch (e) {
    clearTimeout(timer);
    if (ctrl.signal.aborted) throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)} s while reading the response`);
    throw new Error(`Couldn't read the response: ${e.message || e}`);
  }
  clearTimeout(timer);
  const tEnd = performance.now();
  const out = {
    status: res.status,
    statusText: res.statusText,
    ok: res.ok,
    type: res.type,
    url: res.url,
    redirected: res.redirected,
    headers: outHeaders,
    contentType: ct,
    size,
    truncated,
    timeMs: Math.round(tEnd - t0),
    ttfbMs: Math.round(tHeaders - t0),
    skippedHeaders: skipped,
  };
  if (isTextual(ct)) {
    out.text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } else if (/^image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)$/i.test(ct.split(";")[0].trim()) && bytes.length <= 2 * 1024 * 1024) {
    out.imageDataUrl = `data:${ct.split(";")[0].trim()};base64,${toBase64(bytes)}`;
  } else {
    out.binary = true;
    out.preview = Array.from(bytes.subarray(0, 64)).map((x) => x.toString(16).padStart(2, "0")).join(" ");
  }
  return out;
}

// ---------------------------------------------------------------------------
// Cookie Editor (optional "cookies" permission). Every call is scoped to the
// sender tab's own site: cookies sent to its URL plus cookies of its
// subdomains, and edits only to cookies whose domain matches that host.
// ---------------------------------------------------------------------------

function ensureCookiesApi() {
  if (!chrome.cookies) throw new Error("Cookie access isn't allowed yet.");
}

function domainMatches(host, domain) {
  const d = String(domain || "").replace(/^\./, "").toLowerCase();
  const h = host.toLowerCase();
  return !!d && (h === d || h.endsWith(`.${d}`) || d.endsWith(`.${h}`));
}

const cookieKey = (c) => `${c.name}\u0000${c.domain}\u0000${c.path}\u0000${c.storeId}\u0000${c.partitionKey ? JSON.stringify(c.partitionKey) : ""}`;

function plainCookie(c) {
  return {
    name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
    sameSite: c.sameSite, session: c.session, expirationDate: c.expirationDate, hostOnly: c.hostOnly, storeId: c.storeId,
    partitioned: !!c.partitionKey,
  };
}

async function listCookies(request, sender) {
  ensureCookiesApi();
  const u = tabUrl(sender);
  const [forUrl, forHost] = await Promise.all([
    chrome.cookies.getAll({ url: u.href }),
    chrome.cookies.getAll({ domain: u.hostname }),
  ]);
  const seen = new Map();
  for (const c of [...forUrl, ...forHost]) seen.set(cookieKey(c), c);
  const cookies = [...seen.values()].filter((c) => domainMatches(u.hostname, c.domain)).map(plainCookie);
  cookies.sort((a, b) => a.name.localeCompare(b.name) || a.domain.localeCompare(b.domain) || a.path.localeCompare(b.path));
  return { url: u.href, host: u.hostname, protocol: u.protocol, cookies };
}

const SAMESITE = new Set(["no_restriction", "lax", "strict", "unspecified"]);

function cookieUrl(u, domain, path, secure) {
  const host = String(domain || u.hostname).replace(/^\./, "");
  const proto = secure ? "https:" : u.protocol;
  const port = u.port && host === u.hostname ? `:${u.port}` : "";
  return `${proto}//${host}${port}${path && path.startsWith("/") ? path : "/"}`;
}

function validCookieInput(c, u) {
  if (!c || typeof c !== "object") throw new Error("Missing cookie.");
  const name = str(c.name, 4096);
  if (/[;\r\n\0]/.test(name) || /^\s|\s$/.test(name)) throw new Error("Cookie names can't contain ; or line breaks, or start/end with spaces.");
  const value = str(c.value, 8192);
  if (/[;\r\n\0]/.test(value)) throw new Error("Cookie values can't contain ; or line breaks. Encode them first.");
  if (!name && !value) throw new Error("A cookie needs a name or a value.");
  const hostOnly = c.hostOnly !== false;
  const domain = hostOnly ? u.hostname : str(c.domain, 255).trim().toLowerCase();
  if (!domainMatches(u.hostname, domain)) throw new Error(`The domain must be ${u.hostname} or a parent/sub-domain of it.`);
  const path = str(c.path, 1024) || "/";
  if (!path.startsWith("/")) throw new Error("The path must start with /.");
  const sameSite = SAMESITE.has(c.sameSite) ? c.sameSite : "unspecified";
  const secure = bool(c.secure) || sameSite === "no_restriction";
  if (secure && u.protocol !== "https:" && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) {
    // Chrome refuses Secure cookies from insecure origins.
    throw new Error("Secure cookies (and SameSite=None, which requires Secure) can only be set on https pages.");
  }
  const out = { url: cookieUrl(u, domain, path, secure), name, value, path, secure, httpOnly: bool(c.httpOnly), sameSite };
  if (!hostOnly) out.domain = domain.startsWith(".") ? domain : `.${domain}`;
  if (c.expirationDate !== undefined && c.expirationDate !== null && c.session !== true) {
    const exp = Number(c.expirationDate);
    if (!Number.isFinite(exp) || exp <= 0) throw new Error("Invalid expiry date.");
    out.expirationDate = exp;
  }
  if (typeof c.storeId === "string" && c.storeId.length < 64) out.storeId = c.storeId;
  return out;
}

async function removeOne(u, c) {
  if (!c || typeof c !== "object") return false;
  const domain = str(c.domain, 255);
  if (!domainMatches(u.hostname, domain)) throw new Error("That cookie belongs to another site.");
  const details = { url: cookieUrl(u, domain, str(c.path, 1024) || "/", bool(c.secure)), name: str(c.name, 4096) };
  if (typeof c.storeId === "string" && c.storeId.length < 64) details.storeId = c.storeId;
  const r = await chrome.cookies.remove(details);
  return !!r;
}

async function setCookie(request, sender) {
  ensureCookiesApi();
  const u = tabUrl(sender);
  const details = validCookieInput(request.cookie, u);
  // Editing a cookie's identity (name / domain / path) replaces the old one.
  if (request.original && typeof request.original === "object") {
    const o = request.original;
    const same = o.name === details.name && String(o.path) === details.path && String(o.domain).replace(/^\./, "") === String(details.domain || u.hostname).replace(/^\./, "");
    if (!same) await removeOne(u, o);
  }
  const set = await chrome.cookies.set(details);
  if (!set) {
    const err = chrome.runtime.lastError;
    throw new Error(err && err.message ? err.message : "Chrome refused the cookie (check Secure, SameSite and the domain).");
  }
  return plainCookie(set);
}

async function removeCookies(request, sender) {
  ensureCookiesApi();
  const u = tabUrl(sender);
  const list = Array.isArray(request.cookies) ? request.cookies.slice(0, 1000) : [];
  let removed = 0;
  for (const c of list) if (await removeOne(u, c)) removed++;
  return { removed };
}

async function importCookies(request, sender) {
  ensureCookiesApi();
  const u = tabUrl(sender);
  const list = Array.isArray(request.cookies) ? request.cookies.slice(0, 1000) : [];
  let imported = 0;
  const errors = [];
  for (const c of list) {
    try {
      const input = { ...c };
      // Exports from other tools mark host-only cookies with hostOnly; a
      // leading dot means a domain cookie.
      if (input.hostOnly === undefined) input.hostOnly = !String(input.domain || "").startsWith(".") && String(input.domain || u.hostname).replace(/^\./, "") === u.hostname;
      const sameSiteMap = { none: "no_restriction", no_restriction: "no_restriction", lax: "lax", strict: "strict" };
      input.sameSite = sameSiteMap[String(input.sameSite || "").toLowerCase()] || "unspecified";
      const details = validCookieInput(input, u);
      if (await chrome.cookies.set(details)) imported++;
      else errors.push(`${details.name}: refused`);
    } catch (e) {
      errors.push(`${str(c && c.name, 60) || "(unnamed)"}: ${e.message}`);
    }
  }
  return { imported, errors: errors.slice(0, 20) };
}

// ---------------------------------------------------------------------------
// Code Injection: JavaScript snippets run only through chrome.userScripts
// (optional "userScripts" permission plus Chrome's "Allow user scripts"
// switch). CSS and HTML snippets are applied by the content script itself.
// Snippets live in chrome.storage.local "codeInjection".
// ---------------------------------------------------------------------------

const CI_KEY = "codeInjection";
const SCRIPT_PREFIX = "inspectr-ci-";
const DOMAIN_RE = /^(\*|(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*|\[[0-9a-f:]+\])$/i;

async function userScriptsState() {
  const granted = await chrome.permissions.contains({ permissions: ["userScripts"] });
  if (!granted) return { granted: false, available: false };
  try {
    if (!chrome.userScripts) return { granted: true, available: false };
    await chrome.userScripts.getScripts();
    return { granted: true, available: true };
  } catch (e) {
    return { granted: true, available: false, error: e.message };
  }
}

function matchesFor(scope) {
  const s = String(scope || "").toLowerCase();
  if (s === "*") return ["http://*/*", "https://*/*"];
  if (!DOMAIN_RE.test(s)) return null;
  return [`*://${s}/*`];
}

async function syncUserScripts() {
  const st = await userScriptsState();
  if (!st.available) return { ...st, registered: 0 };
  const data = (await chrome.storage.local.get(CI_KEY))[CI_KEY];
  const snippets = data && Array.isArray(data.snippets) ? data.snippets : [];
  const wanted = [];
  for (const s of snippets) {
    if (!s || s.type !== "js" || !s.enabled || typeof s.code !== "string" || !/^[\w-]{1,40}$/.test(String(s.id))) continue;
    const matches = matchesFor(s.scope);
    if (!matches) continue;
    wanted.push({
      id: SCRIPT_PREFIX + s.id,
      matches,
      js: [{ code: s.code.slice(0, 200000) }],
      runAt: ["document_start", "document_end", "document_idle"].includes(s.runAt) ? s.runAt : "document_idle",
      world: s.world === "MAIN" ? "MAIN" : "USER_SCRIPT",
      allFrames: false,
    });
  }
  const existing = (await chrome.userScripts.getScripts()).filter((x) => x.id.startsWith(SCRIPT_PREFIX)).map((x) => x.id);
  if (existing.length) await chrome.userScripts.unregister({ ids: existing });
  if (wanted.length) await chrome.userScripts.register(wanted);
  return { ...st, registered: wanted.length };
}

// Keep registrations in step with saved snippets and the permission.
let syncing = Promise.resolve();
function queueSync() {
  const run = syncing.then(() => syncUserScripts());
  syncing = run.catch(() => {});
  return run;
}
// (Guarded so the module can also be imported outside the extension, e.g. by
// the test harness in Node.)
if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[CI_KEY]) queueSync();
  });
  if (chrome.permissions && chrome.permissions.onAdded) {
    chrome.permissions.onAdded.addListener((p) => { if (p.permissions && p.permissions.includes("userScripts")) queueSync(); });
  }
}

export const handlers = {
  async apiRequest(request) {
    return outsideTrace(() => apiRequest(request));
  },
  async cookiesList(request, sender) {
    return listCookies(request, sender);
  },
  async cookieSet(request, sender) {
    return setCookie(request, sender);
  },
  async cookiesRemove(request, sender) {
    return removeCookies(request, sender);
  },
  async cookiesImport(request, sender) {
    return importCookies(request, sender);
  },
  async userScriptsStatus() {
    return userScriptsState();
  },
  async userScriptsSync() {
    return queueSync();
  },
  // chrome://extensions/?id=<ours>, where the "Allow user scripts" switch is.
  async openExtensionDetails(request, sender) {
    await chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}`, index: sender.tab.index + 1, openerTabId: sender.tab.id, windowId: sender.tab.windowId });
    return { opened: true };
  },
};
