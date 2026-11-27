// Storage Inspector: browse, search, edit, add, delete, import and export the
// page's localStorage and sessionStorage, and look inside its IndexedDB
// databases (object stores, record counts, the first 50 records of a store).
// The content script shares the page's origin storage, so nothing goes
// through the background. Keys and values are page data: they only ever reach
// the drawer through textContent / input values.
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import {
  DEV_CSS, el, copy, downloadText, pickTextFile, fmtBytes, byteLength, widenDrawer, isolateKeys,
  codeTextarea, tabStrip, parseJSON, renderJsonTree, runGuard, toast,
} from "./dev/ui.js";

const ID = "storage-inspector";
const PREVIEW_RECORDS = 50;

function storageOf(kind) {
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch (e) {
    return null; // sandboxed frames, storage disabled
  }
}

function readAll(kind) {
  const s = storageOf(kind);
  if (!s) return null;
  const out = [];
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k === null) continue;
      out.push([k, s.getItem(k) ?? ""]);
    }
  } catch (e) {
    return null;
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

const signature = (entries) => (entries ? entries.map(([k, v]) => `${k.length}:${k}=${v.length}`).join("|").slice(0, 200000) + entries.reduce((a, [, v]) => a + v.length, 0) : "x");

function jsonish(v) {
  const t = v.trim();
  if (!/^[[{]/.test(t)) return null;
  const p = parseJSON(t);
  return p.ok && p.value && typeof p.value === "object" ? p.value : null;
}

// Structured-clone values from IndexedDB → something JSON can show.
function toPlain(v, depth = 0, seen = new WeakSet()) {
  if (v === null || typeof v !== "object") {
    if (typeof v === "bigint") return `${v}n`;
    if (typeof v === "undefined") return null;
    return v;
  }
  if (depth > 12) return "[…]";
  if (seen.has(v)) return "[circular]";
  seen.add(v);
  if (v instanceof Date) return { $date: isNaN(v) ? "Invalid Date" : v.toISOString() };
  if (typeof Blob !== "undefined" && v instanceof Blob) return { $blob: `${v.type || "binary"}, ${fmtBytes(v.size)}` };
  if (v instanceof ArrayBuffer) return { $arrayBuffer: fmtBytes(v.byteLength) };
  if (ArrayBuffer.isView(v)) return { [`$${v.constructor.name}`]: v.length > 32 ? `${v.length} items` : Array.from(v) };
  if (v instanceof Map) return { $map: Array.from(v.entries()).slice(0, 200).map(([k, x]) => [toPlain(k, depth + 1, seen), toPlain(x, depth + 1, seen)]) };
  if (v instanceof Set) return { $set: Array.from(v).slice(0, 200).map((x) => toPlain(x, depth + 1, seen)) };
  if (v instanceof RegExp) return { $regexp: String(v) };
  if (Array.isArray(v)) return v.slice(0, 1000).map((x) => toPlain(x, depth + 1, seen));
  const out = {};
  for (const k of Object.keys(v).slice(0, 500)) out[k] = toPlain(v[k], depth + 1, seen);
  return out;
}

// Opens an existing database read-only; never creates one.
function openExisting(name) {
  return new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(name); } catch (e) { reject(e); return; }
    let created = false;
    req.onupgradeneeded = () => { created = true; try { req.transaction.abort(); } catch (e) {} };
    req.onsuccess = () => {
      const db = req.result;
      // Never block the page's own version upgrades.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(new Error(created ? "Database no longer exists" : (req.error && req.error.message) || "Couldn't open the database"));
    req.onblocked = () => reject(new Error("The page is upgrading this database"));
  });
}

const reqP = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

async function describeDb(info) {
  const db = await openExisting(info.name);
  try {
    const stores = [];
    for (const name of Array.from(db.objectStoreNames)) {
      try {
        const tx = db.transaction(name, "readonly");
        const os = tx.objectStore(name);
        const count = await reqP(os.count());
        stores.push({ name, count, keyPath: os.keyPath, autoIncrement: os.autoIncrement, indexes: Array.from(os.indexNames) });
      } catch (e) {
        stores.push({ name, count: null, error: e.message });
      }
    }
    return { name: info.name, version: db.version, stores };
  } finally {
    db.close();
  }
}

async function readRecords(dbName, storeName, limit) {
  const db = await openExisting(dbName);
  try {
    const tx = db.transaction(storeName, "readonly");
    const os = tx.objectStore(storeName);
    return await new Promise((resolve, reject) => {
      const rows = [];
      const cur = os.openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c || rows.length >= limit) { resolve(rows); return; }
        rows.push({ key: toPlain(c.key), value: toPlain(c.value) });
        c.continue();
      };
      cur.onerror = () => reject(cur.error);
    });
  } finally {
    db.close();
  }
}

export function setupStorageInspector() {
  const alive = runGuard(ID);
  let tab = "local";
  let query = "";
  let lastSig = { local: "", session: "" };
  let openKey = null;
  let poll = 0;

  openDrawer(toolName(ID), location.host || location.origin, `${DEV_CSS}<div class="dv" id="si-root"></div>`, (slot) => {
    widenDrawer(460);
    isolateKeys(slot);
    const root = slot.querySelector("#si-root");
    let tabs = el("div");
    const toolbar = el("div", { class: "dv-row", id: "si-toolbar" });
    const banner = el("div", { class: "dv-status warn", id: "si-banner", hidden: true });
    const body = el("div", { id: "si-body", class: "dv", style: "gap:8px" });
    root.append(tabs, toolbar, banner, body);

    function counts() {
      const l = readAll("local"), s = readAll("session");
      return { local: l ? l.length : "!", session: s ? s.length : "!" };
    }

    function renderTabs() {
      const c = counts();
      const fresh = tabStrip([
        { id: "local", label: "Local", count: c.local },
        { id: "session", label: "Session", count: c.session },
        { id: "idb", label: "IndexedDB" },
      ], tab, (id) => { tab = id; openKey = null; render(); }, "Storage type");
      fresh.id = "si-tabs";
      tabs.replaceWith(fresh);
      tabs = fresh;
    }

    function render() {
      banner.hidden = true;
      if (tab === "idb") renderIdb(); else renderWeb(tab);
    }

    // ---------------- localStorage / sessionStorage ----------------
    function renderWeb(kind) {
      toolbar.textContent = "";
      body.textContent = "";
      const store = storageOf(kind);
      const entries = readAll(kind);
      lastSig[kind] = signature(entries);
      const label = kind === "local" ? "localStorage" : "sessionStorage";
      if (!store || !entries) {
        body.append(el("div", { class: "dv-empty", text: `This page can't use ${label} (blocked by the browser or a sandbox).` }));
        return;
      }
      const search = el("input", { type: "search", class: "dv-input dv-grow", id: "si-search", placeholder: "Search keys and values", "aria-label": "Search keys and values", value: query });
      search.addEventListener("input", () => { query = search.value; drawList(); });
      toolbar.append(
        search,
        el("button", { type: "button", class: "dv-btn small primary", id: "si-add", text: "+ Add", onclick: () => addForm() }),
        el("button", { type: "button", class: "dv-btn small", id: "si-export", text: "Export", title: `Save ${label} as JSON`, onclick: () => exportWeb(kind) }),
        el("button", { type: "button", class: "dv-btn small", id: "si-import", text: "Import", title: "Add entries from a JSON file", onclick: () => importWeb(kind) }),
        clearButton(kind),
      );
      const summary = el("div", { class: "dv-muted", id: "si-summary" });
      const list = el("div", { class: "dv-list", id: "si-list" });
      body.append(summary, list);

      function drawList() {
        const all = readAll(kind) || [];
        const q = query.trim().toLowerCase();
        const shown = q ? all.filter(([k, v]) => k.toLowerCase().includes(q) || v.toLowerCase().includes(q)) : all;
        const total = all.reduce((a, [k, v]) => a + (k.length + v.length) * 2, 0);
        summary.textContent = `${all.length} ${all.length === 1 ? "entry" : "entries"} · about ${fmtBytes(total)} of the ~5 MB quota${q ? ` · ${shown.length} match` : ""}`;
        list.textContent = "";
        if (!all.length) {
          list.append(el("div", { class: "dv-empty", text: `${label} is empty for ${location.origin}. Use + Add to create an entry.` }));
          return;
        }
        if (!shown.length) {
          list.append(el("div", { class: "dv-empty", text: `No keys or values match “${query.trim()}”.` }));
          return;
        }
        for (const [k, v] of shown.slice(0, 1000)) list.append(entryItem(kind, k, v, drawList));
        if (shown.length > 1000) list.append(el("div", { class: "dv-muted", text: `Showing 1000 of ${shown.length}. Narrow the search to see the rest.` }));
      }
      drawList();
    }

    function entryItem(kind, key, value, redraw) {
      const json = jsonish(value);
      const item = el("div", { class: "dv-item si-item", "data-key": key });
      const head = el("button", { type: "button", class: "dv-item-head", "aria-expanded": "false" },
        el("span", { class: "dv-key", text: key }),
        el("span", { class: "dv-val", text: value.slice(0, 200) || "(empty string)" }),
        json ? el("span", { class: "dv-badge info", text: Array.isArray(json) ? `[${json.length}]` : "{…}" }) : null,
        el("span", { class: "dv-badge", text: fmtBytes(byteLength(value)) }));
      item.append(head);
      let bodyEl = null;
      head.addEventListener("click", () => {
        if (bodyEl) { bodyEl.remove(); bodyEl = null; item.classList.remove("open"); head.setAttribute("aria-expanded", "false"); openKey = null; return; }
        openKey = key;
        item.classList.add("open");
        head.setAttribute("aria-expanded", "true");
        bodyEl = editor(kind, key, value, redraw);
        item.append(bodyEl);
        const ta = bodyEl.querySelector("textarea");
        if (ta) ta.focus();
      });
      if (openKey === key) setTimeout(() => head.click(), 0);
      return item;
    }

    function editor(kind, key, value, redraw) {
      const store = storageOf(kind);
      const json = jsonish(value);
      const keyIn = el("input", { class: "dv-input", value: key, "aria-label": "Key", id: "si-edit-key" });
      const ta = el("textarea", { class: "dv-textarea", rows: "6", "aria-label": "Value", id: "si-edit-value" });
      codeTextarea(ta);
      ta.value = json ? JSON.stringify(json, null, 2) : value;
      const status = el("div", { class: "dv-status", role: "status" });
      const treeBox = el("div", { hidden: true });
      const save = () => {
        const newKey = keyIn.value;
        if (!newKey) { status.className = "dv-status err"; status.textContent = "The key can't be empty."; return; }
        let v = ta.value;
        // Keep compact JSON when the original was compact.
        if (json && !/\n/.test(value)) { const p = parseJSON(v); if (p.ok) v = JSON.stringify(p.value); }
        try {
          if (newKey !== key) store.removeItem(key);
          store.setItem(newKey, v);
          openKey = newKey;
          toast(`Saved “${newKey.slice(0, 40)}”`);
          renderTabs();
          redraw();
        } catch (e) {
          status.className = "dv-status err";
          status.textContent = /quota/i.test(e.name + e.message) ? "Storage is full (quota exceeded). Delete something first." : `Couldn't save: ${e.message}`;
        }
      };
      ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } });
      ta.addEventListener("input", () => {
        if (!json) return;
        const p = parseJSON(ta.value);
        ta.classList.toggle("invalid", !p.ok);
        status.className = p.ok ? "dv-status" : "dv-status err";
        status.textContent = p.ok ? "" : `Line ${p.line}, column ${p.col}: ${p.error} (it will be saved as plain text)`;
      });
      const box = el("div", { class: "dv-item-body" },
        el("div", { class: "dv-field" }, el("span", { class: "dv-label", text: "Key" }), keyIn),
        el("div", { class: "dv-field" }, el("span", { class: "dv-label", text: json ? "Value (JSON, pretty-printed)" : "Value" }), ta),
        treeBox,
        status,
        el("div", { class: "dv-row" },
          el("button", { type: "button", class: "dv-btn small primary", text: "Save", title: "Ctrl+Enter", "data-act": "save", onclick: save }),
          el("button", { type: "button", class: "dv-btn small danger", text: "Delete", "data-act": "delete", onclick: () => {
            try { store.removeItem(key); } catch (e) {}
            openKey = null;
            toast(`Deleted “${key.slice(0, 40)}”`);
            renderTabs();
            redraw();
          } }),
          el("button", { type: "button", class: "dv-btn small", text: "Copy value", onclick: () => copy(value, "Value copied") }),
          json ? el("button", { type: "button", class: "dv-btn small", text: "Tree", "data-act": "tree", onclick: () => {
            treeBox.hidden = !treeBox.hidden;
            if (!treeBox.hidden) renderJsonTree(treeBox, json, { expandDepth: 2 });
          } }) : null));
      return box;
    }

    function addForm() {
      const existing = body.querySelector("#si-add-form");
      if (existing) { existing.querySelector("input").focus(); return; }
      const store = storageOf(tab);
      const keyIn = el("input", { class: "dv-input", id: "si-new-key", placeholder: "key", "aria-label": "New key" });
      const ta = el("textarea", { class: "dv-textarea", id: "si-new-value", rows: "3", placeholder: "value (text or JSON)", "aria-label": "New value" });
      codeTextarea(ta);
      const status = el("div", { class: "dv-status", role: "status" });
      const add = () => {
        const k = keyIn.value;
        if (!k) { status.className = "dv-status err"; status.textContent = "Enter a key."; keyIn.focus(); return; }
        try {
          store.setItem(k, ta.value);
          toast(`Added “${k.slice(0, 40)}”`);
          renderTabs();
          render();
        } catch (e) {
          status.className = "dv-status err";
          status.textContent = /quota/i.test(e.name + e.message) ? "Storage is full (quota exceeded)." : `Couldn't add: ${e.message}`;
        }
      };
      for (const f of [keyIn, ta]) f.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey || f === keyIn)) { e.preventDefault(); if (f === keyIn) ta.focus(); else add(); } });
      const form = el("div", { class: "dv-card", id: "si-add-form", style: "display:flex;flex-direction:column;gap:6px" },
        el("span", { class: "dv-label", text: `New ${tab === "local" ? "localStorage" : "sessionStorage"} entry` }),
        keyIn, ta, status,
        el("div", { class: "dv-row" },
          el("button", { type: "button", class: "dv-btn small primary", id: "si-new-save", text: "Add entry", title: "Ctrl+Enter", onclick: add }),
          el("button", { type: "button", class: "dv-btn small", text: "Cancel", onclick: () => form.remove() })));
      body.prepend(form);
      keyIn.focus();
    }

    function exportWeb(kind) {
      const entries = readAll(kind) || [];
      const obj = Object.fromEntries(entries);
      const host = (location.hostname || "page").replace(/[^\w.-]+/g, "_");
      downloadText(`${kind}Storage-${host}.json`, JSON.stringify(obj, null, 2));
    }

    async function importWeb(kind) {
      const text = await pickTextFile();
      if (text == null || !alive()) return;
      const p = parseJSON(text);
      if (!p.ok || !p.value || typeof p.value !== "object" || Array.isArray(p.value)) {
        toast("Import needs a JSON object of key: value pairs", "error");
        return;
      }
      const store = storageOf(kind);
      let n = 0;
      try {
        for (const [k, v] of Object.entries(p.value)) { store.setItem(k, typeof v === "string" ? v : JSON.stringify(v)); n++; }
      } catch (e) {
        toast(`Imported ${n}, then storage was full`, "error");
      }
      toast(`Imported ${n} ${n === 1 ? "entry" : "entries"}`);
      renderTabs();
      render();
    }

    function clearButton(kind) {
      let armed = 0;
      const b = el("button", { type: "button", class: "dv-btn small danger", id: "si-clear", text: "Clear all" });
      b.addEventListener("click", () => {
        const n = (readAll(kind) || []).length;
        if (!n) { toast("Nothing to clear"); return; }
        if (!armed) {
          b.textContent = `Clear ${n}?`;
          armed = setTimeout(() => { armed = 0; b.textContent = "Clear all"; }, 3000);
          return;
        }
        clearTimeout(armed);
        armed = 0;
        try { storageOf(kind).clear(); } catch (e) {}
        toast(`Cleared ${kind === "local" ? "localStorage" : "sessionStorage"}`);
        openKey = null;
        renderTabs();
        render();
      });
      return b;
    }

    // ---------------- IndexedDB ----------------
    async function renderIdb() {
      toolbar.textContent = "";
      body.textContent = "";
      toolbar.append(
        el("span", { class: "dv-muted dv-grow", text: "Read-only view. Databases are opened without changing them." }),
        el("button", { type: "button", class: "dv-btn small", id: "si-idb-refresh", text: "Refresh", onclick: () => renderIdb() }));
      const loading = el("div", { class: "dv-muted", text: "Reading databases…" });
      body.append(loading);
      let infos;
      try {
        if (!window.indexedDB) throw new Error("IndexedDB isn't available on this page");
        infos = indexedDB.databases ? await indexedDB.databases() : [];
      } catch (e) {
        if (!alive() || tab !== "idb") return;
        body.textContent = "";
        body.append(el("div", { class: "dv-empty", text: `Couldn't list databases: ${e.message}` }));
        return;
      }
      if (!alive() || tab !== "idb") return;
      body.textContent = "";
      if (!infos.length) {
        body.append(el("div", { class: "dv-empty", id: "si-idb-empty", text: `No IndexedDB databases for ${location.origin}.` }));
        return;
      }
      for (const info of infos) {
        const card = el("div", { class: "dv-card si-db", "data-db": info.name, style: "display:flex;flex-direction:column;gap:6px" },
          el("div", { class: "dv-row" }, el("span", { class: "dv-key", style: "max-width:70%", text: info.name }), el("span", { class: "dv-badge", text: `v${info.version}` })),
          el("div", { class: "dv-muted", text: "Opening…" }));
        body.append(card);
        describeDb(info).then((d) => {
          if (!alive() || tab !== "idb") return;
          card.lastChild.remove();
          if (!d.stores.length) { card.append(el("div", { class: "dv-muted", text: "No object stores." })); return; }
          for (const s of d.stores) card.append(storeRow(d.name, s));
        }, (e) => {
          if (!alive()) return;
          card.lastChild.textContent = `Couldn't open: ${e.message}`;
        });
      }
    }

    function storeRow(dbName, s) {
      const item = el("div", { class: "dv-item si-store", "data-store": s.name });
      const kp = s.keyPath == null ? (s.autoIncrement ? "auto key" : "out-of-line key") : `keyPath ${Array.isArray(s.keyPath) ? s.keyPath.join(", ") : s.keyPath}`;
      const head = el("button", { type: "button", class: "dv-item-head", "aria-expanded": "false" },
        el("span", { class: "dv-key", text: s.name }),
        el("span", { class: "dv-val", text: `${kp}${s.indexes && s.indexes.length ? ` · ${s.indexes.length} index${s.indexes.length === 1 ? "" : "es"}` : ""}` }),
        el("span", { class: "dv-badge teal si-count", text: s.count == null ? "?" : `${s.count} record${s.count === 1 ? "" : "s"}` }));
      item.append(head);
      let bodyEl = null;
      head.addEventListener("click", async () => {
        if (bodyEl) { bodyEl.remove(); bodyEl = null; item.classList.remove("open"); head.setAttribute("aria-expanded", "false"); return; }
        item.classList.add("open");
        head.setAttribute("aria-expanded", "true");
        bodyEl = el("div", { class: "dv-item-body" }, el("div", { class: "dv-muted", text: "Loading records…" }));
        item.append(bodyEl);
        const mine = bodyEl;
        let rows;
        try { rows = await readRecords(dbName, s.name, PREVIEW_RECORDS); } catch (e) {
          if (alive() && bodyEl === mine) mine.firstChild.textContent = `Couldn't read records: ${e.message}`;
          return;
        }
        if (!alive() || bodyEl !== mine) return;
        mine.textContent = "";
        if (s.indexes && s.indexes.length) mine.append(el("div", { class: "dv-muted", text: `Indexes: ${s.indexes.join(", ")}` }));
        if (!rows.length) { mine.append(el("div", { class: "dv-empty", text: "This store is empty." })); return; }
        mine.append(el("div", { class: "dv-row" },
          el("span", { class: "dv-muted dv-grow", text: s.count > rows.length ? `First ${rows.length} of ${s.count} records` : `${rows.length} record${rows.length === 1 ? "" : "s"}` }),
          el("button", { type: "button", class: "dv-btn small", text: "Export", onclick: async () => {
            const all = await readRecords(dbName, s.name, 10000).catch(() => rows);
            downloadText(`${dbName}-${s.name}.json`.replace(/[^\w.-]+/g, "_"), JSON.stringify(all, null, 2));
          } })));
        const tree = el("div", { class: "si-records" });
        mine.append(tree);
        renderJsonTree(tree, rows, { expandDepth: 1, rootLabel: s.name });
      });
      return item;
    }

    renderTabs();
    render();

    // Pick up changes the page makes while the drawer is open.
    poll = setInterval(() => {
      if (!alive() || tab === "idb") return;
      const sig = signature(readAll(tab));
      if (sig === lastSig[tab]) return;
      const editing = body.querySelector(".si-item.open, #si-add-form");
      if (editing) {
        banner.hidden = false;
        banner.textContent = "";
        banner.append("The page changed this storage. ", el("button", { type: "button", class: "dv-link", text: "Reload the list", onclick: () => { openKey = null; renderTabs(); render(); } }));
        lastSig[tab] = sig;
      } else {
        renderTabs();
        render();
      }
    }, 1500);
  });

  registerCleanup(() => clearInterval(poll));
}
