// Broken Link Checker: collects every link on the page, checks each unique
// URL from the service worker (HEAD, then GET when HEAD is refused) with six
// requests in flight and a timeout, and shows live results. Broken links are
// outlined on the page; in-page #anchors are checked against the DOM.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { showToast } from "../ui/toast.js";
import { registerCleanup, trackListener, markKeyHandled } from "../core/tool-manager.js";
import { showOutlines, hideOutlines } from "../ui/multi-outline.js";
import { escapeHTML, copyText } from "../utils.js";
import { sendBg } from "../core/bg.js";
import { SEO_CSS, toCsv, downloadText, hostSlug, locateElement, hideHighlight, onActivate, fmtMs } from "./seo/ui.js";

const TOOL = "broken-links";
const CONCURRENCY = 6;
const MAX_LINKS = 1500;

const CLASS_LABEL = { ok: "2xx", redirect: "3xx", client: "4xx", server: "5xx", error: "Error", anchor: "Anchor", pending: "…" };
const CLASS_BADGE = { ok: "seo-good", redirect: "seo-info", client: "seo-bad", server: "seo-bad", error: "seo-bad", anchor: "seo-warn", pending: "seo-neutral" };
// A missing #anchor is a warning, not a dead link: many sites resolve hashes
// in script (tabs, routers, prefixed heading ids), so it gets its own
// "Anchors" filter and is not counted as broken.
const BROKEN = new Set(["client", "server", "error"]);
const FLAGGED = (cls) => BROKEN.has(cls) || cls === "anchor";

function isOurs(el) {
  return !!(state.hostEl && (el === state.hostEl || state.hostEl.contains(el)));
}

function siteOf(host) {
  // example.co.uk / www.example.com -> last two labels (three for short SLDs).
  const parts = host.toLowerCase().split(".");
  if (parts.length <= 2 || /^\d+$/.test(parts[parts.length - 1])) return host.toLowerCase();
  const sld = parts[parts.length - 2];
  return (sld.length <= 3 && parts.length > 2 ? parts.slice(-3) : parts.slice(-2)).join(".");
}

export function collectLinks() {
  const map = new Map();
  const anchors = [];
  const mySite = siteOf(location.hostname);
  let skipped = 0;
  for (const a of document.querySelectorAll("a[href], area[href]")) {
    if (isOurs(a)) continue;
    const raw = (a.getAttribute("href") || "").trim();
    if (!raw || /^(javascript|mailto|tel|sms|callto|data|blob|about):/i.test(raw)) { skipped++; continue; }
    let u;
    try { u = new URL(raw, document.baseURI); } catch (e) { skipped++; continue; }
    if (u.protocol !== "http:" && u.protocol !== "https:") { skipped++; continue; }
    const text = (a.innerText || a.getAttribute("aria-label") || a.getAttribute("title") || a.querySelector("img[alt]")?.alt || "").replace(/\s+/g, " ").trim().slice(0, 120);
    // In-page anchors: check the target exists instead of fetching.
    const samePage = u.origin === location.origin && u.pathname === location.pathname && u.search === location.search;
    if (samePage && u.hash && u.hash.length > 1) {
      let id = u.hash.slice(1);
      try { id = decodeURIComponent(id); } catch (e) {}
      const key = `#${id}`;
      if (!map.has(key)) {
        // GitHub-style markdown renderers prefix heading ids with "user-content-".
        const exists = id === "top" || !!document.getElementById(id) || !!document.getElementsByName(id).length || !!document.getElementById(`user-content-${id}`);
        const rec = { key, url: u.href, anchor: true, cls: exists ? "ok" : "anchor", status: exists ? "found" : "missing", internal: true, els: [], texts: new Set(), nofollow: false };
        map.set(key, rec);
        anchors.push(rec);
      }
      const rec = map.get(key);
      rec.els.push(a);
      if (text) rec.texts.add(text);
      continue;
    }
    u.hash = "";
    const key = u.href;
    let rec = map.get(key);
    if (!rec) {
      const internal = siteOf(u.hostname) === mySite;
      rec = { key, url: u.href, cls: "pending", internal, els: [], texts: new Set(), nofollow: false };
      map.set(key, rec);
    }
    rec.els.push(a);
    if (text) rec.texts.add(text);
    if (/\bnofollow\b/i.test(a.getAttribute("rel") || "")) rec.nofollow = true;
  }
  const all = Array.from(map.values());
  return { links: all.slice(0, MAX_LINKS), truncated: Math.max(0, all.length - MAX_LINKS), skipped, totalTags: all.reduce((n, r) => n + r.els.length, 0) };
}

function classify(r) {
  if (!r.status) return "error";
  if (r.redirected || (r.status >= 300 && r.status < 400)) return r.status >= 400 ? (r.status >= 500 ? "server" : "client") : "redirect";
  if (r.status >= 200 && r.status < 300) return "ok";
  if (r.status >= 500) return "server";
  if (r.status >= 400) return "client";
  return "error";
}

export function setupBrokenLinks() {
  let scan = collectLinks();
  let running = false;
  let runId = 0;
  const ui = { scope: "all", filter: "all", query: "", highlight: true, timeout: 10, cookies: false };
  let alive = true;
  let raf = 0;

  const html = `${SEO_CSS}
    <div class="seo-wrap" id="bl-root">
      <div class="seo-card">
        <div class="seo-row" style="justify-content:space-between;">
          <span id="bl-summary" class="seo-muted" aria-live="polite"></span>
        </div>
        <div class="seo-row" style="margin-top:8px;">
          <label class="seo-muted">Links
            <select class="seo-select" id="bl-scope" aria-label="Which links to check">
              <option value="all">All</option>
              <option value="internal">Same site</option>
              <option value="external">External</option>
            </select></label>
          <label class="seo-muted">Timeout
            <select class="seo-select" id="bl-timeout" aria-label="Timeout per link">
              <option value="5">5 s</option><option value="10" selected>10 s</option><option value="20">20 s</option>
            </select></label>
        </div>
        <label class="seo-check" style="margin-top:8px;"><input type="checkbox" id="bl-cookies"> Send my cookies (check links that need a login)</label>
        <div class="seo-row" style="margin-top:10px;">
          <button class="seo-btn primary" id="bl-start">Check links</button>
          <button class="seo-btn" id="bl-stop" disabled>Stop</button>
        </div>
        <div class="seo-progress" style="margin-top:10px;" role="progressbar" aria-label="Checked links" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="bl-progress"><div></div></div>
        <div class="seo-muted" id="bl-progress-text" style="margin-top:4px;"></div>
      </div>
      <div class="seo-tabs" id="bl-filters" role="group" aria-label="Filter by result"></div>
      <div class="seo-row">
        <input class="seo-input seo-grow" type="search" id="bl-search" placeholder="Filter by URL or link text" aria-label="Filter by URL or link text" autocomplete="off">
      </div>
      <label class="seo-check"><input type="checkbox" id="bl-hl" checked> Outline broken links on the page</label>
      <div class="seo-list" id="bl-list"></div>
      <div class="seo-row">
        <button class="seo-btn" id="bl-copy" title="Copy broken URLs and missing anchors, one per line">Copy broken</button>
        <button class="seo-btn" id="bl-csv" title="Download all results as CSV">Export CSV</button>
      </div>
      <div class="seo-muted">Links are checked from your browser, one request per unique URL. Click a result to find the link on the page.</div>
    </div>`;

  openDrawer(toolName(TOOL), "Find dead links on this page", html, (slot) => {
    const $ = (s) => slot.querySelector(s);

    const inScope = (r) => ui.scope === "all" || (ui.scope === "internal" ? r.internal : !r.internal);
    const scoped = () => scan.links.filter(inScope);
    const matches = (r) => {
      if (ui.filter === "broken" && !BROKEN.has(r.cls)) return false;
      if (ui.filter !== "all" && ui.filter !== "broken" && r.cls !== ui.filter) return false;
      if (ui.query) {
        const q = ui.query;
        if (!r.url.toLowerCase().includes(q) && ![...r.texts].some((t) => t.toLowerCase().includes(q))) return false;
      }
      return true;
    };

    const drawOutlines = () => {
      raf = 0;
      if (!alive || !ui.highlight) { hideOutlines(); return; }
      const items = [];
      for (const r of scoped()) {
        if (!FLAGGED(r.cls)) continue;
        for (const el of r.els) items.push({ el, color: r.cls === "anchor" ? "#facc15" : "#fb7185", label: r.cls === "anchor" ? "#" : String(r.status || "!") });
      }
      if (items.length) showOutlines(items, { numbered: true });
      else hideOutlines();
    };
    const scheduleOutlines = () => { if (!raf) raf = requestAnimationFrame(drawOutlines); };
    trackListener(window, "scroll", scheduleOutlines, true);
    trackListener(window, "resize", scheduleOutlines);
    registerCleanup(() => { alive = false; runId++; if (raf) cancelAnimationFrame(raf); hideOutlines(); hideHighlight(); });

    const counts = () => {
      const c = { all: 0, broken: 0, ok: 0, redirect: 0, client: 0, server: 0, error: 0, anchor: 0, pending: 0 };
      for (const r of scoped()) { c.all++; c[r.cls]++; if (BROKEN.has(r.cls)) c.broken++; }
      return c;
    };

    const renderFilters = () => {
      const c = counts();
      const chips = [["all", "All"], ["broken", "Broken"], ["ok", "2xx"], ["redirect", "3xx"], ["client", "4xx"], ["server", "5xx"], ["error", "Error"]];
      if (scan.links.some((r) => r.anchor)) chips.push(["anchor", "Anchors"]);
      $("#bl-filters").innerHTML = chips.map(([id, label]) => `<button class="seo-chip" data-f="${id}" aria-pressed="${ui.filter === id}">${label} <b>${c[id]}</b></button>`).join("");
      $("#bl-filters").querySelectorAll(".seo-chip").forEach((b) => { b.onclick = () => { ui.filter = b.dataset.f; renderAll(); }; });
      const done = c.all - c.pending;
      $("#bl-summary").textContent = `${c.all} unique links (${scan.totalTags} on the page)${scan.skipped ? ` · ${scan.skipped} mailto/tel/script links skipped` : ""}${scan.truncated ? ` · first ${MAX_LINKS} only` : ""}`;
      const pct = c.all ? Math.round((done / c.all) * 100) : 0;
      $("#bl-progress").firstElementChild.style.width = `${pct}%`;
      $("#bl-progress").setAttribute("aria-valuenow", String(pct));
      $("#bl-progress-text").textContent = running
        ? `Checking… ${done} of ${c.all}`
        : done && c.pending === 0 ? `Done: ${c.broken} broken, ${c.redirect} redirected, ${c.ok} OK${c.anchor ? ` · ${c.anchor} #anchor${c.anchor === 1 ? "" : "s"} not found (may be handled by script)` : ""}` : c.pending && done ? `Stopped at ${done} of ${c.all}` : "Not checked yet";
    };

    const e = escapeHTML;
    const rowHTML = (r, i) => {
      const status = r.anchor ? (r.cls === "anchor" ? "missing #" : "anchor") : r.cls === "pending" ? "…" : r.status ? String(r.status) : "ERR";
      const extra = [];
      extra.push(`<span class="seo-badge ${r.internal ? "seo-neutral" : "seo-info"}">${r.internal ? "same site" : "external"}</span>`);
      if (r.els.length > 1) extra.push(`<span class="seo-badge seo-neutral">×${r.els.length}</span>`);
      if (r.nofollow) extra.push(`<span class="seo-badge seo-neutral">nofollow</span>`);
      if (r.ms != null) extra.push(`<span class="seo-badge seo-neutral">${fmtMs(r.ms)}</span>`);
      // HEAD was refused or failed, and GET told a different story.
      if (r.method === "GET" && r.headStatus && r.headStatus !== r.status) extra.push(`<span class="seo-badge seo-neutral" title="HEAD answered ${r.headStatus}; checked again with GET">HEAD ${r.headStatus} → GET</span>`);
      const text = [...r.texts][0];
      return `<div class="seo-item bl-item" role="button" tabindex="0" data-i="${i}" data-cls="${r.cls}">
        <div class="seo-row tight" style="flex-wrap:nowrap; align-items:flex-start;">
          <span class="seo-badge ${CLASS_BADGE[r.cls]} bl-status" style="min-width:38px; justify-content:center;">${e(status)}</span>
          <span class="seo-mono seo-break">${e(r.url)}</span>
        </div>
        ${text ? `<div class="seo-muted seo-break">“${e(text)}”</div>` : ""}
        ${r.error ? `<div class="seo-muted" style="color:#fda4af;">${e(r.error)}</div>` : ""}
        ${r.finalUrl && r.finalUrl !== r.url ? `<div class="seo-muted seo-break">→ ${e(r.finalUrl)}</div>` : ""}
        <div class="seo-row tight">${extra.join("")}</div>
      </div>`;
    };

    let shown = [];
    const renderList = () => {
      shown = scoped().filter(matches);
      const list = $("#bl-list");
      if (!scan.links.length) {
        list.innerHTML = `<div class="seo-empty">This page has no http(s) links to check.</div>`;
        return;
      }
      if (!shown.length) {
        list.innerHTML = `<div class="seo-empty">${ui.filter === "broken" && !running && counts().pending === 0 ? "No broken links found." : "No links match this filter."}</div>`;
        return;
      }
      // Broken first, then pending, then the rest.
      const order = { client: 0, server: 0, error: 0, anchor: 1, redirect: 2, pending: 3, ok: 4 };
      shown.sort((a, b) => order[a.cls] - order[b.cls]);
      const LIMIT = 400;
      list.innerHTML = shown.slice(0, LIMIT).map(rowHTML).join("") + (shown.length > LIMIT ? `<div class="seo-empty">${shown.length - LIMIT} more not shown; use the filter or export CSV.</div>` : "");
      list.querySelectorAll(".bl-item").forEach((row) => {
        const r = shown[+row.dataset.i];
        let n = 0;
        onActivate(row, () => {
          const visible = r.els.filter((x) => x.isConnected && x.getClientRects().length);
          const el = visible.length ? visible[n++ % visible.length] : null;
          if (!el || !locateElement(el, BROKEN.has(r.cls) ? "#fb7185" : "#5eead4", r.anchor ? r.key : String(r.status || r.cls))) showToast("That link is hidden or no longer on the page", "error");
        });
      });
    };

    let listTimer = 0;
    const renderAll = () => { renderFilters(); renderList(); scheduleOutlines(); };
    // During a run, repaint at most ~6 times a second.
    const renderSoon = () => {
      if (listTimer) return;
      listTimer = setTimeout(() => { listTimer = 0; if (alive) renderAll(); }, 160);
    };
    registerCleanup(() => clearTimeout(listTimer));

    const setRunning = (on) => {
      running = on;
      $("#bl-start").disabled = on;
      $("#bl-stop").disabled = !on;
      $("#bl-scope").disabled = on;
      $("#bl-start").textContent = on ? "Checking…" : counts().pending < counts().all ? "Check again" : "Check links";
    };

    const start = async () => {
      if (running) return;
      const my = ++runId;
      const queue = scoped().filter((r) => !r.anchor);
      const startedAt = Date.now();
      for (const r of queue) { r.cls = "pending"; delete r.status; delete r.error; delete r.ms; delete r.finalUrl; }
      if (!queue.length) { showToast("No links to check in this scope", "error"); renderAll(); return; }
      setRunning(true);
      renderAll();
      let next = 0;
      const worker = async () => {
        while (alive && my === runId && next < queue.length) {
          const r = queue[next++];
          let res;
          try {
            res = await sendBg("seo:checkUrl", { url: r.url, timeoutMs: ui.timeout * 1000, includeCookies: ui.cookies });
          } catch (err) {
            res = { status: 0, error: err.message };
          }
          if (!alive || my !== runId) return;
          Object.assign(r, { status: res.status, error: res.error || "", ms: res.ms, finalUrl: res.redirected ? res.finalUrl : "", redirected: !!res.redirected, method: res.method, headStatus: res.headStatus });
          r.cls = classify(res);
          renderSoon();
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
      if (!alive || my !== runId) return;
      setRunning(false);
      renderAll();
      const c = counts();
      // A quick run is visible in the panel already; only long runs, which the
      // user may have looked away from, announce themselves.
      if (Date.now() - startedAt < 2500) return;
      showToast(c.broken ? `${c.broken} broken link${c.broken === 1 ? "" : "s"} found` : "No broken links found", c.broken ? "error" : "ok");
    };
    const stop = () => {
      if (!running) return;
      runId++;
      setRunning(false);
      renderAll();
      showToast("Link check stopped", "off");
    };

    $("#bl-start").onclick = start;
    $("#bl-stop").onclick = stop;
    $("#bl-scope").onchange = (ev) => { ui.scope = ev.target.value; renderAll(); };
    $("#bl-timeout").onchange = (ev) => { ui.timeout = +ev.target.value || 10; };
    $("#bl-cookies").onchange = (ev) => { ui.cookies = ev.target.checked; };
    $("#bl-hl").onchange = (ev) => { ui.highlight = ev.target.checked; scheduleOutlines(); };
    $("#bl-search").addEventListener("input", (ev) => { ui.query = ev.target.value.trim().toLowerCase(); renderList(); });
    $("#bl-search").addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && ev.target.value) { ev.preventDefault(); markKeyHandled(ev); ev.target.value = ""; ui.query = ""; renderList(); }
    });
    $("#bl-copy").onclick = () => {
      const broken = scoped().filter((r) => FLAGGED(r.cls));
      if (!broken.length) { showToast("No broken links to copy", "error"); return; }
      const dead = broken.filter((r) => BROKEN.has(r.cls)).length;
      const missing = broken.length - dead;
      const what = [dead ? `${dead} broken link${dead === 1 ? "" : "s"}` : "", missing ? `${missing} missing anchor${missing === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
      copyText(broken.map((r) => `${r.anchor ? "missing anchor" : r.status || "error"}\t${r.url}`).join("\n"), showToast, `Copied ${what}`);
    };
    $("#bl-csv").onclick = () => {
      const rows = [["url", "status", "result", "scope", "final_url", "time_ms", "occurrences", "link_text", "error", "nofollow"]];
      for (const r of scoped()) rows.push([r.url, r.anchor ? r.status : r.status ?? "", CLASS_LABEL[r.cls], r.internal ? "same site" : "external", r.finalUrl || "", r.ms ?? "", r.els.length, [...r.texts].join(" | "), r.error || "", r.nofollow ? "yes" : ""]);
      if (rows.length === 1) { showToast("Nothing to export", "error"); return; }
      downloadText(`links-${hostSlug()}.csv`, toCsv(rows));
      showToast(`Exported ${rows.length - 1} links as CSV`);
    };
    renderAll();
    // Start right away: opening the checker is the request to check.
    if (scoped().some((r) => !r.anchor)) start();
  });
}
