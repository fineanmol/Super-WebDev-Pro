// API Tester: a REST client in the drawer. Method, URL, query params (kept
// in step with the URL), headers, auth helpers, JSON / form / multipart / raw
// bodies. Requests go out from Inspectr's service worker (no CORS limits),
// and the response shows status, timing, size, headers and a pretty JSON
// tree. Copy any request as cURL or fetch(); the last 20 requests are kept in
// chrome.storage.local on this device only.
//
// A request is only ever sent from a real user action (isTrusted click or
// keypress), so scripts on the page cannot drive the extension into making
// cross-origin requests for them.
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { sendBg } from "../core/bg.js";
import {
  DEV_CSS, el, copy, downloadText, fmtBytes, widenDrawer, isolateKeys, codeTextarea, tabStrip,
  parseJSON, renderJsonTree, runGuard, toast,
} from "./dev/ui.js";

const ID = "api-tester";
const HISTORY_KEY = "apiTesterHistory";
const DRAFT_KEY = "apiTesterDraft";
const HISTORY_MAX = 20;
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const METHOD_COLORS = { GET: "#6ee7a8", POST: "#fde68a", PUT: "#93c5fd", PATCH: "#c4b5fd", DELETE: "#f9a8d4", HEAD: "#b9b9c4", OPTIONS: "#b9b9c4" };
const RAW_TYPES = ["text/plain", "application/xml", "text/html", "application/javascript", "application/x-www-form-urlencoded", "application/graphql"];

const blankRow = () => ({ on: true, k: "", v: "" });

function defaultRequest() {
  return {
    method: "GET",
    url: "",
    params: [blankRow()],
    headers: [blankRow()],
    auth: { type: "none", token: "", user: "", pass: "" },
    bodyType: "none",
    bodyText: "",
    rawType: "text/plain",
    form: [blankRow()],
    timeoutMs: 30000,
    followRedirects: true,
    sendCookies: false,
  };
}

function normalise(r) {
  const d = defaultRequest();
  if (!r || typeof r !== "object") return d;
  const rows = (x) => (Array.isArray(x) ? x.filter((p) => p && typeof p === "object").map((p) => ({ on: p.on !== false, k: String(p.k ?? ""), v: String(p.v ?? "") })) : []);
  const withBlank = (x) => { const a = rows(x); if (!a.length || a[a.length - 1].k || a[a.length - 1].v) a.push(blankRow()); return a; };
  return {
    method: METHODS.includes(r.method) ? r.method : d.method,
    url: typeof r.url === "string" ? r.url : "",
    params: withBlank(r.params),
    headers: withBlank(r.headers),
    auth: { ...d.auth, ...(r.auth && typeof r.auth === "object" ? r.auth : {}) },
    bodyType: ["none", "json", "form", "multipart", "raw"].includes(r.bodyType) ? r.bodyType : "none",
    bodyText: typeof r.bodyText === "string" ? r.bodyText : "",
    rawType: typeof r.rawType === "string" ? r.rawType : d.rawType,
    form: withBlank(r.form),
    timeoutMs: Number(r.timeoutMs) || d.timeoutMs,
    followRedirects: r.followRedirects !== false,
    sendCookies: r.sendCookies === true,
  };
}

const enabled = (rows) => rows.filter((r) => r.on && r.k.trim());

function b64(s) {
  try { return btoa(unescape(encodeURIComponent(s))); } catch (e) { return btoa(s); }
}

// Final headers (rows + auth + implied content type).
function effectiveHeaders(req) {
  const hs = enabled(req.headers).map((r) => [r.k.trim(), r.v]);
  const has = (name) => hs.some(([k]) => k.toLowerCase() === name);
  if (req.auth.type === "bearer" && req.auth.token && !has("authorization")) hs.push(["Authorization", `Bearer ${req.auth.token}`]);
  if (req.auth.type === "basic" && (req.auth.user || req.auth.pass) && !has("authorization")) hs.push(["Authorization", `Basic ${b64(`${req.auth.user}:${req.auth.pass}`)}`]);
  if (req.method !== "GET" && req.method !== "HEAD") {
    if (req.bodyType === "json" && !has("content-type")) hs.push(["Content-Type", "application/json"]);
    if (req.bodyType === "form" && !has("content-type")) hs.push(["Content-Type", "application/x-www-form-urlencoded"]);
    if (req.bodyType === "raw" && !has("content-type")) hs.push(["Content-Type", req.rawType]);
  }
  return hs;
}

function bodyPayload(req) {
  if (req.method === "GET" || req.method === "HEAD" || req.bodyType === "none") return { type: "none" };
  if (req.bodyType === "form" || req.bodyType === "multipart") return { type: req.bodyType, pairs: enabled(req.form).map((r) => [r.k, r.v]) };
  return { type: req.bodyType, text: req.bodyText };
}

// ---- Code generation -------------------------------------------------------
const shq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

export function toCurl(req) {
  const parts = [`curl -X ${req.method} ${shq(req.url)}`];
  for (const [k, v] of effectiveHeaders(req)) parts.push(`-H ${shq(`${k}: ${v}`)}`);
  const b = bodyPayload(req);
  if (b.type === "json" || b.type === "raw") parts.push(`--data-raw ${shq(b.text)}`);
  if (b.type === "form") parts.push(`--data-raw ${shq(new URLSearchParams(b.pairs).toString())}`);
  if (b.type === "multipart") for (const [k, v] of b.pairs) parts.push(`-F ${shq(`${k}=${v}`)}`);
  if (req.followRedirects) parts.push("-L");
  if (req.method === "HEAD") parts[0] = `curl -I ${shq(req.url)}`;
  return parts.join(" \\\n  ");
}

export function toFetch(req) {
  const opts = { method: req.method };
  const hs = effectiveHeaders(req).filter(([k]) => !(req.bodyType === "multipart" && k.toLowerCase() === "content-type"));
  if (hs.length) opts.headers = Object.fromEntries(hs);
  const b = bodyPayload(req);
  let pre = "";
  let bodyExpr = null;
  if (b.type === "json" || b.type === "raw") bodyExpr = JSON.stringify(b.text);
  if (b.type === "form") bodyExpr = `new URLSearchParams(${JSON.stringify(b.pairs)})`;
  if (b.type === "multipart") {
    pre = `const body = new FormData();\n${b.pairs.map(([k, v]) => `body.append(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n")}\n`;
    bodyExpr = "body";
  }
  if (!req.followRedirects) opts.redirect = "manual";
  if (req.sendCookies) opts.credentials = "include";
  let json = JSON.stringify(opts, null, 2);
  if (bodyExpr) json = json.replace(/\n}$/, `,\n  "body": ${bodyExpr}\n}`);
  return `${pre}const res = await fetch(${JSON.stringify(req.url)}, ${json});\nconsole.log(res.status, await res.text());`;
}

// ---- URL <-> params --------------------------------------------------------
function paramsFromUrl(url) {
  const q = url.indexOf("?");
  if (q < 0) return [];
  const hash = url.indexOf("#", q);
  const query = url.slice(q + 1, hash < 0 ? undefined : hash);
  if (!query) return [];
  return query.split("&").filter(Boolean).map((part) => {
    const i = part.indexOf("=");
    const dec = (s) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch (e) { return s; } };
    return { on: true, k: dec(i < 0 ? part : part.slice(0, i)), v: i < 0 ? "" : dec(part.slice(i + 1)) };
  });
}

function urlWithParams(url, params) {
  const hashAt = url.indexOf("#");
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const base = (hashAt >= 0 ? url.slice(0, hashAt) : url).split("?")[0];
  const qs = enabled(params).map((p) => `${encodeURIComponent(p.k)}${p.v !== "" ? `=${encodeURIComponent(p.v)}` : ""}`).join("&");
  return `${base}${qs ? `?${qs}` : ""}${hash}`;
}

// ---------------------------------------------------------------------------

export function setupApiTester() {
  const alive = runGuard(ID);
  let req = defaultRequest();
  let history = [];
  let sending = false;
  let saveTimer = 0;

  const persistDraft = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { chrome.storage.local.set({ [DRAFT_KEY]: req }); } catch (e) {} }, 300);
  };
  registerCleanup(() => { clearTimeout(saveTimer); try { chrome.storage.local.set({ [DRAFT_KEY]: req }); } catch (e) {} });

  openDrawer(toolName(ID), "Send HTTP requests from your browser", `${DEV_CSS}<div class="dv" id="at-root"><div class="dv-muted">Loading…</div></div>`, (slot) => {
    widenDrawer(500);
    isolateKeys(slot);
    const root = slot.querySelector("#at-root");
    chrome.storage.local.get([HISTORY_KEY, DRAFT_KEY], (res) => {
      if (!alive()) return;
      history = Array.isArray(res && res[HISTORY_KEY]) ? res[HISTORY_KEY] : [];
      req = normalise(res && res[DRAFT_KEY]);
      build(root);
    });
  });

  function build(root) {
    root.textContent = "";
    // ---- Request line ----
    const methodSel = el("select", { class: "dv-select", id: "at-method", "aria-label": "HTTP method", style: "font-weight:700" },
      ...METHODS.map((m) => el("option", { value: m, text: m })));
    methodSel.value = req.method;
    const paintMethod = () => { methodSel.style.color = METHOD_COLORS[methodSel.value] || "#f7f7fa"; };
    paintMethod();
    const urlIn = el("input", { class: "dv-input dv-grow", id: "at-url", type: "text", placeholder: "https://api.example.com/v1/items?limit=10", "aria-label": "Request URL", value: req.url, spellcheck: "false", autocomplete: "off" });
    const sendBtn = el("button", { type: "button", class: "dv-btn primary", id: "at-send", text: "Send", title: "Ctrl+Enter" });

    methodSel.addEventListener("change", () => { req.method = methodSel.value; paintMethod(); renderReqTab(); persistDraft(); });
    urlIn.addEventListener("input", () => {
      req.url = urlIn.value;
      const ps = paramsFromUrl(req.url);
      req.params = [...ps, ...req.params.filter((p) => !p.on && p.k), blankRow()];
      if (reqTab === "params") renderReqTab();
      updateTabCounts();
      persistDraft();
    });

    // ---- Request tabs ----
    let reqTab = req.bodyType !== "none" && req.method !== "GET" ? "body" : "params";
    const reqTabsHolder = el("div");
    const reqPane = el("div", { id: "at-req-pane", style: "display:flex;flex-direction:column;gap:8px" });

    function reqTabs() {
      return [
        { id: "params", label: "Params", count: enabled(req.params).length || null },
        { id: "headers", label: "Headers", count: enabled(req.headers).length || null },
        { id: "auth", label: "Auth", count: req.auth.type !== "none" ? "1" : null },
        { id: "body", label: "Body", count: req.bodyType !== "none" ? "•" : null },
        { id: "options", label: "Options" },
      ];
    }
    function updateTabCounts() {
      const strip = tabStrip(reqTabs(), reqTab, (id) => { reqTab = id; renderReqTab(); }, "Request parts");
      strip.id = "at-req-tabs";
      reqTabsHolder.textContent = "";
      reqTabsHolder.append(strip);
    }

    function kvEditor(rows, { onChange, keyPh = "key", valPh = "value", id }) {
      const box = el("div", { class: "dv-list", id, style: "gap:4px" });
      function draw() {
        box.textContent = "";
        rows.forEach((row, i) => {
          const on = el("input", { type: "checkbox", checked: row.on, "aria-label": "Include" });
          const k = el("input", { class: "dv-input", placeholder: keyPh, value: row.k, "aria-label": `${keyPh} ${i + 1}`, "data-kv": "k" });
          const v = el("input", { class: "dv-input", placeholder: valPh, value: row.v, "aria-label": `${valPh} ${i + 1}`, "data-kv": "v" });
          const del = el("button", { type: "button", class: "dv-icon-btn", "aria-label": "Remove row", title: "Remove", text: "✕" });
          const last = i === rows.length - 1;
          if (last && !row.k && !row.v) del.style.visibility = "hidden";
          on.addEventListener("change", () => { row.on = on.checked; onChange(); });
          const typed = (ev) => {
            row.k = k.value; row.v = v.value;
            if (i === rows.length - 1 && (row.k || row.v)) { rows.push(blankRow()); draw(); restoreFocus(i, ev.target === k ? "k" : "v"); }
            onChange();
          };
          k.addEventListener("input", typed);
          v.addEventListener("input", typed);
          del.addEventListener("click", () => { rows.splice(i, 1); if (!rows.length) rows.push(blankRow()); draw(); onChange(); });
          box.append(el("div", { class: "dv-kv" }, on, k, v, del));
        });
      }
      function restoreFocus(i, which) {
        const row = box.children[i];
        const inp = row && row.querySelector(`[data-kv="${which}"]`);
        if (inp) { inp.focus(); const n = inp.value.length; inp.setSelectionRange(n, n); }
      }
      draw();
      return box;
    }

    function renderReqTab() {
      reqPane.textContent = "";
      if (reqTab === "params") {
        reqPane.append(kvEditor(req.params, {
          id: "at-params", keyPh: "param", valPh: "value",
          onChange: () => { req.url = urlWithParams(req.url, req.params); urlIn.value = req.url; updateTabCounts(); persistDraft(); },
        }), el("div", { class: "dv-muted", text: "Query parameters stay in sync with the URL. Untick a row to leave it out." }));
      } else if (reqTab === "headers") {
        const quick = el("div", { class: "dv-row" }, el("span", { class: "dv-muted", text: "Add:" }),
          ...[["Accept", "application/json"], ["Content-Type", "application/json"], ["Cache-Control", "no-cache"], ["X-Requested-With", "XMLHttpRequest"]].map(([k, v]) =>
            el("button", { type: "button", class: "dv-btn small", text: k, onclick: () => {
              const blank = req.headers.findIndex((r) => !r.k && !r.v);
              const row = { on: true, k, v };
              if (blank >= 0) req.headers.splice(blank, 0, row); else req.headers.push(row);
              renderReqTab(); updateTabCounts(); persistDraft();
            } })));
        reqPane.append(kvEditor(req.headers, { id: "at-headers", keyPh: "Header", valPh: "value", onChange: () => { updateTabCounts(); persistDraft(); } }), quick,
          el("div", { class: "dv-muted", text: "Browsers don't let extensions set Cookie, Origin, Referer, Host or User-Agent; use “Send cookies” in Options for the site's cookies." }));
      } else if (reqTab === "auth") {
        const typeSel = el("select", { class: "dv-select", id: "at-auth-type", "aria-label": "Auth type" },
          el("option", { value: "none", text: "No auth" }), el("option", { value: "bearer", text: "Bearer token" }), el("option", { value: "basic", text: "Basic (user + password)" }));
        typeSel.value = req.auth.type;
        typeSel.addEventListener("change", () => { req.auth.type = typeSel.value; renderReqTab(); updateTabCounts(); persistDraft(); });
        reqPane.append(typeSel);
        const field = (key, label, type = "text") => {
          const i = el("input", { class: "dv-input", type, value: req.auth[key], "aria-label": label, placeholder: label, id: `at-auth-${key}`, autocomplete: "off" });
          i.addEventListener("input", () => { req.auth[key] = i.value; persistDraft(); });
          return i;
        };
        if (req.auth.type === "bearer") reqPane.append(field("token", "Token"));
        if (req.auth.type === "basic") reqPane.append(field("user", "Username"), field("pass", "Password", "password"));
        reqPane.append(el("div", { class: "dv-muted", text: "Adds an Authorization header when you send, unless you set one yourself. Saved only on this device." }));
      } else if (reqTab === "body") {
        if (req.method === "GET" || req.method === "HEAD") {
          reqPane.append(el("div", { class: "dv-empty", text: `${req.method} requests don't send a body. Pick POST, PUT, PATCH or DELETE to add one.` }));
          return;
        }
        const types = tabStrip([
          { id: "none", label: "None" }, { id: "json", label: "JSON" }, { id: "form", label: "Form" }, { id: "multipart", label: "Multipart" }, { id: "raw", label: "Raw" },
        ], req.bodyType, (id) => { req.bodyType = id; renderReqTab(); updateTabCounts(); persistDraft(); }, "Body type");
        types.id = "at-body-type";
        reqPane.append(types);
        if (req.bodyType === "json" || req.bodyType === "raw") {
          const ta = el("textarea", { class: "dv-textarea", id: "at-body", rows: "7", "aria-label": "Request body", placeholder: req.bodyType === "json" ? '{\n  "name": "value"\n}' : "Body text" });
          codeTextarea(ta);
          ta.value = req.bodyText;
          const status = el("div", { class: "dv-status", id: "at-body-status" });
          const check = () => {
            if (req.bodyType !== "json" || !ta.value.trim()) { status.className = "dv-status"; status.textContent = ""; ta.classList.remove("invalid"); return true; }
            const p = parseJSON(ta.value);
            ta.classList.toggle("invalid", !p.ok);
            status.className = p.ok ? "dv-status" : "dv-status err";
            status.textContent = p.ok ? "" : `Line ${p.line}, column ${p.col}: ${p.error}`;
            return p.ok;
          };
          ta.addEventListener("input", () => { req.bodyText = ta.value; check(); persistDraft(); });
          check();
          const tools = el("div", { class: "dv-row" });
          if (req.bodyType === "json") {
            tools.append(el("button", { type: "button", class: "dv-btn small", id: "at-body-format", text: "Format JSON", onclick: () => {
              const p = parseJSON(ta.value);
              if (p.ok) { ta.value = JSON.stringify(p.value, null, 2); req.bodyText = ta.value; persistDraft(); }
              check();
            } }));
          } else {
            const rt = el("select", { class: "dv-select", "aria-label": "Content type", id: "at-raw-type" }, ...RAW_TYPES.map((t) => el("option", { value: t, text: t })));
            rt.value = RAW_TYPES.includes(req.rawType) ? req.rawType : "text/plain";
            rt.addEventListener("change", () => { req.rawType = rt.value; persistDraft(); });
            tools.append(el("span", { class: "dv-muted", text: "Content-Type" }), rt);
          }
          reqPane.append(ta, status, tools);
        } else if (req.bodyType === "form" || req.bodyType === "multipart") {
          reqPane.append(kvEditor(req.form, { id: "at-form", keyPh: "field", valPh: "value", onChange: persistDraft }),
            el("div", { class: "dv-muted", text: req.bodyType === "form" ? "Sent as application/x-www-form-urlencoded." : "Sent as multipart/form-data (text fields)." }));
        }
      } else if (reqTab === "options") {
        const timeout = el("input", { class: "dv-input", type: "number", min: "1", max: "300", id: "at-timeout", value: String(Math.round(req.timeoutMs / 1000)), style: "width:80px", "aria-label": "Timeout in seconds" });
        timeout.addEventListener("input", () => { req.timeoutMs = Math.min(300, Math.max(1, Number(timeout.value) || 30)) * 1000; persistDraft(); });
        const follow = el("input", { type: "checkbox", id: "at-follow", checked: req.followRedirects });
        follow.addEventListener("change", () => { req.followRedirects = follow.checked; persistDraft(); });
        const cookies = el("input", { type: "checkbox", id: "at-cookies", checked: req.sendCookies });
        cookies.addEventListener("change", () => { req.sendCookies = cookies.checked; persistDraft(); });
        reqPane.append(
          el("div", { class: "dv-row" }, el("label", { for: "at-timeout", class: "dv-label", text: "Timeout (seconds)" }), timeout),
          el("label", { class: "dv-check" }, follow, "Follow redirects"),
          el("label", { class: "dv-check" }, cookies, "Send the target site's cookies (credentials: include)"));
      }
    }

    // ---- Response ----
    const resBox = el("div", { id: "at-response", style: "display:flex;flex-direction:column;gap:8px" });
    function renderEmptyResponse() {
      resBox.textContent = "";
      resBox.append(el("div", { class: "dv-empty", id: "at-res-empty" },
        "Enter a URL and press ", el("span", { class: "dv-kbd", text: "Send" }), " or ", el("span", { class: "dv-kbd", text: "Ctrl+Enter" }), ".",
        el("br"), "Requests run from Inspectr, so other sites' CORS rules don't block them."));
    }

    function renderResponse(r, sentReq) {
      resBox.textContent = "";
      const cls = r.status >= 500 ? "err" : r.status >= 400 ? "warn" : r.status >= 300 ? "info" : r.status === 0 ? "warn" : "ok";
      resBox.append(el("div", { class: "dv-row", id: "at-res-meta" },
        el("span", { class: `dv-badge ${cls}`, id: "at-status", text: r.type === "opaqueredirect" ? "Redirect (not followed)" : `${r.status} ${r.statusText || ""}`.trim() }),
        el("span", { class: "dv-badge", id: "at-time", title: `Headers after ${r.ttfbMs} ms`, text: `${r.timeMs} ms` }),
        el("span", { class: "dv-badge", id: "at-size", text: fmtBytes(r.size) + (r.truncated ? " (truncated)" : "") }),
        r.redirected ? el("span", { class: "dv-badge info", title: r.url, text: "redirected" }) : null,
        el("span", { class: "dv-grow" }),
        el("button", { type: "button", class: "dv-btn small", id: "at-copy-body", text: "Copy body", disabled: r.text == null, onclick: () => copy(r.text || "", "Response body copied") }),
        el("button", { type: "button", class: "dv-btn small", id: "at-save-body", text: "Save", disabled: r.text == null, onclick: () => {
          const ext = /json/.test(r.contentType) ? "json" : /html/.test(r.contentType) ? "html" : /css/.test(r.contentType) ? "css" : "txt";
          downloadText(`response.${ext}`, r.text || "", (r.contentType || "text/plain").split(";")[0]);
        } })));
      if (r.redirected && r.url) resBox.append(el("div", { class: "dv-muted", text: `Final URL: ${r.url}` }));
      if (r.skippedHeaders && r.skippedHeaders.length) resBox.append(el("div", { class: "dv-status warn", text: `Chrome didn't allow these headers: ${r.skippedHeaders.join(", ")}` }));
      const pane = el("div", { id: "at-res-pane" });
      const json = r.text != null && /json|\+json/i.test(r.contentType || "") || (r.text && /^\s*[[{]/.test(r.text)) ? parseJSON(r.text || "") : null;
      const bodyTabs = [{ id: "pretty", label: json && json.ok ? "JSON" : "Body" }, { id: "raw", label: "Raw" }, { id: "headers", label: "Headers", count: r.headers.length }];
      let rtab = "pretty";
      const strip = tabStrip(bodyTabs, rtab, (id) => { rtab = id; drawPane(); }, "Response views");
      strip.id = "at-res-tabs";
      resBox.append(strip, pane);
      function drawPane() {
        pane.textContent = "";
        if (rtab === "headers") {
          if (!r.headers.length) { pane.append(el("div", { class: "dv-empty", text: "No response headers visible." })); return; }
          pane.append(el("table", { class: "dv-table", id: "at-res-headers" }, ...r.headers.map(([k, v]) => el("tr", {}, el("td", { class: "k", text: k }), el("td", { class: "v", text: v })))));
          return;
        }
        if (r.imageDataUrl) {
          pane.append(el("img", { src: r.imageDataUrl, alt: "Response image", style: "max-width:100%;border-radius:8px;background:repeating-conic-gradient(#333 0 25%, #222 0 50%) 0 0/16px 16px" }));
          return;
        }
        if (r.binary) {
          pane.append(el("div", { class: "dv-muted", text: `Binary response (${r.contentType || "unknown type"}, ${fmtBytes(r.size)}). First bytes:` }), el("pre", { class: "dv-pre", text: r.preview || "" }));
          return;
        }
        if (!r.text) { pane.append(el("div", { class: "dv-empty", id: "at-res-nobody", text: sentReq.method === "HEAD" ? "HEAD responses have no body." : "Empty response body." })); return; }
        if (rtab === "pretty" && json && json.ok) {
          const filter = el("input", { class: "dv-input dv-grow", type: "search", placeholder: "Filter keys and values", "aria-label": "Filter response JSON", id: "at-res-filter" });
          const tree = el("div", { id: "at-res-tree" });
          let api = null;
          const draw = () => { api = renderJsonTree(tree, json.value, { expandDepth: 2, filter: filter.value }); };
          filter.addEventListener("input", draw);
          pane.append(el("div", { class: "dv-row", style: "margin-bottom:6px" }, filter,
            el("button", { type: "button", class: "dv-btn small", text: "Expand all", onclick: () => api && api.expandAll() }),
            el("button", { type: "button", class: "dv-btn small", text: "Collapse", onclick: () => api && api.collapseAll() })), tree);
          draw();
          return;
        }
        pane.append(el("pre", { class: "dv-pre", id: "at-res-raw", style: "max-height:420px", text: r.text.length > 400000 ? r.text.slice(0, 400000) + "\n…" : r.text }));
      }
      drawPane();
    }

    function renderError(msg) {
      resBox.textContent = "";
      resBox.append(el("div", { class: "dv-status err", id: "at-error", role: "alert", text: msg }));
    }

    // ---- Sending ----
    async function send(e) {
      if (e && e.isTrusted === false) return; // only real user actions
      if (sending) return;
      req.url = urlIn.value.trim();
      urlIn.value = req.url;
      if (!req.url) { renderError("Enter a URL first."); urlIn.focus(); return; }
      if (!/^[a-z][a-z0-9+.-]*:/i.test(req.url)) { req.url = `https://${req.url}`; urlIn.value = req.url; }
      let parsed;
      try { parsed = new URL(req.url); } catch (err) { parsed = null; }
      if (!parsed || !/^https?:$/.test(parsed.protocol)) { renderError("Only http:// and https:// URLs can be requested."); urlIn.focus(); return; }
      if (req.bodyType === "json" && req.method !== "GET" && req.method !== "HEAD" && req.bodyText.trim()) {
        const p = parseJSON(req.bodyText);
        if (!p.ok) { reqTab = "body"; updateTabCounts(); renderReqTab(); renderError(`The JSON body is invalid (line ${p.line}, column ${p.col}): ${p.error}`); return; }
      }
      sending = true;
      sendBtn.disabled = true;
      sendBtn.textContent = "Sending…";
      resBox.textContent = "";
      resBox.append(el("div", { class: "dv-muted", id: "at-loading", text: `${req.method} ${req.url}` }));
      const sentReq = JSON.parse(JSON.stringify(req));
      try {
        const r = await sendBg("dev:apiRequest", {
          method: req.method, url: req.url, headers: effectiveHeaders(req), body: bodyPayload(req),
          timeoutMs: req.timeoutMs, followRedirects: req.followRedirects, sendCookies: req.sendCookies,
        });
        if (!alive()) return;
        renderResponse(r, sentReq);
        addHistory(sentReq, r.status, r.timeMs);
      } catch (err) {
        if (!alive()) return;
        renderError(err.message || String(err));
        addHistory(sentReq, "ERR", null);
      } finally {
        sending = false;
        if (alive()) { sendBtn.disabled = false; sendBtn.textContent = "Send"; }
      }
    }
    sendBtn.addEventListener("click", send);
    function onSendKey(e) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(e); }
    }
    urlIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); send(e); } });
    root.onkeydown = onSendKey;

    // ---- History ----
    const historyBox = el("div", { id: "at-history" });
    function addHistory(r, status, timeMs) {
      const entry = { req: r, status, timeMs, ts: Date.now() };
      history = [entry, ...history.filter((h) => !(h.req && h.req.method === r.method && h.req.url === r.url && JSON.stringify(h.req) === JSON.stringify(r)))].slice(0, HISTORY_MAX);
      try { chrome.storage.local.set({ [HISTORY_KEY]: history }); } catch (e) {}
      renderHistory();
    }
    function renderHistory() {
      historyBox.textContent = "";
      const head = el("div", { class: "dv-row" }, el("span", { class: "dv-label dv-grow", text: `History (${history.length}/${HISTORY_MAX})` }));
      if (history.length) head.append(el("button", { type: "button", class: "dv-btn small", id: "at-history-clear", text: "Clear", onclick: () => { history = []; try { chrome.storage.local.remove(HISTORY_KEY); } catch (e) {} renderHistory(); } }));
      historyBox.append(head);
      if (!history.length) { historyBox.append(el("div", { class: "dv-muted", text: "Requests you send appear here. They're stored only in this browser." })); return; }
      const list = el("div", { class: "dv-list", style: "margin-top:6px" });
      history.forEach((h) => {
        const r = h.req || {};
        const statusCls = h.status === "ERR" || h.status >= 500 ? "err" : h.status >= 400 ? "warn" : "ok";
        list.append(el("button", { type: "button", class: "dv-item-head dv-item at-hist", title: `Load ${r.method} ${r.url}`, onclick: () => {
          req = normalise(r);
          persistDraft();
          build(root);
          toast("Request loaded");
        } },
        el("span", { class: "dv-mono", style: `color:${METHOD_COLORS[r.method] || "#f7f7fa"};font-weight:700;min-width:52px`, text: r.method }),
        el("span", { class: "dv-val", style: "color:var(--text-primary)", text: r.url }),
        el("span", { class: `dv-badge ${statusCls}`, text: String(h.status) })));
      });
      historyBox.append(list);
    }

    root.append(
      el("div", { class: "dv-row nowrap" }, methodSel, urlIn, sendBtn),
      el("div", { class: "dv-row" },
        el("button", { type: "button", class: "dv-link", id: "at-use-page", text: "Use this page's URL", onclick: () => { urlIn.value = location.href; urlIn.dispatchEvent(new Event("input")); urlIn.focus(); } }),
        el("span", { class: "dv-grow" }),
        el("button", { type: "button", class: "dv-btn small", id: "at-copy-curl", text: "Copy as cURL", onclick: () => { req.url = urlIn.value.trim(); copy(toCurl(req), "cURL command copied"); } }),
        el("button", { type: "button", class: "dv-btn small", id: "at-copy-fetch", text: "Copy as fetch", onclick: () => { req.url = urlIn.value.trim(); copy(toFetch(req), "fetch() code copied"); } }),
        el("button", { type: "button", class: "dv-icon-btn", id: "at-reset", text: "New", title: "Start a new request", onclick: () => { req = defaultRequest(); persistDraft(); build(root); urlIn.focus(); } })),
      reqTabsHolder,
      reqPane,
      el("div", { class: "dv-sep" }),
      resBox,
      el("div", { class: "dv-sep" }),
      historyBox,
    );
    updateTabCounts();
    renderReqTab();
    renderEmptyResponse();
    renderHistory();
    urlIn.focus();
  }
}
