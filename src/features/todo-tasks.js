// Todo Tasks: a to-do list for this site and a global one, with priorities,
// due dates, filters, drag (or Alt+Arrow) reordering, inline editing and JSON
// export / import. Stored in chrome.storage.local and kept in sync across
// tabs.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup, markKeyHandled } from "../core/tool-manager.js";
import { utShell, h, storageGet, storageSet, uid, downloadFile, segKeys, selectSeg } from "./util/ui.js";

const KEY = "todoTasks";
const PREFS_KEY = "todoTasksPrefs";
const PRIORITIES = [["0", "No priority", ""], ["1", "Low", "blue"], ["2", "Medium", "amber"], ["3", "High", "rose"]];
const MAX_TASKS = 1000;

function siteKey() {
  return location.hostname || (location.protocol === "file:" ? "local files" : location.origin);
}

// Keeps only well-formed tasks (imports and storage can hold anything).
export function cleanTask(t) {
  if (!t || typeof t !== "object" || typeof t.text !== "string" || !t.text.trim()) return null;
  return {
    id: typeof t.id === "string" && t.id.length < 80 ? t.id : uid(),
    text: t.text.trim().slice(0, 500),
    done: t.done === true,
    priority: [0, 1, 2, 3].includes(Number(t.priority)) ? Number(t.priority) : 0,
    due: typeof t.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.due) ? t.due : "",
    created: Number.isFinite(t.created) ? t.created : Date.now(),
  };
}

function cleanStore(raw) {
  const out = { global: [], sites: {} };
  if (!raw || typeof raw !== "object") return out;
  out.global = (Array.isArray(raw.global) ? raw.global : []).map(cleanTask).filter(Boolean).slice(0, MAX_TASKS);
  if (raw.sites && typeof raw.sites === "object") {
    for (const [k, v] of Object.entries(raw.sites)) {
      if (typeof k !== "string" || k.length > 255 || !Array.isArray(v)) continue;
      const list = v.map(cleanTask).filter(Boolean).slice(0, MAX_TASKS);
      if (list.length) out.sites[k] = list;
    }
  }
  return out;
}

const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function dueBadge(due) {
  if (!due) return "";
  const today = todayStr();
  const label = new Date(`${due}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: due.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric" });
  if (due < today) return `<span class="ut-badge rose" title="Overdue">Overdue · ${h(label)}</span>`;
  if (due === today) return `<span class="ut-badge amber">Today</span>`;
  return `<span class="ut-badge">Due ${h(label)}</span>`;
}

const TD_CSS = `
  .td-add { display: grid; grid-template-columns: 1fr; gap: 6px; }
  .td-add-meta { display: grid; grid-template-columns: 1fr 1fr auto; gap: 6px; }
  .td-list { display: flex; flex-direction: column; gap: 4px; }
  .td-item { display: flex; align-items: flex-start; gap: 8px; padding: 7px 8px; border-radius: 9px; background: rgba(255,255,255,0.035); border: 1px solid rgba(255,255,255,0.07); }
  .td-item:focus-visible { outline: 2px solid var(--accent-purple); outline-offset: 1px; }
  .td-item.dragging { opacity: .45; }
  .td-item.drop-before { box-shadow: 0 -2px 0 0 #5eead4; }
  .td-item.drop-after { box-shadow: 0 2px 0 0 #5eead4; }
  .td-item.done .td-text { text-decoration: line-through; color: var(--text-secondary); }
  .td-item.p3 { border-left: 3px solid #f472b6; } .td-item.p2 { border-left: 3px solid #facc15; } .td-item.p1 { border-left: 3px solid #0ea5e9; }
  .td-grip { cursor: grab; color: #8f8f9a; font-size: 14px; line-height: 18px; user-select: none; padding: 0 2px; }
  .td-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .td-text { font-size: 13px; line-height: 1.4; word-break: break-word; cursor: text; }
  .td-meta { display: flex; gap: 4px; flex-wrap: wrap; }
  .td-item input[type="checkbox"] { margin-top: 2px; }
  .td-del { background: none; border: 0; color: #b9b9c4; cursor: pointer; font-size: 16px; line-height: 1; padding: 0 3px; border-radius: 5px; }
  .td-del:hover { color: #fbcfe8; background: rgba(244,114,182,0.15); }
  .td-edit { width: 100%; }
  .td-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
`;

export async function setupTodoTasks() {
  const [raw, prefs0] = await Promise.all([storageGet(KEY, null), storageGet(PREFS_KEY, {})]);
  if (state.activeTool !== "todo-tasks") return;
  let store = cleanStore(raw);
  const site = siteKey();
  const prefs = Object.assign({ scope: "site", filter: "all", sort: "manual" }, prefs0 || {});

  const html = utShell(`
    <div class="ut-seg" role="tablist" aria-label="Which list" id="td-scope">
      <button type="button" role="tab" data-scope="site" id="td-scope-site" aria-selected="${prefs.scope !== "global"}">This site <span class="ut-muted" id="td-count-site"></span></button>
      <button type="button" role="tab" data-scope="global" id="td-scope-global" aria-selected="${prefs.scope === "global"}">All sites <span class="ut-muted" id="td-count-global"></span></button>
    </div>
    <div class="ut-muted" id="td-scope-hint"></div>

    <form class="ut-card td-add" id="td-add-form" autocomplete="off">
      <label class="ut-sr" for="td-new">New task</label>
      <input class="ut-input" id="td-new" placeholder="Add a task and press Enter" maxlength="500">
      <div class="td-add-meta">
        <select class="ut-select" id="td-new-priority" aria-label="Priority">${PRIORITIES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
        <input class="ut-input" id="td-new-due" type="date" aria-label="Due date">
        <button type="submit" class="ut-btn primary" id="td-add">Add</button>
      </div>
    </form>

    <div class="ut-row">
      <div class="ut-seg grow" role="group" aria-label="Show" id="td-filter">
        <button type="button" data-filter="all" aria-pressed="${prefs.filter === "all"}">All</button>
        <button type="button" data-filter="active" aria-pressed="${prefs.filter === "active"}">Active</button>
        <button type="button" data-filter="done" aria-pressed="${prefs.filter === "done"}">Done</button>
      </div>
      <select class="ut-select" id="td-sort" aria-label="Sort" style="width:auto">
        <option value="manual"${prefs.sort === "manual" ? " selected" : ""}>My order</option>
        <option value="priority"${prefs.sort === "priority" ? " selected" : ""}>Priority</option>
        <option value="due"${prefs.sort === "due" ? " selected" : ""}>Due date</option>
      </select>
    </div>

    <div class="td-list" id="td-list" role="list" aria-label="Tasks"></div>

    <div class="td-foot">
      <span class="ut-muted" id="td-left" aria-live="polite"></span>
      <button type="button" class="ut-btn small" id="td-clear-done">Clear completed</button>
    </div>
    <div class="ut-row">
      <button type="button" class="ut-btn small" id="td-export">Export JSON</button>
      <button type="button" class="ut-btn small" id="td-import">Import JSON</button>
      <input type="file" id="td-import-file" accept="application/json,.json" hidden>
    </div>
    <div class="ut-muted">Tip: double-click a task (or press Enter on it) to edit · <span class="ut-kbd">Alt</span>+<span class="ut-kbd">↑</span>/<span class="ut-kbd">↓</span> to move · <span class="ut-kbd">Space</span> to tick · <span class="ut-kbd">Del</span> to remove.</div>
  `, TD_CSS);

  openDrawer(toolName("todo-tasks"), "Tasks for this site and everywhere", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    let scope = prefs.scope === "global" ? "global" : "site";
    let filter = ["all", "active", "done"].includes(prefs.filter) ? prefs.filter : "all";
    let sort = ["manual", "priority", "due"].includes(prefs.sort) ? prefs.sort : "manual";
    let editing = null;
    let focusId = null;
    let lastWrite = 0;

    const list = () => (scope === "global" ? store.global : (store.sites[site] || []));
    const setList = (arr) => {
      if (scope === "global") store.global = arr;
      else if (arr.length) store.sites[site] = arr;
      else delete store.sites[site];
    };
    const save = () => { lastWrite = Date.now(); return storageSet(KEY, store); };
    const savePrefs = () => storageSet(PREFS_KEY, { scope, filter, sort });

    function visible() {
      let arr = list().slice();
      if (filter === "active") arr = arr.filter((t) => !t.done);
      if (filter === "done") arr = arr.filter((t) => t.done);
      if (sort === "priority") arr.sort((a, b) => b.priority - a.priority || (a.done - b.done));
      if (sort === "due") arr.sort((a, b) => (a.due || "9999") .localeCompare(b.due || "9999") || b.priority - a.priority);
      return arr;
    }

    function render() {
      $("#td-scope-site").querySelector("#td-count-site").textContent = `(${(store.sites[site] || []).filter((t) => !t.done).length})`;
      $("#td-scope-global").querySelector("#td-count-global").textContent = `(${store.global.filter((t) => !t.done).length})`;
      $("#td-scope-hint").textContent = scope === "site" ? `Tasks for ${site}. They show on any page of this site.` : "Tasks that follow you on every site.";
      const arr = visible();
      const box = $("#td-list");
      const all = list();
      if (!all.length) {
        box.innerHTML = `<div class="ut-empty" id="td-empty">No tasks ${scope === "site" ? "for this site" : "here"} yet. Add one above.</div>`;
      } else if (!arr.length) {
        box.innerHTML = `<div class="ut-empty" id="td-empty">${filter === "done" ? "Nothing completed yet." : "All done. Nice work."}</div>`;
      } else {
        box.innerHTML = arr.map((t) => `
          <div class="td-item p${t.priority}${t.done ? " done" : ""}" role="listitem" tabindex="0" data-id="${h(t.id)}" draggable="${sort === "manual"}" aria-label="${h(t.text)}${t.done ? ", done" : ""}">
            ${sort === "manual" ? `<span class="td-grip" aria-hidden="true" title="Drag to reorder">⋮⋮</span>` : ""}
            <input type="checkbox" data-toggle="${h(t.id)}"${t.done ? " checked" : ""} aria-label="Done: ${h(t.text)}">
            <div class="td-body">
              ${editing === t.id
                ? `<input class="ut-input td-edit" data-edit="${h(t.id)}" value="${h(t.text)}" maxlength="500" aria-label="Edit task">`
                : `<div class="td-text" data-text="${h(t.id)}">${h(t.text)}</div>`}
              <div class="td-meta">
                ${t.priority ? `<span class="ut-badge ${PRIORITIES[t.priority][2]}">${PRIORITIES[t.priority][1]}</span>` : ""}
                ${dueBadge(t.due)}
              </div>
            </div>
            <button type="button" class="td-del" data-del="${h(t.id)}" aria-label="Delete ${h(t.text)}" title="Delete">×</button>
          </div>`).join("");
      }
      const left = all.filter((t) => !t.done).length;
      $("#td-left").textContent = all.length ? `${left} of ${all.length} left` : "";
      $("#td-clear-done").disabled = !all.some((t) => t.done);
      if (editing) {
        const inp = box.querySelector(`[data-edit]`);
        if (inp) { inp.focus(); inp.select(); }
      } else if (focusId) {
        const row = box.querySelector(`.td-item[data-id="${CSS.escape(focusId)}"]`);
        if (row) row.focus();
        focusId = null;
      }
    }

    function update(id, fn) {
      const arr = list().map((t) => (t.id === id ? fn({ ...t }) : t)).filter(Boolean);
      setList(arr);
      save();
      render();
    }

    function move(id, delta) {
      const arr = list().slice();
      const i = arr.findIndex((t) => t.id === id);
      // Move past hidden (filtered) tasks to the next visible neighbour.
      const vis = visible().map((t) => t.id);
      const vi = vis.indexOf(id);
      const target = vis[vi + delta];
      if (i < 0 || !target) return;
      const [item] = arr.splice(i, 1);
      const j = arr.findIndex((t) => t.id === target);
      arr.splice(delta > 0 ? j + 1 : j, 0, item);
      setList(arr);
      focusId = id;
      save();
      render();
    }

    // Scope / filter / sort
    const scopeSeg = $("#td-scope");
    const pickScope = (b) => { scope = b.dataset.scope; selectSeg(scopeSeg, b); editing = null; savePrefs(); render(); };
    scopeSeg.addEventListener("click", (e) => { const b = e.target.closest("button[data-scope]"); if (b) pickScope(b); });
    segKeys(scopeSeg, pickScope);
    selectSeg(scopeSeg, $(`#td-scope-${scope}`));
    $("#td-filter").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-filter]");
      if (!b) return;
      filter = b.dataset.filter;
      $("#td-filter").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      savePrefs(); render();
    });
    $("#td-sort").addEventListener("change", (e) => { sort = e.target.value; savePrefs(); render(); });

    // Add
    $("#td-add-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const text = $("#td-new").value.trim();
      if (!text) { $("#td-new").focus(); return; }
      if (list().length >= MAX_TASKS) { showToast("This list is full (1000 tasks)", "error"); return; }
      const t = cleanTask({ text, priority: $("#td-new-priority").value, due: $("#td-new-due").value, created: Date.now() });
      setList([t, ...list()]);
      save();
      $("#td-new").value = "";
      if (filter === "done") { filter = "all"; $("#td-filter").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.filter === "all"))); }
      render();
      $("#td-new").focus();
    });

    // List interactions
    const box = $("#td-list");
    box.addEventListener("change", (e) => {
      const id = e.target.dataset && e.target.dataset.toggle;
      if (id) { focusId = id; update(id, (t) => ({ ...t, done: e.target.checked })); }
    });
    box.addEventListener("click", (e) => {
      const del = e.target.closest("[data-del]");
      if (del) { update(del.dataset.del, () => null); showToast("Task deleted"); }
    });
    box.addEventListener("dblclick", (e) => {
      const t = e.target.closest("[data-text]");
      if (t) { editing = t.dataset.text; render(); }
    });
    const commitEdit = (inp, keep = true) => {
      const id = inp.dataset.edit;
      const text = inp.value.trim();
      editing = null;
      focusId = id;
      if (keep && text) update(id, (t) => ({ ...t, text: text.slice(0, 500) }));
      else render();
    };
    box.addEventListener("keydown", (e) => {
      const inp = e.target.closest("[data-edit]");
      if (inp) {
        if (e.key === "Enter") { e.preventDefault(); commitEdit(inp); }
        else if (e.key === "Escape") { e.preventDefault(); markKeyHandled(e); commitEdit(inp, false); }
        return;
      }
      const row = e.target.closest(".td-item");
      if (!row || e.target !== row) return;
      const id = row.dataset.id;
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); if (sort === "manual") move(id, e.key === "ArrowUp" ? -1 : 1); }
      else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const rows = Array.from(box.querySelectorAll(".td-item"));
        const n = rows[rows.indexOf(row) + (e.key === "ArrowUp" ? -1 : 1)];
        if (n) n.focus();
      } else if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); editing = id; render(); }
      else if (e.key === " ") { e.preventDefault(); focusId = id; update(id, (t) => ({ ...t, done: !t.done })); }
      else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        const rows = Array.from(box.querySelectorAll(".td-item"));
        const n = rows[rows.indexOf(row) + 1] || rows[rows.indexOf(row) - 1];
        focusId = n ? n.dataset.id : null;
        update(id, () => null);
      }
    });
    box.addEventListener("focusout", (e) => {
      const inp = e.target.closest && e.target.closest("[data-edit]");
      if (inp && editing && slot.contains(inp)) setTimeout(() => { if (editing === inp.dataset.edit && inp.isConnected) commitEdit(inp); }, 0);
    });

    // Drag and drop (manual order only)
    let dragId = null;
    box.addEventListener("dragstart", (e) => {
      const row = e.target.closest && e.target.closest(".td-item");
      if (!row || sort !== "manual") return;
      dragId = row.dataset.id;
      row.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", dragId); } catch (err) {}
    });
    const clearDrop = () => box.querySelectorAll(".drop-before, .drop-after").forEach((r) => r.classList.remove("drop-before", "drop-after"));
    box.addEventListener("dragover", (e) => {
      if (!dragId) return;
      const row = e.target.closest(".td-item");
      if (!row || row.dataset.id === dragId) return;
      e.preventDefault();
      clearDrop();
      const r = row.getBoundingClientRect();
      row.classList.add(e.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after");
    });
    box.addEventListener("drop", (e) => {
      if (!dragId) return;
      e.preventDefault();
      const row = e.target.closest(".td-item");
      if (row && row.dataset.id !== dragId) {
        const after = row.classList.contains("drop-after");
        const arr = list().slice();
        const [item] = arr.splice(arr.findIndex((t) => t.id === dragId), 1);
        const j = arr.findIndex((t) => t.id === row.dataset.id);
        arr.splice(after ? j + 1 : j, 0, item);
        setList(arr);
        save();
      }
      dragId = null;
      render();
    });
    box.addEventListener("dragend", () => { dragId = null; clearDrop(); box.querySelectorAll(".dragging").forEach((r) => r.classList.remove("dragging")); });

    // Footer
    $("#td-clear-done").addEventListener("click", () => {
      const n = list().filter((t) => t.done).length;
      setList(list().filter((t) => !t.done));
      save(); render();
      showToast(`Removed ${n} completed task${n === 1 ? "" : "s"}`);
    });
    $("#td-export").addEventListener("click", () => {
      const data = { app: "Inspectr Todo Tasks", version: 1, exported: new Date().toISOString(), global: store.global, sites: store.sites };
      downloadFile(JSON.stringify(data, null, 2), `todo-tasks-${todayStr()}.json`, "application/json");
      showToast("Tasks exported");
    });
    $("#td-import").addEventListener("click", () => $("#td-import-file").click());
    $("#td-import-file").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      if (file.size > 2_000_000) { showToast("That file is too large (2 MB max)", "error"); return; }
      let parsed;
      try { parsed = JSON.parse(await file.text()); } catch (err) { showToast("That file is not valid JSON", "error"); return; }
      // A plain array goes into the current list; a full export is merged.
      const incoming = Array.isArray(parsed) ? (scope === "global" ? { global: parsed } : { sites: { [site]: parsed } }) : parsed;
      const add = cleanStore(incoming);
      let n = 0;
      const merge = (into, from) => {
        const ids = new Set(into.map((t) => t.id));
        const extra = from.filter((t) => !ids.has(t.id));
        n += extra.length;
        return [...into, ...extra].slice(0, MAX_TASKS);
      };
      store.global = merge(store.global, add.global);
      for (const [k, v] of Object.entries(add.sites)) store.sites[k] = merge(store.sites[k] || [], v);
      await save();
      render();
      showToast(n ? `Imported ${n} task${n === 1 ? "" : "s"}` : "Nothing new to import");
    });

    // Other tabs (or the popup) may change the lists.
    const onChanged = (changes, area) => {
      if (area !== "local" || !changes[KEY] || Date.now() - lastWrite < 300) return;
      store = cleanStore(changes[KEY].newValue);
      if (!editing) render();
    };
    chrome.storage.onChanged.addListener(onChanged);
    registerCleanup(() => { try { chrome.storage.onChanged.removeListener(onChanged); } catch (e) {} });

    render();
    $("#td-new").focus();
  });
}
