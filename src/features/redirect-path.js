// Redirect Path: the redirect chain behind a URL. Shows how the current page
// was reached (Navigation Timing), and traces this or any other URL hop by hop
// from the service worker, reading each status code and Location header (up to
// 10 hops), including meta refresh, Refresh headers and simple JS redirects.
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { showToast } from "../ui/toast.js";
import { registerCleanup, markKeyHandled } from "../core/tool-manager.js";
import { escapeHTML, copyText } from "../utils.js";
import { sendBg } from "../core/bg.js";
import { SEO_CSS, fmtMs } from "./seo/ui.js";

const TOOL = "redirect-path";
const e = escapeHTML;

const KIND = {
  "301": ["301 Moved Permanently", "seo-info", "Permanent: passes ranking signals, cached by browsers."],
  "302": ["302 Found", "seo-warn", "Temporary: search engines keep the old URL indexed."],
  "303": ["303 See Other", "seo-warn", "Temporary, usually after a form post."],
  "307": ["307 Temporary Redirect", "seo-warn", "Temporary; keeps the request method."],
  "308": ["308 Permanent Redirect", "seo-info", "Permanent; keeps the request method."],
  meta: ["Meta refresh", "seo-warn", "HTML <meta http-equiv=refresh>; slower and weaker than a server redirect."],
  refresh: ["Refresh header", "seo-warn", "Non-standard Refresh header; use a 301 instead."],
  js: ["JavaScript redirect", "seo-warn", "Script sets location; crawlers may not follow it."],
  final: ["", "seo-good", ""],
  error: ["Request failed", "seo-bad", ""],
};

function statusBadge(hop) {
  if (hop.kind === "final") {
    const s = hop.status;
    const cls = s >= 200 && s < 300 ? "seo-good" : s >= 400 ? "seo-bad" : "seo-warn";
    return `<span class="seo-badge ${cls}">${e(String(s))}${hop.statusText ? " " + e(hop.statusText) : ""}</span>`;
  }
  if (hop.kind === "error") return `<span class="seo-badge seo-bad">Error</span>`;
  const k = KIND[hop.kind] || [String(hop.status), "seo-neutral"];
  const label = (hop.kind === "meta" || hop.kind === "refresh" || hop.kind === "js") ? `${hop.status} · ${k[0]}` : k[0];
  return `<span class="seo-badge ${k[1]}">${e(label)}</span>`;
}

function chainWarnings(res) {
  const out = [];
  const hops = res.hops;
  const redirects = hops.filter((h) => h.location);
  if (res.loop) out.push(["bad", "Redirect loop: the chain comes back to a URL it already visited."]);
  if (res.truncated) out.push(["bad", "Stopped after 10 hops; browsers give up on long chains."]);
  const last = hops[hops.length - 1];
  if (last && last.kind === "error") out.push(["bad", `The chain ends in an error: ${last.error}`]);
  else if (last && last.kind === "final" && last.status >= 400) out.push(["bad", `The chain ends in HTTP ${last.status}.`]);
  if (redirects.length >= 2) out.push(["warn", `${redirects.length} redirects: point links straight at the final URL to save ${redirects.length - 1} round trip${redirects.length > 2 ? "s" : ""}.`]);
  for (const h of redirects) {
    try {
      const a = new URL(h.url), b = new URL(h.location);
      if (a.protocol === "https:" && b.protocol === "http:") out.push(["bad", `Downgrade from https to http at ${a.host}.`]);
    } catch (x) {}
  }
  if (redirects.some((h) => ["302", "303", "307"].includes(h.kind))) out.push(["info", "Temporary redirects found; use 301/308 for permanent moves."]);
  if (hops.some((h) => h.notFollowed)) out.push(["info", "A client-side redirect was found but not followed (turn on “Follow meta/JS redirects”)."]);
  if (!redirects.length && last && last.kind === "final" && last.status < 300) out.push(["good", "No redirects: this URL answers directly."]);
  return out;
}

function chainText(res) {
  const lines = res.hops.map((h, i) => {
    const what = h.kind === "final" ? `${h.status}${h.statusText ? " " + h.statusText : ""}` : h.kind === "error" ? `ERROR ${h.error}` : (KIND[h.kind] ? KIND[h.kind][0] : h.status);
    return `${i + 1}. [${what}] ${h.url}${h.location ? `\n   -> ${h.location}` : ""}`;
  });
  if (res.loop) lines.push("(redirect loop)");
  if (res.truncated) lines.push("(stopped after 10 hops)");
  return lines.join("\n");
}

function navigationInfo() {
  const nav = performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
  const metaEl = document.querySelector('meta[http-equiv="refresh" i]');
  return {
    type: nav ? nav.type : "",
    status: nav && nav.responseStatus ? nav.responseStatus : null,
    redirectCount: nav ? nav.redirectCount : 0,
    redirectMs: nav && nav.redirectEnd ? nav.redirectEnd - nav.redirectStart : 0,
    referrer: document.referrer || "",
    metaRefresh: metaEl ? metaEl.getAttribute("content") || "" : "",
  };
}

function variantsOf(href) {
  const out = [];
  let u;
  try { u = new URL(href); } catch (x) { return out; }
  const add = (v, label) => { if (v !== u.href && !out.some((o) => o.url === v)) out.push({ url: v, label }); };
  const flip = new URL(u.href);
  flip.protocol = u.protocol === "https:" ? "http:" : "https:";
  add(flip.href, `${flip.protocol}//`);
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname) && u.hostname.includes(".") && u.hostname !== "localhost") {
    const w = new URL(u.href);
    w.hostname = u.hostname.startsWith("www.") ? u.hostname.slice(4) : `www.${u.hostname}`;
    add(w.href, u.hostname.startsWith("www.") ? "without www" : "with www");
  }
  if (u.pathname !== "/") {
    const s = new URL(u.href);
    s.pathname = u.pathname.endsWith("/") ? u.pathname.replace(/\/+$/, "") : `${u.pathname}/`;
    add(s.href, u.pathname.endsWith("/") ? "no trailing /" : "trailing /");
  }
  return out;
}

export function setupRedirectPath() {
  let alive = true;
  let seq = 0;
  const opts = { followClient: true, cookies: false };
  const history = [];
  let last = null;
  registerCleanup(() => { alive = false; });
  const here = location.href.split("#")[0];
  const nav = navigationInfo();

  const html = `${SEO_CSS}
    <div class="seo-wrap" id="rp-root">
      <div class="seo-card" id="rp-nav">
        <h4>This page load</h4>
        <dl class="seo-kv">
          <dt>Status</dt><dd>${nav.status ? `<span class="seo-badge ${nav.status < 300 ? "seo-good" : nav.status < 400 ? "seo-warn" : "seo-bad"}">${nav.status}</span>` : "<span class='seo-muted'>not reported</span>"}</dd>
          <dt>Redirects</dt><dd id="rp-nav-count">${nav.redirectCount ? `${nav.redirectCount} same-origin redirect${nav.redirectCount > 1 ? "s" : ""} (${fmtMs(nav.redirectMs)})` : "none reported"}</dd>
          <dt>Navigation</dt><dd>${e(nav.type || "unknown")}</dd>
          ${nav.referrer ? `<dt>Referrer</dt><dd class="seo-mono seo-break">${e(nav.referrer)}</dd>` : ""}
          ${nav.metaRefresh ? `<dt>Meta refresh</dt><dd class="seo-mono seo-break">${e(nav.metaRefresh)}</dd>` : ""}
        </dl>
        <div class="seo-muted" style="margin-top:6px;">Browsers only count redirects within the same origin here; trace a URL below for the full chain.</div>
      </div>
      <div class="seo-card">
        <h4>Trace a URL</h4>
        <form id="rp-form" class="seo-row" style="flex-wrap:nowrap;">
          <input class="seo-input seo-grow" id="rp-url" type="url" inputmode="url" aria-label="URL to trace" placeholder="https://example.com/old-page" value="${e(here)}" autocomplete="off" spellcheck="false">
          <button class="seo-btn primary" id="rp-go" type="submit">Trace</button>
        </form>
        <div class="seo-row" style="margin-top:8px;">
          <label class="seo-check"><input type="checkbox" id="rp-client" checked> Follow meta/JS redirects</label>
          <label class="seo-check"><input type="checkbox" id="rp-cookies"> Send my cookies</label>
        </div>
        <div class="seo-row tight" style="margin-top:8px;" id="rp-variants"></div>
      </div>
      <div id="rp-result" aria-live="polite"></div>
      <div class="seo-row">
        <button class="seo-btn" id="rp-copy" disabled>Copy chain</button>
        <button class="seo-btn" id="rp-copy-final" disabled>Copy final URL</button>
      </div>
      <div class="seo-card" id="rp-history-card" hidden>
        <h4>Traced this session</h4>
        <div class="seo-list" id="rp-history"></div>
      </div>
    </div>`;

  openDrawer(toolName(TOOL), "Redirect chain and status codes", html, (slot) => {
    const $ = (s) => slot.querySelector(s);

    const renderVariants = (url) => {
      const v = variantsOf(url);
      $("#rp-variants").innerHTML = v.length ? `<span class="seo-muted">Try:</span>` + v.map((x, i) => `<button type="button" class="seo-chip rp-variant" data-i="${i}" title="Trace ${e(x.url)}">${e(x.label)}</button>`).join("") : "";
      $("#rp-variants").querySelectorAll(".rp-variant").forEach((b) => { b.onclick = () => { $("#rp-url").value = v[+b.dataset.i].url; run(); }; });
    };

    const renderHistory = () => {
      $("#rp-history-card").hidden = history.length < 2;
      $("#rp-history").innerHTML = history.map((h, i) => {
        const end = h.hops[h.hops.length - 1];
        const n = h.hops.filter((x) => x.location).length;
        return `<button type="button" class="seo-item rp-hist" data-i="${i}" style="text-align:left; font-family:inherit; color:inherit; cursor:pointer;">
          <span class="seo-mono seo-break">${e(h.start)}</span>
          <span class="seo-muted">${n} redirect${n === 1 ? "" : "s"} → ${end ? (end.kind === "error" ? "error" : e(String(end.status))) : "?"}</span></button>`;
      }).join("");
      $("#rp-history").querySelectorAll(".rp-hist").forEach((b) => { b.onclick = () => { last = history[+b.dataset.i]; $("#rp-url").value = last.start; renderResult(last); }; });
    };

    const renderResult = (res) => {
      const warnings = chainWarnings(res);
      const hops = res.hops.map((h, i) => {
        const k = KIND[h.kind];
        const server = h.headers && (h.headers["x-redirect-by"] ? `by ${h.headers["x-redirect-by"]}` : h.headers.server ? h.headers.server : "");
        return `<li class="seo-item rp-hop" data-kind="${e(h.kind)}" style="list-style:none;">
          <div class="seo-row tight" style="justify-content:space-between;">
            <span class="seo-row tight"><b aria-hidden="true">${i + 1}</b>${statusBadge(h)}</span>
            <span class="seo-muted">${fmtMs(h.ms)}</span>
          </div>
          <div class="seo-mono seo-break">${e(h.url)}</div>
          ${h.location ? `<div class="seo-mono seo-break" style="color:var(--accent-purple);">→ ${e(h.location)}${h.delay != null ? ` <span class="seo-muted">(after ${e(String(h.delay))} s)</span>` : ""}</div>` : ""}
          ${k && k[2] ? `<div class="seo-muted">${e(k[2])}</div>` : ""}
          ${h.error ? `<div class="seo-muted" style="color:#fda4af;">${e(h.error)}</div>` : ""}
          ${server ? `<div class="seo-muted">${e(server)}</div>` : ""}
          ${h.loop ? `<div><span class="seo-badge seo-bad">loop</span></div>` : ""}
        </li>`;
      }).join("");
      const total = res.hops.reduce((s, h) => s + (h.ms || 0), 0);
      const redirects = res.hops.filter((h) => h.location).length;
      $("#rp-result").innerHTML = `
        <div class="seo-card">
          <h4>Chain <span class="seo-badge ${redirects ? "seo-info" : "seo-good"}" id="rp-count">${redirects} redirect${redirects === 1 ? "" : "s"}</span><span class="seo-muted" style="font-weight:400;">${fmtMs(total)} total</span></h4>
          <ol class="seo-list" style="padding:0; margin:0;" id="rp-hops">${hops}</ol>
          ${warnings.length ? `<div class="seo-list" style="margin-top:8px;">${warnings.map(([lvl, t]) => `<div class="seo-row tight rp-warn" data-level="${lvl}" style="flex-wrap:nowrap; align-items:flex-start;"><span class="seo-badge ${lvl === "bad" ? "seo-bad" : lvl === "warn" ? "seo-warn" : lvl === "good" ? "seo-good" : "seo-info"}" style="min-width:42px; justify-content:center;">${lvl === "bad" ? "Fix" : lvl === "warn" ? "Check" : lvl === "good" ? "OK" : "Tip"}</span><span>${e(t)}</span></div>`).join("")}</div>` : ""}
        </div>`;
      $("#rp-copy").disabled = false;
      $("#rp-copy-final").disabled = !res.hops.length;
    };

    const run = async () => {
      const raw = $("#rp-url").value.trim();
      let url;
      try {
        url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
        if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error();
      } catch (x) {
        $("#rp-result").innerHTML = `<div class="seo-empty">Enter a full http(s) URL, e.g. https://example.com/page</div>`;
        return;
      }
      $("#rp-url").value = url.href;
      renderVariants(url.href);
      const my = ++seq;
      $("#rp-go").disabled = true;
      $("#rp-go").textContent = "Tracing…";
      $("#rp-result").innerHTML = `<div class="seo-empty">Following redirects for ${e(url.href)}…</div>`;
      try {
        const res = await sendBg("seo:traceRedirects", { url: url.href, includeCookies: opts.cookies, followClient: opts.followClient });
        if (!alive || my !== seq) return;
        last = res;
        history.unshift(res);
        if (history.length > 8) history.pop();
        renderResult(res);
        renderHistory();
      } catch (err) {
        if (!alive || my !== seq) return;
        $("#rp-result").innerHTML = `<div class="seo-empty">Could not trace this URL: ${e(err.message)}</div>`;
      } finally {
        if (alive && my === seq) { $("#rp-go").disabled = false; $("#rp-go").textContent = "Trace"; }
      }
    };

    $("#rp-form").addEventListener("submit", (ev) => { ev.preventDefault(); run(); });
    $("#rp-url").addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && ev.target.value) { ev.preventDefault(); markKeyHandled(ev); ev.target.value = ""; }
    });
    $("#rp-client").onchange = (ev) => { opts.followClient = ev.target.checked; };
    $("#rp-cookies").onchange = (ev) => { opts.cookies = ev.target.checked; };
    $("#rp-copy").onclick = () => { if (last) copyText(chainText(last), showToast, "Copied redirect chain"); };
    $("#rp-copy-final").onclick = () => {
      if (!last || !last.hops.length) return;
      const end = last.hops[last.hops.length - 1];
      copyText(end.url, showToast, "Copied final URL");
    };

    renderVariants(here);
    run();
  });
}
