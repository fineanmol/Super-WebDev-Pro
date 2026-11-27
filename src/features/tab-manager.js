// Tab Manager: search every open tab, view them as a list, by site or by
// window, jump to one, close or move a selection, close duplicates, and save
// / restore named sessions. Needs the optional "tabs" permission (asked for
// on first use from an extension page); all tab work happens in the service
// worker (background/handlers/util.js).
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { requirePermissions } from "../core/permissions.js";
import { sendBg } from "../core/bg.js";
import { utShell, h, storageGet, segKeys, selectSeg, debounce } from "./util/ui.js";

const SESSIONS_KEY = "tabSessions";

export function hostOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.hostname.replace(/^www\./, "") : u.protocol.replace(":", "");
  } catch (e) {
    return "other";
  }
}

// Same page = same URL without the #fragment.
export function dupKey(url) {
  return String(url || "").replace(/#.*$/, "");
}

const CSS = `
  .tm-toolbar { display: flex; gap: 6px; align-items: center; }
  .tm-list { display: flex; flex-direction: column; gap: 3px; max-height: 46vh; overflow: auto; padding-right: 2px; }
  .tm-row { display: flex; align-items: center; gap: 8px; padding: 6px 7px; border-radius: 8px; border: 1px solid transparent; }
  .tm-row:hover, .tm-row:focus-within { background: rgba(255,255,255,0.06); }
  .tm-row.current { border-color: rgba(94,234,212,0.35); background: rgba(94,234,212,0.06); }
  .tm-row .main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; cursor: pointer; }
  .tm-title { font-size: 12.5px; color: var(--text-primary); }
  .tm-url { font-size: 12px; color: var(--text-secondary); }
  .tm-ico { width: 16px; height: 16px; border-radius: 4px; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; font: 700 12px/1 system-ui; color: #04201b; background: #5eead4; overflow: hidden; }
  .tm-x { background: none; border: 0; color: #b9b9c4; font-size: 16px; line-height: 1; padding: 2px 5px; border-radius: 6px; cursor: pointer; }
  .tm-x:hover { color: #fbcfe8; background: rgba(244,114,182,0.15); }
  .tm-group-head { display: flex; align-items: center; gap: 6px; padding: 8px 4px 3px; font-size: 12px; font-weight: 700; color: #99f6e4; position: sticky; top: 0; background: #121b22; z-index: 1; }
  .tm-group-head .ut-btn { margin-left: auto; }
  .tm-bulk { position: sticky; bottom: 0; }
  .tm-flags .ut-badge { font-size: 12px; padding: 0 5px; }
`;

export async function setupTabManager() {
  if (!(await requirePermissions("tab-manager"))) return;
  if (state.activeTool !== "tab-manager") return;

  const html = utShell(`
    <div class="tm-toolbar">
      <input class="ut-input grow" id="tm-search" type="search" placeholder="Search tabs by title or URL  ( / )" aria-label="Search tabs" style="flex:1">
      <button type="button" class="ut-btn small" id="tm-refresh" title="Refresh">↻</button>
    </div>
    <div class="ut-seg" role="tablist" aria-label="Group tabs" id="tm-view">
      <button type="button" role="tab" data-view="list" id="tm-view-list" aria-selected="true">All</button>
      <button type="button" role="tab" data-view="domain" id="tm-view-domain" aria-selected="false" tabindex="-1">By site</button>
      <button type="button" role="tab" data-view="window" id="tm-view-window" aria-selected="false" tabindex="-1">By window</button>
    </div>
    <div class="ut-row" style="justify-content:space-between">
      <span class="ut-muted" id="tm-summary" aria-live="polite">Loading tabs…</span>
      <button type="button" class="ut-btn small" id="tm-dupes">Close duplicates</button>
    </div>
    <div class="ut-error" id="tm-error" role="alert"></div>
    <div class="tm-list" id="tm-list" role="list" aria-label="Open tabs"></div>
    <div class="ut-card tm-bulk" id="tm-bulk">
      <div class="ut-row">
        <label class="ut-label inline"><input type="checkbox" id="tm-select-all"> <span id="tm-selected">Select all shown</span></label>
      </div>
      <div class="ut-row">
        <button type="button" class="ut-btn danger small" id="tm-close-sel" disabled>Close selected</button>
        <button type="button" class="ut-btn small" id="tm-move-sel" disabled>Move to new window</button>
        <button type="button" class="ut-btn small" id="tm-save-sel" disabled>Save as session</button>
      </div>
    </div>
    <details class="ut-card" id="tm-sessions-box" open>
      <summary>Saved sessions</summary>
      <div class="ut-row"><input class="ut-input grow" id="tm-session-name" placeholder="Session name" maxlength="80"><button type="button" class="ut-btn primary" id="tm-session-save">Save all tabs</button></div>
      <div class="ut-list" id="tm-sessions"></div>
    </details>
  `, CSS);

  openDrawer(toolName("tab-manager"), "Every open tab, searchable", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    let data = { tabs: [], windows: [], currentTabId: -1 };
    let view = "list";
    const selected = new Set();
    let shown = [];

    async function load() {
      try {
        data = await sendBg("util:tabsList");
        $("#tm-error").textContent = "";
      } catch (e) {
        $("#tm-error").textContent = `Couldn't read your tabs: ${e.message}`;
      }
      for (const id of [...selected]) if (!data.tabs.some((t) => t.id === id)) selected.delete(id);
      render();
      renderSessions();
    }

    const dupeIds = () => {
      const seen = new Map();
      const out = [];
      // Keep the current tab, then the most recently used copy of each page.
      const order = data.tabs.slice().sort((a, b) => (b.id === data.currentTabId) - (a.id === data.currentTabId) || b.active - a.active || b.lastAccessed - a.lastAccessed);
      for (const t of order) {
        if (!/^https?:/.test(t.url)) continue;
        const k = dupKey(t.url);
        if (seen.has(k)) { if (!t.pinned) out.push(t.id); } else seen.set(k, t.id);
      }
      return out;
    };

    function row(t, dupSet) {
      const host = hostOf(t.url);
      // A letter badge, not the favicon: loading other sites' icons from this
      // page would make requests on the page's behalf.
      const ico = `<span class="tm-ico" aria-hidden="true">${h((host[0] || "?").toUpperCase())}</span>`;
      const flags = [t.id === data.currentTabId ? '<span class="ut-badge teal">this tab</span>' : "", t.pinned ? '<span class="ut-badge">pinned</span>' : "", t.audible ? '<span class="ut-badge blue">playing</span>' : "", dupSet.has(t.id) ? '<span class="ut-badge amber">duplicate</span>' : "", t.discarded ? '<span class="ut-badge">asleep</span>' : ""].join("");
      return `<div class="tm-row${t.id === data.currentTabId ? " current" : ""}" role="listitem" data-tab="${t.id}">
        <input type="checkbox" data-sel="${t.id}" aria-label="Select ${h(t.title || t.url)}"${selected.has(t.id) ? " checked" : ""}${t.id === data.currentTabId ? " disabled" : ""}>
        ${ico}
        <div class="main" data-go="${t.id}" tabindex="0" role="button" aria-label="Switch to ${h(t.title || t.url)}">
          <span class="tm-title ut-ellipsis">${h(t.title || t.url)}</span>
          <span class="tm-url ut-ellipsis">${h(t.url.replace(/^https?:\/\/(www\.)?/, ""))}</span>
          ${flags ? `<span class="ut-row tm-flags">${flags}</span>` : ""}
        </div>
        ${t.id === data.currentTabId ? "" : `<button type="button" class="tm-x" data-close="${t.id}" aria-label="Close ${h(t.title || t.url)}" title="Close tab">×</button>`}
      </div>`;
    }

    function render() {
      const q = $("#tm-search").value.trim().toLowerCase();
      const terms = q.split(/\s+/).filter(Boolean);
      shown = data.tabs.filter((t) => terms.every((w) => `${t.title} ${t.url}`.toLowerCase().includes(w)));
      const dupes = dupeIds();
      const dupSet = new Set(dupes);
      const box = $("#tm-list");
      const wins = new Set(data.tabs.map((t) => t.windowId)).size;
      $("#tm-summary").textContent = `${q ? `${shown.length} of ` : ""}${data.tabs.length} tab${data.tabs.length === 1 ? "" : "s"} in ${wins} window${wins === 1 ? "" : "s"}`;
      $("#tm-dupes").textContent = dupes.length ? `Close ${dupes.length} duplicate${dupes.length === 1 ? "" : "s"}` : "No duplicates";
      $("#tm-dupes").disabled = !dupes.length;
      if (!shown.length) {
        box.innerHTML = `<div class="ut-empty">${data.tabs.length ? "No tab matches your search." : "No tabs to show."}</div>`;
      } else if (view === "list") {
        box.innerHTML = shown.map((t) => row(t, dupSet)).join("");
      } else {
        const groups = new Map();
        for (const t of shown) {
          const k = view === "domain" ? hostOf(t.url) : t.windowId;
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(t);
        }
        let entries = Array.from(groups);
        if (view === "domain") entries.sort((a, b) => b[1].length - a[1].length || String(a[0]).localeCompare(String(b[0])));
        const winLabel = (id) => {
          const n = data.windows.findIndex((w) => w.id === id) + 1;
          return `Window ${n || "?"}${id === (data.tabs.find((t) => t.id === data.currentTabId) || {}).windowId ? " (this one)" : ""}`;
        };
        box.innerHTML = entries.map(([k, list]) => `
          <div class="tm-group-head" data-group="${h(String(k))}"><span class="ut-ellipsis">${h(view === "domain" ? k : winLabel(k))}</span><span class="ut-badge">${list.length}</span>
            <button type="button" class="ut-btn small" data-select-group="${h(String(k))}">Select</button></div>
          ${list.map((t) => row(t, dupSet)).join("")}`).join("");
      }
      updateBulk();
    }

    function updateBulk() {
      const n = selected.size;
      $("#tm-selected").textContent = n ? `${n} selected` : "Select all shown";
      const selectable = shown.filter((t) => t.id !== data.currentTabId);
      $("#tm-select-all").checked = selectable.length > 0 && selectable.every((t) => selected.has(t.id));
      $("#tm-select-all").indeterminate = n > 0 && !$("#tm-select-all").checked;
      ["#tm-close-sel", "#tm-move-sel", "#tm-save-sel"].forEach((id) => { $(id).disabled = !n; });
    }

    async function closeTabs(ids, label) {
      if (!ids.length) return;
      try {
        const r = await sendBg("util:tabsClose", { tabIds: ids });
        ids.forEach((id) => selected.delete(id));
        showToast(`${label || "Closed"} ${r.closed} tab${r.closed === 1 ? "" : "s"}`);
      } catch (e) {
        showToast(`Couldn't close: ${e.message}`, "error");
      }
      await load();
    }

    async function renderSessions() {
      const list = await storageGet(SESSIONS_KEY, []);
      const box = $("#tm-sessions");
      if (!Array.isArray(list) || !list.length) { box.innerHTML = `<div class="ut-empty">Save your open tabs to bring them back later.</div>`; return; }
      box.innerHTML = list.map((s) => {
        const count = Array.isArray(s.windows) ? s.windows.reduce((n, w) => n + (Array.isArray(w) ? w.length : 0), 0) : 0;
        return `<div class="ut-item" data-session="${h(s.id)}"><div class="main"><span class="ut-ellipsis">${h(s.name)}</span><span class="ut-muted">${count} tab${count === 1 ? "" : "s"} · ${h(new Date(s.created).toLocaleString())}</span></div>
          <button type="button" class="ut-btn small" data-restore="${h(s.id)}" title="Open in a new window">Restore</button>
          <button type="button" class="ut-btn small danger" data-session-del="${h(s.id)}" aria-label="Delete session ${h(s.name)}">Delete</button></div>`;
      }).join("");
    }

    async function saveSession(tabIds) {
      try {
        const r = await sendBg("util:sessionSave", { name: $("#tm-session-name").value, tabIds });
        $("#tm-session-name").value = "";
        showToast(`Saved ${r.tabs} tab${r.tabs === 1 ? "" : "s"}`);
        renderSessions();
      } catch (e) {
        showToast(e.message, "error");
      }
    }

    // Events
    const viewSeg = $("#tm-view");
    const pickView = (b) => { view = b.dataset.view; selectSeg(viewSeg, b); render(); };
    viewSeg.addEventListener("click", (e) => { const b = e.target.closest("button[data-view]"); if (b) pickView(b); });
    segKeys(viewSeg, pickView);
    const renderSoon = debounce(render, 80);
    $("#tm-search").addEventListener("input", renderSoon);
    $("#tm-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { const first = slot.querySelector("[data-go]"); if (first) first.click(); }
      if (e.key === "ArrowDown") { e.preventDefault(); const first = slot.querySelector("[data-go]"); if (first) first.focus(); }
    });
    slot.addEventListener("keydown", (e) => {
      if (e.key === "/" && e.target.tagName !== "INPUT") { e.preventDefault(); $("#tm-search").focus(); }
    });
    $("#tm-refresh").addEventListener("click", load);
    $("#tm-dupes").addEventListener("click", () => closeTabs(dupeIds(), "Closed"));
    const list = $("#tm-list");
    list.addEventListener("change", (e) => {
      const id = Number(e.target.dataset.sel);
      if (!Number.isInteger(id)) return;
      if (e.target.checked) selected.add(id); else selected.delete(id);
      updateBulk();
    });
    list.addEventListener("click", async (e) => {
      const go = e.target.closest("[data-go]"), x = e.target.closest("[data-close]"), sg = e.target.closest("[data-select-group]");
      if (x) { closeTabs([Number(x.dataset.close)]); return; }
      if (sg) {
        const k = sg.dataset.selectGroup;
        shown.filter((t) => String(view === "domain" ? hostOf(t.url) : t.windowId) === k && t.id !== data.currentTabId).forEach((t) => selected.add(t.id));
        render();
        return;
      }
      if (go) {
        const id = Number(go.dataset.go);
        if (id === data.currentTabId) return;
        try { await sendBg("util:tabsActivate", { tabId: id }); } catch (err) { showToast(err.message, "error"); }
      }
    });
    list.addEventListener("keydown", (e) => {
      const go = e.target.closest("[data-go]");
      if (!go) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go.click(); }
      else if (e.key === "Delete") { e.preventDefault(); const id = Number(go.dataset.go); if (id !== data.currentTabId) closeTabs([id]); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const all = Array.from(list.querySelectorAll("[data-go]"));
        const n = all[all.indexOf(go) + (e.key === "ArrowDown" ? 1 : -1)];
        if (n) n.focus(); else if (e.key === "ArrowUp") $("#tm-search").focus();
      }
    });
    $("#tm-select-all").addEventListener("change", (e) => {
      shown.filter((t) => t.id !== data.currentTabId).forEach((t) => { if (e.target.checked) selected.add(t.id); else selected.delete(t.id); });
      render();
    });
    $("#tm-close-sel").addEventListener("click", () => closeTabs([...selected]));
    $("#tm-move-sel").addEventListener("click", async () => {
      try {
        const r = await sendBg("util:tabsMove", { tabIds: [...selected], target: "new" });
        showToast(`Moved ${r.moved} tab${r.moved === 1 ? "" : "s"} to a new window`);
        selected.clear();
      } catch (e) { showToast(e.message, "error"); }
      load();
    });
    $("#tm-save-sel").addEventListener("click", () => saveSession([...selected]));
    $("#tm-session-save").addEventListener("click", () => saveSession(null));
    $("#tm-session-name").addEventListener("keydown", (e) => { if (e.key === "Enter") saveSession(null); });
    $("#tm-sessions").addEventListener("click", async (e) => {
      const r = e.target.closest("[data-restore]"), d = e.target.closest("[data-session-del]");
      try {
        if (r) { const res = await sendBg("util:sessionRestore", { id: r.dataset.restore }); showToast(`Reopened ${res.opened} tab${res.opened === 1 ? "" : "s"}`); setTimeout(load, 600); }
        if (d) { await sendBg("util:sessionDelete", { id: d.dataset.sessionDel }); renderSessions(); showToast("Session deleted"); }
      } catch (err) { showToast(err.message, "error"); }
    });

    // Refresh when the user comes back to this tab.
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    registerCleanup(() => { document.removeEventListener("visibilitychange", onVis); renderSoon.cancel(); });

    load();
    $("#tm-search").focus();
  });
}
