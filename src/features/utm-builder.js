// UTM Builder: build campaign links from the current page (or any URL) with
// source / medium / campaign / term / content and extra parameters, keep
// reusable templates and a history of built links, and read the UTM
// parameters of any link.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { utShell, h, copy, storageGet, storageSet, uid, debounce, segKeys, selectSeg } from "./util/ui.js";

const KEY = "utmBuilder";
const FIELDS = [
  ["source", "utm_source", "Source", "google, newsletter, linkedin", true],
  ["medium", "utm_medium", "Medium", "cpc, email, social", true],
  ["campaign", "utm_campaign", "Campaign", "spring_sale", true],
  ["term", "utm_term", "Term", "running+shoes", false],
  ["content", "utm_content", "Content", "hero_button", false],
  ["id", "utm_id", "Campaign ID", "abc.123", false],
];
const SOURCES = ["google", "bing", "facebook", "instagram", "linkedin", "x", "youtube", "tiktok", "reddit", "newsletter", "partner", "qr"];
const MEDIUMS = ["cpc", "paid_social", "social", "email", "display", "affiliate", "referral", "organic", "banner", "print", "sms", "push"];
const PRESETS = [
  ["Google Ads", { source: "google", medium: "cpc" }], ["Newsletter", { source: "newsletter", medium: "email" }],
  ["LinkedIn post", { source: "linkedin", medium: "social" }], ["Facebook ad", { source: "facebook", medium: "paid_social" }],
  ["QR code / print", { source: "qr", medium: "print" }],
];

// Splits a URL into the base (without utm_*) and its UTM values.
export function parseUtm(raw) {
  const u = new URL(String(raw).trim());
  const utm = {};
  for (const [k, v] of u.searchParams) if (/^utm_/i.test(k)) utm[k.toLowerCase()] = v;
  for (const k of Object.keys(utm)) u.searchParams.delete(k);
  Array.from(u.searchParams.keys()).filter((k) => /^utm_/i.test(k)).forEach((k) => u.searchParams.delete(k));
  return { base: u.href, utm };
}

function normalise(v, { lower, spaces }) {
  let s = v.trim();
  if (lower) s = s.toLowerCase();
  if (spaces === "-") s = s.replace(/\s+/g, "-");
  else if (spaces === "_") s = s.replace(/\s+/g, "_");
  return s;
}

export function buildUtmUrl(base, values, opts) {
  const u = new URL(base);
  for (const [id, param] of FIELDS.map((f) => [f[0], f[1]])) {
    u.searchParams.delete(param);
    const v = normalise(values[id] || "", opts);
    if (v) u.searchParams.set(param, v);
  }
  for (const { k, v } of values.extra || []) {
    const key = k.trim();
    if (key) u.searchParams.set(key, normalise(v || "", opts));
  }
  // Keep the #fragment last, as browsers expect.
  return u.href;
}

const CSS = `
  .utm-result { background: rgba(0,0,0,0.32); border: 1px solid rgba(94,234,212,0.35); border-radius: 8px; padding: 8px 9px; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; word-break: break-all; color: #e6fffa; min-height: 40px; }
  .utm-result .p { color: #7dd3fc; } .utm-result .v { color: #fde68a; }
  .utm-pane { display: flex; flex-direction: column; gap: 12px; }
  .utm-req::after { content: " *"; color: #fbcfe8; }
  .utm-extra { display: grid; grid-template-columns: 1fr 1fr auto; gap: 6px; }
`;

export async function setupUtmBuilder() {
  const saved = (await storageGet(KEY, {})) || {};
  if (state.activeTool !== "utm-builder") return;
  let templates = Array.isArray(saved.templates) ? saved.templates.slice(0, 50) : [];
  let history = Array.isArray(saved.history) ? saved.history.slice(0, 30) : [];
  const opts0 = Object.assign({ lower: true, spaces: "_" }, saved.opts || {});

  let pageParsed = null;
  try { pageParsed = parseUtm(location.href); } catch (e) {}
  const base0 = pageParsed ? pageParsed.base : location.href;
  const pageUtm = pageParsed ? Object.entries(pageParsed.utm) : [];

  const html = utShell(`
    <div class="ut-seg" role="tablist" aria-label="Section" id="utm-tabs">
      <button type="button" role="tab" data-tab="build" id="utm-tab-build" aria-selected="true">Build</button>
      <button type="button" role="tab" data-tab="saved" id="utm-tab-saved" aria-selected="false" tabindex="-1">Templates &amp; history</button>
      <button type="button" role="tab" data-tab="parse" id="utm-tab-parse" aria-selected="false" tabindex="-1">Parse</button>
    </div>

    <section class="utm-pane" data-pane="build">
      ${pageUtm.length ? `<div class="ut-warn" id="utm-page-has">This page already has UTM tags (${pageUtm.map(([k]) => h(k)).join(", ")}). They were taken off the base URL and loaded below.</div>` : ""}
      <div class="ut-card">
        <label class="ut-label">Website URL<input class="ut-input mono" id="utm-base" type="url" spellcheck="false" value="${h(base0)}"></label>
        <div class="ut-row"><button type="button" class="ut-btn small" id="utm-use-page">Use this page</button>
          <select class="ut-select grow" id="utm-preset" aria-label="Quick preset"><option value="">Quick preset…</option>${PRESETS.map(([n], i) => `<option value="${i}">${h(n)}</option>`).join("")}</select>
        </div>
        <div class="ut-grid2">
          ${FIELDS.map(([id, param, label, ph, req]) => `<label class="ut-label"><span class="${req ? "utm-req" : ""}">${label}</span><input class="ut-input" id="utm-${id}" data-field="${id}" placeholder="${h(ph)}" list="${id === "source" ? "utm-sources" : id === "medium" ? "utm-mediums" : ""}" autocomplete="off" spellcheck="false" title="${param}"></label>`).join("")}
        </div>
        <datalist id="utm-sources">${SOURCES.map((s) => `<option value="${s}">`).join("")}</datalist>
        <datalist id="utm-mediums">${MEDIUMS.map((s) => `<option value="${s}">`).join("")}</datalist>
        <details id="utm-extra-box"><summary>Extra parameters</summary>
          <div class="ut-list" id="utm-extra" style="margin-top:6px"></div>
          <button type="button" class="ut-btn small" id="utm-extra-add" style="margin-top:6px">+ Add parameter</button>
        </details>
        <div class="ut-row">
          <label class="ut-label inline"><input type="checkbox" id="utm-lower"${opts0.lower ? " checked" : ""}> Lowercase</label>
          <label class="ut-label inline">Spaces
            <select class="ut-select" id="utm-spaces" style="width:auto"><option value="_"${opts0.spaces === "_" ? " selected" : ""}>to _</option><option value="-"${opts0.spaces === "-" ? " selected" : ""}>to -</option><option value="keep"${opts0.spaces === "keep" ? " selected" : ""}>keep (%20)</option></select>
          </label>
        </div>
      </div>
      <div class="ut-card">
        <div class="ut-card-title">Campaign URL <span class="ut-muted" id="utm-length"></span></div>
        <div class="utm-result" id="utm-result" aria-live="polite"></div>
        <div class="ut-error" id="utm-error" role="alert"></div>
        <div class="ut-row">
          <button type="button" class="ut-btn primary" id="utm-copy" title="Copy (Ctrl+Enter)">Copy URL</button>
          <button type="button" class="ut-btn" id="utm-open">Open</button>
          <button type="button" class="ut-btn" id="utm-reset">Reset</button>
        </div>
        <div class="ut-row"><input class="ut-input grow" id="utm-tpl-name" placeholder="Template name" maxlength="60"><button type="button" class="ut-btn" id="utm-tpl-save">Save template</button></div>
      </div>
    </section>

    <section class="utm-pane" data-pane="saved" hidden>
      <div class="ut-card"><div class="ut-card-title">Templates</div><div class="ut-list" id="utm-templates"></div></div>
      <div class="ut-card"><div class="ut-card-title">Recent links <button type="button" class="ut-btn small" id="utm-history-clear">Clear</button></div><div class="ut-list" id="utm-history"></div></div>
    </section>

    <section class="utm-pane" data-pane="parse" hidden>
      <div class="ut-card">
        <label class="ut-label">Paste a link to read its tags<textarea class="ut-textarea mono" id="utm-parse-input" rows="3" spellcheck="false">${h(location.href)}</textarea></label>
        <div id="utm-parse-out"></div>
        <button type="button" class="ut-btn" id="utm-parse-edit">Edit in builder</button>
      </div>
    </section>
  `, CSS);

  openDrawer(toolName("utm-builder"), "Campaign links with UTM tags", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    let extra = [];
    let lastUrl = "";

    const persist = () => storageSet(KEY, { templates, history, opts: { lower: $("#utm-lower").checked, spaces: $("#utm-spaces").value } });
    const values = () => Object.assign(Object.fromEntries(FIELDS.map(([id]) => [id, $(`#utm-${id}`).value])), { extra });
    const setValues = (v) => {
      FIELDS.forEach(([id]) => { $(`#utm-${id}`).value = (v && typeof v[id] === "string") ? v[id] : ""; });
      extra = v && Array.isArray(v.extra) ? v.extra.map((e) => ({ k: String(e.k || ""), v: String(e.v || "") })) : [];
      renderExtra();
      build();
    };

    // Tabs
    const tabs = $("#utm-tabs");
    const showTab = (b) => {
      selectSeg(tabs, b);
      slot.querySelectorAll(".utm-pane").forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
      if (b.dataset.tab === "saved") renderSaved();
      if (b.dataset.tab === "parse") runParse();
    };
    tabs.addEventListener("click", (e) => { const b = e.target.closest("button[data-tab]"); if (b) showTab(b); });
    segKeys(tabs, showTab);

    function renderExtra() {
      $("#utm-extra").innerHTML = extra.map((e, i) => `<div class="utm-extra"><input class="ut-input" data-ek="${i}" value="${h(e.k)}" placeholder="name" aria-label="Parameter name"><input class="ut-input" data-ev="${i}" value="${h(e.v)}" placeholder="value" aria-label="Parameter value"><button type="button" class="ut-btn small icon" data-edel="${i}" aria-label="Remove parameter">×</button></div>`).join("");
    }
    $("#utm-extra").addEventListener("input", (e) => {
      const k = e.target.dataset.ek, v = e.target.dataset.ev;
      if (k !== undefined) extra[+k].k = e.target.value;
      if (v !== undefined) extra[+v].v = e.target.value;
      build();
    });
    $("#utm-extra").addEventListener("click", (e) => {
      const d = e.target.closest("[data-edel]");
      if (d) { extra.splice(+d.dataset.edel, 1); renderExtra(); build(); }
    });
    $("#utm-extra-add").addEventListener("click", () => { extra.push({ k: "", v: "" }); renderExtra(); const ins = slot.querySelectorAll("[data-ek]"); ins[ins.length - 1].focus(); });

    function build() {
      const err = $("#utm-error"), out = $("#utm-result");
      err.textContent = "";
      lastUrl = "";
      const base = $("#utm-base").value.trim();
      $("#utm-base").removeAttribute("aria-invalid");
      let ok = true;
      try {
        const u = new URL(base);
        if (!/^https?:$/.test(u.protocol)) throw new Error();
      } catch (e) {
        ok = false;
        $("#utm-base").setAttribute("aria-invalid", "true");
        err.textContent = base ? "Enter a full web address starting with https://" : "Enter the page the link should open.";
      }
      const v = values();
      const missing = FIELDS.filter((f) => f[4] && !v[f[0]].trim()).map((f) => f[2].toLowerCase());
      FIELDS.forEach(([id, , , , req]) => $(`#utm-${id}`).setAttribute("aria-invalid", String(req && ok && !v[id].trim() && missing.length < 3)));
      if (ok && missing.length && missing.length < 3) err.textContent =`Add the campaign ${missing.join(", ")} (required by most analytics tools).`;
      if (ok) {
        lastUrl = buildUtmUrl(base, v, { lower: $("#utm-lower").checked, spaces: $("#utm-spaces").value });
        // Show exactly the string that gets copied, with the query highlighted.
        const hashAt = lastUrl.indexOf("#");
        const noHash = hashAt >= 0 ? lastUrl.slice(0, hashAt) : lastUrl;
        const qAt = noHash.indexOf("?");
        const q = qAt >= 0 ? noHash.slice(qAt + 1).split("&").map((pair) => {
          const eq = pair.indexOf("=");
          return eq < 0 ? `<span class="p">${h(pair)}</span>` : `<span class="p">${h(pair.slice(0, eq))}</span>=<span class="v">${h(pair.slice(eq + 1))}</span>`;
        }).join("&amp;") : "";
        out.innerHTML = `${h(qAt >= 0 ? noHash.slice(0, qAt) : noHash)}${q ? "?" + q : ""}${hashAt >= 0 ? h(lastUrl.slice(hashAt)) : ""}`;
        $("#utm-length").textContent = `${lastUrl.length} chars`;
      } else {
        out.textContent = "";
        $("#utm-length").textContent = "";
      }
      const ready = ok && !missing.length;
      $("#utm-copy").disabled = !ready;
      $("#utm-open").disabled = !ready;
      $("#utm-tpl-save").disabled = !v.source && !v.medium && !v.campaign;
    }
    const buildSoon = debounce(build, 60);

    function remember(url) {
      history = [{ url, at: Date.now() }, ...history.filter((x) => x.url !== url)].slice(0, 30);
      persist();
    }

    function renderSaved() {
      $("#utm-templates").innerHTML = templates.length
        ? templates.map((t) => `<div class="ut-item"><div class="main"><span class="ut-ellipsis">${h(t.name)}</span><span class="ut-muted ut-ellipsis">${h([t.values.source, t.values.medium, t.values.campaign].filter(Boolean).join(" / "))}</span></div><button type="button" class="ut-btn small" data-tpl-use="${h(t.id)}">Apply</button><button type="button" class="ut-btn small danger" data-tpl-del="${h(t.id)}" aria-label="Delete template ${h(t.name)}">Delete</button></div>`).join("")
        : `<div class="ut-empty">No templates yet. Fill the fields in Build and press Save template.</div>`;
      $("#utm-history").innerHTML = history.length
        ? history.map((x, i) => `<div class="ut-item"><div class="main"><span class="ut-mono ut-break" style="font-size:12px">${h(x.url)}</span><span class="ut-muted">${h(new Date(x.at).toLocaleString())}</span></div><button type="button" class="ut-btn small" data-hist-copy="${i}">Copy</button><button type="button" class="ut-btn small" data-hist-edit="${i}">Edit</button></div>`).join("")
        : `<div class="ut-empty">Links you copy or open appear here.</div>`;
      $("#utm-history-clear").disabled = !history.length;
    }

    function loadUrl(raw) {
      const p = parseUtm(raw);
      $("#utm-base").value = p.base;
      const v = {};
      FIELDS.forEach(([id, param]) => { v[id] = p.utm[param] || ""; });
      v.extra = Object.entries(p.utm).filter(([k]) => !FIELDS.some((f) => f[1] === k)).map(([k, val]) => ({ k, v: val }));
      setValues(v);
      if (v.extra.length) $("#utm-extra-box").open = true;
    }

    function runParse() {
      const out = $("#utm-parse-out");
      const raw = $("#utm-parse-input").value.trim();
      $("#utm-parse-edit").disabled = true;
      if (!raw) { out.innerHTML = `<div class="ut-empty">Paste a link above.</div>`; return; }
      let p;
      try { p = parseUtm(raw); } catch (e) { out.innerHTML = `<div class="ut-error">That is not a valid URL.</div>`; return; }
      const rows = Object.entries(p.utm);
      $("#utm-parse-edit").disabled = false;
      out.innerHTML = rows.length
        ? `<table class="ut-table" id="utm-parse-table"><thead><tr><th>Parameter</th><th>Value</th></tr></thead><tbody>${rows.map(([k, v]) => `<tr><td class="ut-mono">${h(k)}</td><td>${h(v) || '<span class="ut-muted">(empty)</span>'}</td></tr>`).join("")}</tbody></table><div class="ut-muted ut-break" style="margin-top:6px">Base: ${h(p.base)}</div>`
        : `<div class="ut-empty">No UTM parameters in this link.</div>`;
    }

    // Events
    slot.querySelectorAll("[data-field], #utm-base").forEach((el) => el.addEventListener("input", buildSoon));
    $("#utm-lower").addEventListener("change", () => { build(); persist(); });
    $("#utm-spaces").addEventListener("change", () => { build(); persist(); });
    $("#utm-use-page").addEventListener("click", () => { $("#utm-base").value = pageParsed ? pageParsed.base : location.href; build(); });
    $("#utm-preset").addEventListener("change", (e) => {
      const p = PRESETS[+e.target.value];
      if (p) { Object.entries(p[1]).forEach(([k, v]) => { $(`#utm-${k}`).value = v; }); build(); $("#utm-campaign").focus(); }
      e.target.value = "";
    });
    const doCopy = () => { if (lastUrl && !$("#utm-copy").disabled) { copy(lastUrl, "Campaign URL copied"); remember(lastUrl); } };
    $("#utm-copy").addEventListener("click", doCopy);
    slot.querySelector('[data-pane="build"]').addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doCopy(); } });
    $("#utm-open").addEventListener("click", () => { if (lastUrl) { window.open(lastUrl, "_blank", "noopener"); remember(lastUrl); } });
    $("#utm-reset").addEventListener("click", () => { setValues({}); $("#utm-base").value = pageParsed ? pageParsed.base : location.href; build(); });
    $("#utm-tpl-save").addEventListener("click", () => {
      const v = values();
      const name = $("#utm-tpl-name").value.trim() || [v.source, v.medium, v.campaign].filter(Boolean).join(" / ") || "Template";
      const vals = Object.fromEntries(FIELDS.map(([id]) => [id, v[id]]));
      vals.extra = extra.filter((e) => e.k.trim());
      templates = [{ id: uid(), name: name.slice(0, 60), values: vals }, ...templates.filter((t) => t.name !== name)].slice(0, 50);
      persist();
      $("#utm-tpl-name").value = "";
      showToast(`Template "${name}" saved`);
    });
    $("#utm-templates").addEventListener("click", (e) => {
      const use = e.target.closest("[data-tpl-use]"), del = e.target.closest("[data-tpl-del]");
      if (use) { const t = templates.find((x) => x.id === use.dataset.tplUse); if (t) { setValues(t.values); showTab($("#utm-tab-build")); showToast(`Applied "${t.name}"`); } }
      if (del) { templates = templates.filter((x) => x.id !== del.dataset.tplDel); persist(); renderSaved(); }
    });
    $("#utm-history").addEventListener("click", (e) => {
      const c = e.target.closest("[data-hist-copy]"), ed = e.target.closest("[data-hist-edit]");
      if (c) copy(history[+c.dataset.histCopy].url, "Link copied");
      if (ed) { loadUrl(history[+ed.dataset.histEdit].url); showTab($("#utm-tab-build")); }
    });
    $("#utm-history-clear").addEventListener("click", () => { history = []; persist(); renderSaved(); });
    $("#utm-parse-input").addEventListener("input", runParse);
    $("#utm-parse-edit").addEventListener("click", () => { try { loadUrl($("#utm-parse-input").value); showTab($("#utm-tab-build")); } catch (e) {} });

    registerCleanup(() => buildSoon.cancel());
    if (pageParsed && pageUtm.length) loadUrl(location.href);
    else build();
  });
}
