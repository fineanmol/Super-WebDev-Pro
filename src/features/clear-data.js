// Clear Browsing Data: clear the cache, cookies, storage, IndexedDB, service
// workers (and, for all sites, history and downloads) for this site or
// everything, over a chosen time range. Shows what this site stores first and
// asks for confirmation inside the drawer. Needs the optional "browsingData"
// permission; the clearing itself runs in the service worker.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { markKeyHandled, trackListener } from "../core/tool-manager.js";
import { requirePermissions } from "../core/permissions.js";
import { sendBg } from "../core/bg.js";
import { utShell, h } from "./util/ui.js";

// [id, label, browsingData types, site-scopable, default on]
export const DATA_TYPES = [
  ["cache", "Cached files", ["cache", "cacheStorage"], true, true],
  ["cookies", "Cookies", ["cookies"], true, true],
  ["localStorage", "Local storage", ["localStorage"], true, true],
  ["sessionStorage", "Session storage (this tab)", [], true, true],
  ["indexedDB", "IndexedDB databases", ["indexedDB"], true, true],
  ["serviceWorkers", "Service workers", ["serviceWorkers"], true, true],
  ["fileSystems", "File systems & Web SQL", ["fileSystems", "webSQL"], true, false],
  ["history", "Browsing history", ["history"], false, false],
  ["downloads", "Download list (not the files)", ["downloads"], false, false],
  ["formData", "Saved form entries (autofill)", ["formData"], false, false],
];
const RANGES = [
  ["hour", "Last hour", 36e5], ["day", "Last 24 hours", 864e5], ["week", "Last 7 days", 6048e5],
  ["month", "Last 4 weeks", 24192e5], ["all", "All time", 0],
];

async function siteUsage() {
  const out = { cookies: 0, local: 0, session: 0, idb: null, sw: null, quota: null };
  try { out.cookies = document.cookie ? document.cookie.split(";").filter((c) => c.trim()).length : 0; } catch (e) {}
  try { out.local = localStorage.length; } catch (e) { out.local = null; }
  try { out.session = sessionStorage.length; } catch (e) { out.session = null; }
  try { if (indexedDB.databases) out.idb = (await indexedDB.databases()).length; } catch (e) {}
  try { if (navigator.serviceWorker) out.sw = (await navigator.serviceWorker.getRegistrations()).length; } catch (e) {}
  try { if (navigator.storage && navigator.storage.estimate) out.quota = (await navigator.storage.estimate()).usage; } catch (e) {}
  return out;
}

const fmtBytes = (n) => (n == null ? "?" : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

const CSS = `
  .cd-usage { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .cd-usage div { background: rgba(0,0,0,0.25); border-radius: 8px; padding: 6px 8px; display: flex; flex-direction: column; }
  .cd-usage b { font-size: 15px; color: #f7f7fa; font-variant-numeric: tabular-nums; }
  .cd-usage span { font-size: 12px; color: var(--text-secondary); }
  .cd-types { display: flex; flex-direction: column; gap: 6px; }
  .cd-types label.off { opacity: .55; cursor: not-allowed; }
  .cd-confirm { border-color: rgba(244,114,182,0.45); background: rgba(244,114,182,0.07); }
  .cd-confirm ul { margin: 0; padding-left: 18px; font-size: 12px; line-height: 1.6; }
  .cd-main { display: flex; flex-direction: column; gap: 12px; }
`;

export async function setupClearData() {
  if (!(await requirePermissions("clear-data"))) return;
  if (state.activeTool !== "clear-data") return;
  const origin = /^https?:$/.test(location.protocol) ? location.origin : "";

  const html = utShell(`
    <div class="cd-main" id="cd-main">
      <div class="ut-card">
        <div class="ut-card-title"><span>${origin ? h(location.host) : "This page"}</span><span class="ut-badge" id="cd-quota">…</span></div>
        <div class="cd-usage" id="cd-usage"><div><b>…</b><span>cookies</span></div></div>
      </div>

      <div class="ut-seg" role="radiogroup" aria-label="Scope" id="cd-scope">
        <button type="button" role="radio" data-scope="site" id="cd-scope-site" aria-checked="${origin ? "true" : "false"}" aria-pressed="${origin ? "true" : "false"}"${origin ? "" : " disabled"}>This site only</button>
        <button type="button" role="radio" data-scope="all" id="cd-scope-all" aria-checked="${origin ? "false" : "true"}" aria-pressed="${origin ? "false" : "true"}">All sites</button>
      </div>
      <label class="ut-label">Time range
        <select class="ut-select" id="cd-range">${RANGES.map(([id, l]) => `<option value="${id}"${id === "all" ? " selected" : ""}>${l}</option>`).join("")}</select>
      </label>

      <div class="ut-card">
        <div class="ut-card-title"><span>What to clear</span><span class="ut-row"><button type="button" class="ut-btn small" id="cd-all">All</button><button type="button" class="ut-btn small" id="cd-none">None</button></span></div>
        <div class="cd-types" id="cd-types">
          ${DATA_TYPES.map(([id, label, , , on]) => `<label class="ut-label inline" data-type-row="${id}"><input type="checkbox" data-type="${id}" id="cd-t-${id}"${on ? " checked" : ""}> ${h(label)}</label>`).join("")}
        </div>
        <div class="ut-muted" id="cd-scope-note"></div>
      </div>
      <div class="ut-error" id="cd-error" role="alert"></div>
      <button type="button" class="ut-btn danger" id="cd-clear">Clear…</button>
    </div>

    <div class="ut-card cd-confirm" id="cd-confirm" hidden role="alertdialog" aria-labelledby="cd-confirm-title" aria-describedby="cd-confirm-list">
      <div class="ut-card-title" id="cd-confirm-title">Clear this data?</div>
      <ul id="cd-confirm-list"></ul>
      <div class="ut-muted">This can't be undone. You may be signed out of the site.</div>
      <div class="ut-row">
        <button type="button" class="ut-btn danger" id="cd-yes">Yes, clear it</button>
        <button type="button" class="ut-btn" id="cd-cancel">Cancel</button>
      </div>
    </div>

    <div class="ut-ok" id="cd-done" role="status"></div>
    <button type="button" class="ut-btn" id="cd-reload" hidden>Reload the page</button>
  `, CSS);

  openDrawer(toolName("clear-data"), "Cache, cookies and storage", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    let scope = origin ? "site" : "all";

    async function showUsage() {
      const u = await siteUsage();
      if (state.activeTool !== "clear-data") return;
      const cell = (v, l) => `<div><b>${v == null ? "?" : h(String(v))}</b><span>${h(l)}</span></div>`;
      $("#cd-usage").innerHTML = cell(u.cookies, "cookies (readable)") + cell(u.local, "local storage keys") + cell(u.session, "session storage keys") + cell(u.idb, "IndexedDB databases") + cell(u.sw, "service workers");
      $("#cd-quota").textContent = u.quota == null ? "storage: ?" : `${fmtBytes(u.quota)} stored`;
    }

    function applyScope() {
      $("#cd-scope").querySelectorAll("button").forEach((b) => {
        const on = b.dataset.scope === scope;
        b.setAttribute("aria-checked", String(on));
        b.setAttribute("aria-pressed", String(on));
      });
      for (const [id, , , siteOk] of DATA_TYPES) {
        const box = $(`#cd-t-${id}`), row = slot.querySelector(`[data-type-row="${id}"]`);
        const off = (scope === "site" && !siteOk) || (scope === "all" && id === "sessionStorage");
        box.disabled = off;
        row.classList.toggle("off", off);
        row.title = off ? (scope === "site" ? "Chrome can only clear this for all sites" : "Session storage belongs to a single tab") : "";
      }
      $("#cd-scope-note").textContent = scope === "site"
        ? `Only data of ${origin} is removed. History, downloads and autofill can only be cleared for all sites.`
        : "Removes the chosen data for every website, including the ones you are signed in to.";
      validate();
    }

    function chosen() {
      return DATA_TYPES.filter(([id]) => { const b = $(`#cd-t-${id}`); return b.checked && !b.disabled; });
    }

    function validate() {
      const n = chosen().length;
      $("#cd-clear").disabled = !n;
      $("#cd-clear").textContent = n ? `Clear ${n} item${n === 1 ? "" : "s"}…` : "Choose something to clear";
    }

    function showConfirm() {
      const items = chosen();
      if (!items.length) return;
      const range = RANGES.find((r) => r[0] === $("#cd-range").value) || RANGES[RANGES.length - 1];
      $("#cd-confirm-list").innerHTML = `<li><b>${scope === "site" ? h(origin) : "All websites"}</b>, ${h(range[1].toLowerCase())}</li>` + items.map(([, label]) => `<li>${h(label)}</li>`).join("");
      $("#cd-main").hidden = true;
      $("#cd-confirm").hidden = false;
      $("#cd-done").textContent = "";
      $("#cd-cancel").focus();
    }
    function hideConfirm() {
      $("#cd-confirm").hidden = true;
      $("#cd-main").hidden = false;
      $("#cd-clear").focus();
    }

    async function doClear() {
      const items = chosen();
      const range = RANGES.find((r) => r[0] === $("#cd-range").value);
      const since = range[2] ? Date.now() - range[2] : 0;
      const types = [...new Set(items.flatMap(([, , t]) => t))];
      $("#cd-yes").disabled = true;
      $("#cd-error").textContent = "";
      const done = [];
      try {
        if (items.some(([id]) => id === "sessionStorage")) {
          try { sessionStorage.clear(); done.push("session storage"); } catch (e) {}
        }
        if (types.length) {
          const r = await sendBg("util:clearData", { scope, since, types });
          done.push(...items.filter(([id]) => id !== "sessionStorage").map(([, l]) => l.toLowerCase()));
          $("#cd-done").textContent = `Cleared ${done.join(", ")}${scope === "site" ? ` for ${origin}` : " for all sites"} in ${r.ms} ms.`;
        } else {
          $("#cd-done").textContent = `Cleared ${done.join(", ")}.`;
        }
        showToast("Browsing data cleared");
        $("#cd-reload").hidden = false;
      } catch (e) {
        $("#cd-error").textContent = `Couldn't clear: ${e.message}`;
      }
      $("#cd-yes").disabled = false;
      hideConfirm();
      showUsage();
    }

    const pickScope = (b) => { if (!b.disabled) { scope = b.dataset.scope; applyScope(); } };
    $("#cd-scope").addEventListener("click", (e) => { const b = e.target.closest("button[data-scope]"); if (b) pickScope(b); });
    $("#cd-scope").addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      const b = $(`#cd-scope-${scope === "site" ? "all" : "site"}`);
      if (!b.disabled) { b.focus(); pickScope(b); }
    });
    $("#cd-types").addEventListener("change", validate);
    $("#cd-all").addEventListener("click", () => { slot.querySelectorAll("[data-type]").forEach((b) => { if (!b.disabled) b.checked = true; }); validate(); });
    $("#cd-none").addEventListener("click", () => { slot.querySelectorAll("[data-type]").forEach((b) => { b.checked = false; }); validate(); });
    $("#cd-clear").addEventListener("click", showConfirm);
    $("#cd-cancel").addEventListener("click", hideConfirm);
    $("#cd-yes").addEventListener("click", doClear);
    $("#cd-reload").addEventListener("click", () => location.reload());
    // Escape on the confirmation cancels it instead of closing the tool.
    trackListener(window, "keydown", (e) => {
      if (e.key === "Escape" && !$("#cd-confirm").hidden) { e.preventDefault(); markKeyHandled(e); hideConfirm(); }
    }, true);

    applyScope();
    showUsage();
  });
}
