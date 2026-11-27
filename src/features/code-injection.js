// Code Injection: per-site CSS, HTML and JavaScript snippets.
//  - CSS and HTML snippets are applied by this content script on every page
//    load of a matching site (switch each one on or off). The CSS editor
//    previews as you type; Cancel puts the page back.
//  - HTML snippets are inserted as inert markup: <script>, inline event
//    handlers and javascript: URLs are stripped.
//  - JavaScript snippets never run from here. They are registered with
//    chrome.userScripts by the service worker, which needs the optional
//    "userScripts" permission and Chrome's "Allow user scripts" switch.
// Snippets live in chrome.storage.local "codeInjection" on this device only.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { sendBg } from "../core/bg.js";
import { requestPermissions } from "../core/permissions.js";
import {
  DEV_CSS, el, downloadText, pickTextFile, widenDrawer, isolateKeys, codeTextarea, tabStrip,
  parseJSON, runGuard, switchButton, toast,
} from "./dev/ui.js";

const ID = "code-injection";
const KEY = "codeInjection";
const ATTR = "data-inspectr-snippet";
const MAX_CODE = 200000;
const SCOPE_RE = /^(\*|(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*|\[[0-9a-f:]+\])$/i;
const TYPE_LABEL = { css: "CSS", html: "HTML", js: "JS" };

// ---------------------------------------------------------------------------
// Matching and applying (runs on every page, also when the tool is closed)
// ---------------------------------------------------------------------------

export function scopeMatches(scope, host = location.hostname) {
  const s = String(scope || "").toLowerCase();
  const h = String(host || "").toLowerCase();
  if (!s || !h) return false;
  if (s === "*") return true;
  if (s.startsWith("*.")) { const base = s.slice(2); return h === base || h.endsWith(`.${base}`); }
  return h === s;
}

function validSnippet(s) {
  return s && typeof s === "object" && /^[\w-]{1,40}$/.test(String(s.id)) && ["css", "html", "js"].includes(s.type) && typeof s.code === "string" && SCOPE_RE.test(String(s.scope || ""));
}

// Strips anything executable from an HTML snippet. DOMParser documents are
// inert (no scripts run, no resources load) until nodes are adopted.
const URL_ATTRS = new Set(["href", "src", "action", "formaction", "xlink:href", "data", "srcdoc", "background", "poster", "ping"]);
export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  doc.querySelectorAll("script, object, embed, base, frame, frameset, applet, meta, noscript, template").forEach((n) => n.remove());
  for (const n of doc.body.querySelectorAll("*")) {
    for (const a of Array.from(n.attributes)) {
      const name = a.name.toLowerCase();
      const val = a.value.replace(/[\u0000- ]+/g, "").toLowerCase();
      if (name.startsWith("on") || name === "srcdoc") n.removeAttribute(a.name);
      else if (URL_ATTRS.has(name) && /^(javascript|vbscript|data:text\/html|data:image\/svg)/.test(val)) n.removeAttribute(a.name);
    }
    if (n.localName === "iframe" && !n.hasAttribute("sandbox")) n.setAttribute("sandbox", "");
  }
  return Array.from(doc.body.childNodes);
}

let saved = []; // validated snippets from storage
let preview = null; // { id, type, code, position } while the editor previews
const applied = new Map(); // id -> node
let onSnippetsChanged = null; // set while the drawer is open

function wantedHere() {
  const list = saved.filter((s) => s.enabled && s.type !== "js" && scopeMatches(s.scope));
  if (preview && preview.type !== "js") {
    const i = list.findIndex((s) => s.id === preview.id);
    const p = { ...(i >= 0 ? list[i] : {}), ...preview, enabled: true };
    if (i >= 0) list[i] = p; else list.push(p);
  }
  return list;
}

function reconcile() {
  if (!document.documentElement) return;
  const wanted = wantedHere();
  const sig = (s) => `${s.type}\u0000${s.position || ""}\u0000${s.code}`;
  const keep = new Set();
  for (const s of wanted) {
    const cur = applied.get(s.id);
    if (cur && cur.node.isConnected && cur.sig === sig(s)) { keep.add(s.id); continue; }
    if (cur) cur.node.remove();
    let node;
    if (s.type === "css") {
      node = document.createElement("style");
      node.textContent = s.code;
      (document.head || document.documentElement).appendChild(node);
    } else {
      node = document.createElement("inspectr-snippet");
      node.style.display = "contents";
      for (const child of sanitizeHtml(s.code)) node.appendChild(document.importNode(child, true));
      const parent = document.body || document.documentElement;
      if (s.position === "start") parent.insertBefore(node, parent.firstChild);
      else parent.appendChild(node);
    }
    node.setAttribute(ATTR, s.id);
    applied.set(s.id, { node, sig: sig(s) });
    keep.add(s.id);
  }
  for (const [id, cur] of applied) {
    if (!keep.has(id)) { cur.node.remove(); applied.delete(id); }
  }
}

function loadSaved(raw) {
  const list = raw && Array.isArray(raw.snippets) ? raw.snippets : [];
  saved = list.filter(validSnippet);
}

// Start-up: apply this site's saved snippets, and follow later changes made
// in any tab.
try {
  if (/^https?:$/.test(location.protocol) && typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(KEY, (res) => {
      if (chrome.runtime.lastError) return;
      loadSaved(res && res[KEY]);
      if (saved.some((s) => s.enabled && s.type !== "js" && scopeMatches(s.scope))) reconcile();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[KEY]) return;
      loadSaved(changes[KEY].newValue);
      reconcile();
      if (typeof onSnippetsChanged === "function") onSnippetsChanged();
    });
  }
} catch (e) {
  // Extension context gone (reloaded under the page): nothing to apply.
}

function readStore() {
  return new Promise((resolve) => chrome.storage.local.get(KEY, (res) => {
    loadSaved(res && res[KEY]);
    resolve(saved);
  }));
}

function writeStore(list) {
  saved = list.filter(validSnippet);
  return new Promise((resolve, reject) => chrome.storage.local.set({ [KEY]: { snippets: saved } }, () => {
    const err = chrome.runtime.lastError;
    if (err) reject(new Error(err.message)); else resolve();
  }));
}

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ---------------------------------------------------------------------------
// Drawer
// ---------------------------------------------------------------------------

export function setupCodeInjection() {
  const alive = runGuard(ID);
  const host = location.hostname;
  let view = "site";
  let editing = null; // snippet being edited (copy)
  let us = null; // userScripts status

  registerCleanup(() => {
    onSnippetsChanged = null;
    if (preview) { preview = null; reconcile(); }
  });

  openDrawer(toolName(ID), host ? `Snippets for ${host}` : "Snippets", `${DEV_CSS}<div class="dv" id="ci-root"><div class="dv-muted">Loading…</div></div>`, async (slot) => {
    widenDrawer(480);
    isolateKeys(slot);
    const root = slot.querySelector("#ci-root");
    // Only real user input may save, toggle or import snippets: a script on
    // this page must not be able to plant code that runs on other sites.
    const blockSynthetic = (e) => { if (!e.isTrusted) { e.stopImmediatePropagation(); e.preventDefault(); } };
    root.addEventListener("click", blockSynthetic, true);
    root.addEventListener("keydown", blockSynthetic, true);
    if (!/^https?:$/.test(location.protocol)) {
      root.textContent = "";
      root.append(el("div", { class: "dv-empty", text: "Snippets work on http and https pages only." }));
      return;
    }
    await readStore();
    if (!alive()) return;
    onSnippetsChanged = () => { if (alive() && !editing) renderList(root); };
    renderList(root);
    refreshUserScripts(root);
  });

  async function refreshUserScripts(root) {
    try { us = await sendBg("dev:userScriptsStatus", {}); } catch (e) { us = { granted: false, available: false, error: e.message }; }
    if (!alive()) return;
    const box = root.querySelector("#ci-js-status");
    if (box) box.replaceWith(jsStatusCard(root));
  }

  function jsStatusCard(root) {
    const card = el("div", { class: "dv-card", id: "ci-js-status", style: "display:flex;flex-direction:column;gap:6px" });
    if (!us) { card.append(el("div", { class: "dv-muted", text: "Checking JavaScript snippet support…" })); return card; }
    if (us.available) {
      card.append(el("div", { class: "dv-row" }, el("span", { class: "dv-badge ok", text: "JS ready" }), el("span", { class: "dv-muted", text: "JavaScript snippets run through Chrome's user scripts on the next page load." })));
      return card;
    }
    if (!us.granted) {
      card.append(
        el("div", { class: "dv-row" }, el("span", { class: "dv-badge warn", text: "JS off" }), el("span", { style: "font-weight:600", text: "JavaScript snippets need permission" })),
        el("div", { class: "dv-muted", text: "CSS and HTML snippets work without it. To run JavaScript, Inspectr uses Chrome's user scripts API, which you allow once." }),
        el("div", { class: "dv-row" }, el("button", { type: "button", class: "dv-btn small primary", id: "ci-allow-js", text: "Allow user scripts…", onclick: () => {
          requestPermissions(ID, ["userScripts"]).then(() => toast("Allow it in the new tab, then come back"), (e) => toast(e.message, "error"));
        } })));
      return card;
    }
    card.append(
      el("div", { class: "dv-row" }, el("span", { class: "dv-badge warn", text: "One more step" }), el("span", { style: "font-weight:600", text: "Turn on “Allow user scripts”" })),
      el("div", { class: "dv-muted", text: "Chrome only runs user scripts when you switch this on yourself: open Inspectr's details on the Extensions page and turn on “Allow user scripts” (on Chrome versions before 138, turn on Developer mode instead). Your JS snippets are saved and start working right after." }),
      el("div", { class: "dv-row" },
        el("button", { type: "button", class: "dv-btn small primary", id: "ci-open-ext", text: "Open extension details", onclick: () => sendBg("dev:openExtensionDetails", {}).catch((e) => toast(e.message, "error")) }),
        el("button", { type: "button", class: "dv-btn small", id: "ci-recheck", text: "Check again", onclick: () => { us = null; refreshUserScripts(root); } })));
    return card;
  }

  function renderList(root) {
    editing = null;
    root.textContent = "";
    const here = saved.filter((s) => scopeMatches(s.scope));
    const shown = view === "site" ? here : saved;
    const views = tabStrip([{ id: "site", label: "This site", count: here.length }, { id: "all", label: "All sites", count: saved.length }], view, (id) => { view = id; renderList(root); }, "Snippet scope");
    views.id = "ci-views";
    const add = (type) => el("button", { type: "button", class: `dv-btn small${type === "css" ? " primary" : ""}`, id: `ci-new-${type}`, text: `+ ${TYPE_LABEL[type]}`, onclick: () => openEditor(root, { id: newId(), name: "", type, scope: host, code: "", enabled: true, position: "end", world: "USER_SCRIPT", runAt: "document_idle" }, true) });
    root.append(
      el("div", { class: "dv-row" }, el("span", { class: "dv-label dv-grow", text: "New snippet" }), add("css"), add("html"), add("js")),
      views);
    const list = el("div", { class: "dv-list", id: "ci-list" });
    root.append(list);
    if (!shown.length) {
      list.append(el("div", { class: "dv-empty", id: "ci-empty", text: view === "site" ? `No snippets for ${host} yet. Add CSS to restyle this site on every visit, HTML to add markup, or JavaScript to run code.` : "No snippets saved yet." }));
    }
    for (const s of shown) list.append(snippetRow(root, s));
    root.append(
      el("div", { class: "dv-row" },
        el("span", { class: "dv-grow" }),
        el("button", { type: "button", class: "dv-btn small", id: "ci-export", text: "Export all", disabled: !saved.length, onclick: () => downloadText("inspectr-snippets.json", JSON.stringify({ snippets: saved }, null, 2)) }),
        el("button", { type: "button", class: "dv-btn small", id: "ci-import", text: "Import", onclick: () => importSnippets(root) })),
      jsStatusCard(root));
  }

  function snippetRow(root, s) {
    const active = scopeMatches(s.scope);
    const sw = switchButton(`Turn ${s.name || TYPE_LABEL[s.type]} snippet on or off`, s.enabled, async (on) => {
      const list = saved.map((x) => (x.id === s.id ? { ...x, enabled: on } : x));
      await writeStore(list);
      reconcile();
      toast(`${s.name || "Snippet"} ${on ? "on" : "off"}`);
      if (s.type === "js") toast(on ? "JS snippet enabled: reload the page to run it" : "JS snippet disabled from the next load");
    });
    sw.classList.add("ci-toggle");
    let armed = 0;
    const del = el("button", { type: "button", class: "dv-icon-btn ci-delete", "aria-label": `Delete ${s.name || "snippet"}`, text: "Delete" });
    del.addEventListener("click", async () => {
      if (!armed) { del.textContent = "Sure?"; armed = setTimeout(() => { armed = 0; del.textContent = "Delete"; }, 2500); return; }
      clearTimeout(armed);
      await writeStore(saved.filter((x) => x.id !== s.id));
      reconcile();
      toast(`Deleted ${s.name || "snippet"}`);
      renderList(root);
    });
    return el("div", { class: "dv-item ci-item", "data-id": s.id, style: "padding:7px 9px;display:flex;gap:8px;align-items:center" },
      sw,
      el("span", { class: `dv-badge ${s.type === "css" ? "teal" : s.type === "html" ? "info" : "warn"}`, text: TYPE_LABEL[s.type] }),
      el("button", { type: "button", class: "dv-item-head ci-edit", style: "padding:0;flex:1;min-width:0;flex-direction:column;align-items:flex-start;gap:0", onclick: () => openEditor(root, { ...s }, false) },
        el("span", { style: "font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%", text: s.name || `Untitled ${TYPE_LABEL[s.type]}` }),
        el("span", { class: "dv-muted dv-mono", text: `${s.scope === "*" ? "all sites" : s.scope}${active ? "" : " · not this site"} · ${s.code.length} chars` })),
      del);
  }

  function openEditor(root, s, isNew) {
    editing = s;
    root.textContent = "";
    const name = el("input", { class: "dv-input", id: "ci-name", value: s.name, placeholder: s.type === "css" ? "e.g. Hide cookie banner" : s.type === "html" ? "e.g. Staging ribbon" : "e.g. Log page timings", "aria-label": "Snippet name" });
    const scopeSel = el("select", { class: "dv-select", id: "ci-scope", "aria-label": "Where it runs" },
      el("option", { value: host, text: `${host} only` }),
      el("option", { value: `*.${host.replace(/^www\./, "")}`, text: `${host.replace(/^www\./, "")} and subdomains` }),
      el("option", { value: "*", text: "All sites" }),
      el("option", { value: "__custom", text: "Other domain…" }));
    const custom = el("input", { class: "dv-input", id: "ci-scope-custom", placeholder: "example.com or *.example.com", "aria-label": "Custom domain", hidden: true });
    if ([...scopeSel.options].some((o) => o.value === s.scope)) scopeSel.value = s.scope;
    else { scopeSel.value = "__custom"; custom.hidden = false; custom.value = s.scope; }
    scopeSel.addEventListener("change", () => { custom.hidden = scopeSel.value !== "__custom"; if (!custom.hidden) custom.focus(); });

    const code = el("textarea", { class: "dv-textarea", id: "ci-code", rows: "14", "aria-label": `${TYPE_LABEL[s.type]} code`, style: "min-height:220px;max-height:55vh",
      placeholder: s.type === "css" ? "/* Changes show on the page as you type */\nbody { outline: 4px solid hotpink; }" : s.type === "html" ? "<div class=\"banner\">Staging</div>" : "console.log('Hello from', location.host);" });
    codeTextarea(code);
    code.value = s.code;
    const status = el("div", { class: "dv-status", id: "ci-status", role: "status" });
    const extras = el("div", { class: "dv-row", style: "gap:12px" });

    let live = null;
    if (s.type === "css") {
      live = el("input", { type: "checkbox", id: "ci-live", checked: true });
      const apply = () => {
        if (live.checked) { preview = { id: s.id, type: "css", code: code.value }; reconcile(); }
        else if (preview) { preview = null; reconcile(); }
      };
      live.addEventListener("change", apply);
      code.addEventListener("input", apply);
      extras.append(el("label", { class: "dv-check" }, live, "Live preview on this page"));
      apply();
    } else if (s.type === "html") {
      const pos = el("select", { class: "dv-select", id: "ci-position", "aria-label": "Insert position" }, el("option", { value: "end", text: "End of <body>" }), el("option", { value: "start", text: "Start of <body>" }));
      pos.value = s.position === "start" ? "start" : "end";
      pos.addEventListener("change", () => { s.position = pos.value; });
      extras.append(el("span", { class: "dv-label", text: "Insert at" }), pos, el("span", { class: "dv-muted", style: "flex-basis:100%", text: "Inserted as plain markup: <script>, on…= handlers and javascript: links are removed. Use a JS snippet for code." }));
    } else {
      const world = el("select", { class: "dv-select", id: "ci-world", "aria-label": "JavaScript world" }, el("option", { value: "USER_SCRIPT", text: "Isolated (safer)" }), el("option", { value: "MAIN", text: "Page context (sees page globals)" }));
      world.value = s.world === "MAIN" ? "MAIN" : "USER_SCRIPT";
      world.addEventListener("change", () => { s.world = world.value; });
      const runAt = el("select", { class: "dv-select", id: "ci-runat", "aria-label": "When to run" }, el("option", { value: "document_start", text: "Before the page loads" }), el("option", { value: "document_end", text: "After the DOM is ready" }), el("option", { value: "document_idle", text: "When the page is idle" }));
      runAt.value = s.runAt || "document_idle";
      runAt.addEventListener("change", () => { s.runAt = runAt.value; });
      extras.append(el("span", { class: "dv-label", text: "Run" }), runAt, el("span", { class: "dv-label", text: "in" }), world);
    }

    const save = async (reload = false) => {
      const scope = scopeSel.value === "__custom" ? custom.value.trim().toLowerCase() : scopeSel.value;
      if (!SCOPE_RE.test(scope)) { status.className = "dv-status err"; status.textContent = "Enter a domain like example.com, *.example.com or * for all sites."; (scopeSel.value === "__custom" ? custom : scopeSel).focus(); return; }
      if (code.value.length > MAX_CODE) { status.className = "dv-status err"; status.textContent = `Snippets are limited to ${MAX_CODE.toLocaleString()} characters.`; return; }
      const next = { ...s, name: name.value.trim().slice(0, 80), scope, code: code.value, updated: Date.now() };
      const list = isNew ? [...saved, next] : saved.map((x) => (x.id === s.id ? next : x));
      try {
        await writeStore(list);
      } catch (e) {
        status.className = "dv-status err";
        status.textContent = `Couldn't save: ${e.message}`;
        return;
      }
      preview = null;
      reconcile();
      toast(`Saved ${next.name || TYPE_LABEL[next.type] + " snippet"}`);
      if (next.type === "js") {
        try { await sendBg("dev:userScriptsSync", {}); } catch (e) {}
        if (reload) { location.reload(); return; }
      }
      if (!alive()) return;
      renderList(root);
    };
    const cancel = () => {
      preview = null;
      reconcile();
      renderList(root);
    };
    code.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "Enter")) { e.preventDefault(); save(); }
    });

    root.append(
      el("div", { class: "dv-row" },
        el("button", { type: "button", class: "dv-link", id: "ci-back", text: "← All snippets", onclick: cancel }),
        el("span", { class: "dv-grow" }),
        el("span", { class: `dv-badge ${s.type === "css" ? "teal" : s.type === "html" ? "info" : "warn"}`, text: `${TYPE_LABEL[s.type]} snippet` })),
      el("label", { class: "dv-field" }, el("span", { class: "dv-label", text: "Name" }), name),
      el("div", { class: "dv-field" }, el("span", { class: "dv-label", text: "Runs on" }), el("div", { class: "dv-row" }, scopeSel, custom)),
      code,
      extras,
      status,
      el("div", { class: "dv-row" },
        el("button", { type: "button", class: "dv-btn primary", id: "ci-save", text: "Save", title: "Ctrl+S", onclick: () => save(false) }),
        s.type === "js" ? el("button", { type: "button", class: "dv-btn", id: "ci-save-reload", text: "Save & reload page", onclick: () => save(true) }) : null,
        el("button", { type: "button", class: "dv-btn", id: "ci-cancel", text: "Cancel", onclick: cancel }),
        el("span", { class: "dv-muted", style: "margin-left:auto" }, el("span", { class: "dv-kbd", text: "Ctrl+S" }), " save")));
    if (s.type === "js") root.append(jsStatusCard(root));
    if (s.type === "js" && !us) refreshUserScripts(root);
    (isNew ? code : name).focus();
  }

  async function importSnippets(root) {
    const text = await pickTextFile();
    if (text == null || !alive()) return;
    const p = parseJSON(text);
    const list = p.ok ? (Array.isArray(p.value) ? p.value : p.value && p.value.snippets) : null;
    if (!Array.isArray(list)) { toast("Import needs a JSON file exported from Code Injection", "error"); return; }
    const incoming = list.map((s) => ({ ...s, id: s && /^[\w-]{1,40}$/.test(String(s.id)) ? String(s.id) : newId(), enabled: !!(s && s.enabled), name: String((s && s.name) || "").slice(0, 80), code: String((s && s.code) || "").slice(0, MAX_CODE) })).filter(validSnippet);
    const byId = new Map(saved.map((s) => [s.id, s]));
    for (const s of incoming) byId.set(s.id, s);
    await writeStore([...byId.values()]);
    reconcile();
    toast(`Imported ${incoming.length} snippet${incoming.length === 1 ? "" : "s"}`);
    renderList(root);
  }
}
