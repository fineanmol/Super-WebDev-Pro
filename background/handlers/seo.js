// Background handlers for the "seo" tool group (Broken Link Checker, Redirect
// Path, Social Preview).
//
// Content scripts call these with sendBg("seo:<actionName>", payload). The
// router has already checked that the sender is our own content script in a
// real tab. Every field of the payload is validated here: it is driven by a
// page we do not control.
//
// Redirect tracing without extra permissions
// ------------------------------------------
// fetch(url, { redirect: "manual" }) only returns an opaque response, with no
// status code and no Location header. To read each hop we use two short-lived
// declarativeNetRequest session rules, scoped to requests that do not come
// from a tab (tabIds: [-1], i.e. this service worker):
//   1. "status" rule: remove the Location header from the response of exactly
//      this URL, so fetch() hands back the real 3xx status and headers.
//   2. "target" rule: allow exactly this URL, and redirect any *other* request
//      to data:text/plain,<that url>; the redirect the server asks for lands on
//      that data: URL and response.url tells us where it pointed.
// Traces run one at a time and wait for in-flight link checks, so the rules
// never touch another of our own requests.

const MAX_URL = 2048;
const RULE_STATUS = 2100000001; // far above any tab id (the responsive viewer
const RULE_ALLOW = 2100000002;  // uses tab ids as its rule ids)
const RULE_TARGET = 2100000003;
const OUR_RULES = [RULE_STATUS, RULE_ALLOW, RULE_TARGET];

function httpUrl(value) {
  if (typeof value !== "string" || !value || value.length > MAX_URL) throw new Error("A valid http(s) URL is required.");
  let u;
  try { u = new URL(value); } catch (e) { throw new Error("A valid http(s) URL is required."); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http and https URLs can be checked.");
  if (u.username || u.password) throw new Error("URLs with credentials are not checked.");
  u.hash = "";
  return u.href;
}

function clampInt(v, lo, hi, dflt) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function withTimeout(ms) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error("timeout")), ms);
  return { signal: ac.signal, done: () => clearTimeout(timer) };
}

function errorText(e, timedOut) {
  if (timedOut) return "Timed out";
  const m = (e && e.message) || String(e);
  if (/Failed to fetch|NetworkError|network/i.test(m)) return "Network error (DNS, TLS, refused or blocked)";
  return m.slice(0, 160);
}

// --- tiny lock: traces are exclusive, link checks are shared ---------------
let inflightChecks = 0;
let traceChain = Promise.resolve();
let traceActive = null; // promise while a trace holds the DNR rules

async function waitForTrace() {
  while (traceActive) await traceActive.catch(() => {});
}

// Other service-worker fetches (the API Tester's) run through this so a
// trace's catch-all redirect rule never rewrites them.
export async function outsideTrace(fn) {
  await waitForTrace();
  inflightChecks++;
  try {
    return await fn();
  } finally {
    inflightChecks--;
  }
}

function exclusiveTrace(fn) {
  const run = traceChain.then(async () => {
    let release;
    traceActive = new Promise((r) => { release = r; });
    try {
      const start = Date.now();
      while (inflightChecks > 0 && Date.now() - start < 20000) await new Promise((r) => setTimeout(r, 25));
      return await fn();
    } finally {
      traceActive = null;
      release();
    }
  });
  traceChain = run.catch(() => {});
  return run;
}

async function clearRules() {
  if (typeof chrome === "undefined" || !chrome.declarativeNetRequest) return;
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: OUR_RULES }).catch(() => {});
}

// Leftovers from a worker that stopped mid-trace. (The module is also
// imported outside the extension by tests, where chrome is undefined.)
clearRules();

// --- link checks ------------------------------------------------------------
async function probe(url, method, timeoutMs, credentials) {
  const t = withTimeout(timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(url, { method, redirect: "follow", cache: "no-store", credentials, signal: t.signal });
    // We only need the status: drop the body without reading it.
    try { if (res.body) res.body.cancel(); } catch (e) {}
    return {
      status: res.status,
      statusText: res.statusText || "",
      finalUrl: res.url || url,
      redirected: !!res.redirected,
      contentType: (res.headers.get("content-type") || "").split(";")[0].trim().slice(0, 80),
      ms: Date.now() - started,
      method,
    };
  } catch (e) {
    return { status: 0, error: errorText(e, t.signal.aborted), ms: Date.now() - started, method };
  } finally {
    t.done();
  }
}

// --- image info for Social Preview ------------------------------------------
async function imageInfo(url, timeoutMs) {
  const t = withTimeout(timeoutMs);
  try {
    const res = await fetch(url, { redirect: "follow", cache: "no-store", credentials: "omit", signal: t.signal });
    const type = (res.headers.get("content-type") || "").split(";")[0].trim().slice(0, 80);
    if (!res.ok) {
      try { if (res.body) res.body.cancel(); } catch (e) {}
      return { ok: false, status: res.status, type, error: `HTTP ${res.status}` };
    }
    const blob = await res.blob();
    const out = { ok: true, status: res.status, type: type || blob.type, bytes: blob.size, finalUrl: res.url };
    if (blob.size > 25 * 1024 * 1024) return out; // too big to decode, size is enough
    try {
      const bmp = await createImageBitmap(blob);
      out.width = bmp.width;
      out.height = bmp.height;
      bmp.close();
    } catch (e) {
      // SVG and some formats cannot be decoded in a worker.
      out.decodeError = /svg/i.test(out.type) ? "SVG is not supported by most social networks" : "Could not decode the image";
    }
    return out;
  } catch (e) {
    return { ok: false, status: 0, error: errorText(e, t.signal.aborted) };
  } finally {
    t.done();
  }
}

// --- redirect tracing -------------------------------------------------------
function exactCondition(url) {
  return { regexFilter: `^${escapeRegex(url)}$`, isUrlFilterCaseSensitive: true, tabIds: [-1] };
}

async function statusOf(url, timeoutMs, credentials) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: OUR_RULES,
    addRules: [{
      id: RULE_STATUS,
      priority: 1,
      action: { type: "modifyHeaders", responseHeaders: [{ header: "location", operation: "remove" }] },
      condition: exactCondition(url),
    }],
  });
  const t = withTimeout(timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(url, { redirect: "follow", cache: "no-store", credentials, signal: t.signal });
    const headers = {};
    for (const k of ["content-type", "server", "cache-control", "refresh", "x-redirect-by", "strict-transport-security"]) {
      const v = res.headers.get(k);
      if (v) headers[k] = v.slice(0, 200);
    }
    let body = "";
    const isHtml = /html/i.test(headers["content-type"] || "");
    if (res.status >= 200 && res.status < 300 && isHtml) {
      // Enough of the document to find a meta refresh or an early JS redirect.
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      while (body.length < 200000) {
        const { done, value } = await reader.read();
        if (done) break;
        body += dec.decode(value, { stream: true });
      }
      try { reader.cancel(); } catch (e) {}
    } else {
      try { if (res.body) res.body.cancel(); } catch (e) {}
    }
    return { status: res.status, statusText: res.statusText || "", headers, body, ms: Date.now() - started };
  } catch (e) {
    return { status: 0, error: errorText(e, t.signal.aborted), ms: Date.now() - started };
  } finally {
    t.done();
    await clearRules();
  }
}

async function targetOf(url, timeoutMs, credentials) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: OUR_RULES,
    addRules: [
      { id: RULE_ALLOW, priority: 2, action: { type: "allow" }, condition: exactCondition(url) },
      {
        id: RULE_TARGET,
        priority: 1,
        action: { type: "redirect", redirect: { regexSubstitution: "data:text/plain,\\0" } },
        condition: { regexFilter: "^https?://.*$", tabIds: [-1] },
      },
    ],
  });
  const t = withTimeout(timeoutMs);
  try {
    const res = await fetch(url, { redirect: "follow", cache: "no-store", credentials, signal: t.signal });
    try { if (res.body) res.body.cancel(); } catch (e) {}
    const final = res.url || "";
    if (final.startsWith("data:text/plain,")) return final.slice("data:text/plain,".length);
    return null;
  } catch (e) {
    return null;
  } finally {
    t.done();
    await clearRules();
  }
}

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

function metaRefreshTarget(html, base) {
  const re = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const c = /content\s*=\s*(["'])(.*?)\1/i.exec(m[0]) || /content\s*=\s*([^\s>]+)/i.exec(m[0]);
    const content = c ? (c[2] !== undefined ? c[2] : c[1]) : "";
    const u = /^\s*(\d+(?:\.\d+)?)\s*[;,]\s*(?:url\s*=\s*)?['"]?([^'"]+)['"]?\s*$/i.exec(content);
    if (u) {
      try { return { url: new URL(u[2].trim(), base).href, delay: parseFloat(u[1]) }; } catch (e) {}
    }
  }
  return null;
}

function refreshHeaderTarget(value, base) {
  const u = /^\s*(\d+(?:\.\d+)?)\s*[;,]\s*(?:url\s*=\s*)?['"]?([^'"]+)['"]?\s*$/i.exec(value || "");
  if (!u) return null;
  try { return { url: new URL(u[2].trim(), base).href, delay: parseFloat(u[1]) }; } catch (e) { return null; }
}

// Literal URLs assigned to location in inline scripts. A heuristic: we never
// run the page's code, so only straightforward redirects are recognised.
function jsRedirectTarget(html, base) {
  const scripts = html.match(/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi) || [];
  const re = /(?:window\.|document\.|self\.|top\.)?location(?:\.href)?\s*=\s*(["'`])([^"'`\s]{1,500})\1|location\.(?:replace|assign)\(\s*(["'`])([^"'`\s]{1,500})\3\s*\)/;
  for (const s of scripts) {
    const m = re.exec(s);
    if (m) {
      const raw = m[2] || m[4];
      try {
        const u = new URL(raw, base);
        if (u.protocol === "http:" || u.protocol === "https:") return { url: u.href };
      } catch (e) {}
    }
  }
  return null;
}

async function trace(startUrl, { maxHops, timeoutMs, credentials, followClient }) {
  if (!chrome.declarativeNetRequest) throw new Error("Redirect tracing is not available in this browser.");
  const hops = [];
  const seen = new Set();
  let url = startUrl;
  let loop = false;
  let truncated = false;
  for (let i = 0; i <= maxHops; i++) {
    if (seen.has(url)) { loop = true; hops[hops.length - 1].loop = true; break; }
    seen.add(url);
    if (i === maxHops) { truncated = true; break; }
    const s = await statusOf(url, timeoutMs, credentials);
    const hop = { url, status: s.status, statusText: s.statusText || "", ms: s.ms, headers: s.headers || {} };
    hops.push(hop);
    if (s.error) { hop.kind = "error"; hop.error = s.error; break; }
    if (REDIRECT_CODES.has(s.status)) {
      hop.kind = String(s.status);
      const next = await targetOf(url, timeoutMs, credentials);
      if (!next) { hop.error = "The redirect target could not be read"; break; }
      hop.location = next;
      url = next;
      continue;
    }
    if (s.status >= 200 && s.status < 300) {
      const refresh = refreshHeaderTarget(hop.headers.refresh, url);
      const meta = !refresh && s.body ? metaRefreshTarget(s.body, url) : null;
      const js = !refresh && !meta && s.body ? jsRedirectTarget(s.body, url) : null;
      const client = refresh || meta || js;
      if (client) {
        hop.kind = refresh ? "refresh" : meta ? "meta" : "js";
        hop.location = client.url;
        if (client.delay !== undefined) hop.delay = client.delay;
        if (followClient && client.url !== url) { url = client.url; continue; }
        hop.notFollowed = !followClient;
        break;
      }
    }
    hop.kind = "final";
    break;
  }
  return { start: startUrl, hops, loop, truncated };
}

export const handlers = {
  // { url, timeoutMs?, credentials? } -> status of one link (HEAD, then GET
  // when HEAD is refused or fails).
  async checkUrl(request) {
    const url = httpUrl(request.url);
    const timeoutMs = clampInt(request.timeoutMs, 1000, 30000, 10000);
    const credentials = request.includeCookies === true ? "include" : "omit";
    await waitForTrace();
    inflightChecks++;
    try {
      let r = await probe(url, "HEAD", timeoutMs, credentials);
      // Many servers refuse or mishandle HEAD: confirm anything that is not a
      // clean success with a GET.
      if (r.status === 0 || r.status >= 400) {
        const g = await probe(url, "GET", timeoutMs, credentials);
        if (g.status !== 0 || r.status === 0) r = { ...g, headStatus: r.status || null };
      }
      return { url, ...r };
    } finally {
      inflightChecks--;
    }
  },

  // { url, maxHops?, includeCookies?, followClient? } -> redirect chain.
  async traceRedirects(request) {
    const url = httpUrl(request.url);
    const maxHops = clampInt(request.maxHops, 1, 10, 10);
    const timeoutMs = clampInt(request.timeoutMs, 1000, 30000, 12000);
    const credentials = request.includeCookies === true ? "include" : "omit";
    const followClient = request.followClient !== false;
    return exclusiveTrace(() => trace(url, { maxHops, timeoutMs, credentials, followClient }));
  },

  // { url } -> { ok, status, type, bytes, width, height }
  async imageInfo(request) {
    const url = httpUrl(request.url);
    await waitForTrace();
    inflightChecks++;
    try {
      return await imageInfo(url, clampInt(request.timeoutMs, 1000, 30000, 12000));
    } finally {
      inflightChecks--;
    }
  },
};
