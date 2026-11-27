// Open Multiple URLs: paste a list (any separators, bare domains welcome) or
// pull the links from this page, filter and dedupe them, check what will
// open, then open them in new tabs with an optional delay and limit. Stop at
// any time. Tabs are created by the service worker (no "tabs" permission).
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { sendBg } from "../core/bg.js";
import { utShell, h, debounce, storageGet, storageSet } from "./util/ui.js";

const PREFS_KEY = "multiUrlPrefs";
const HARD_LIMIT = 100;
const CONFIRM_OVER = 10;

// Splits text into candidate URLs and classifies each one.
export function parseList(text, { dedupe = true, addScheme = true } = {}) {
  const tokens = String(text).split(/[\s,;<>"'`]+|(?<=\))(?=https?:)/).map((t) => t.trim().replace(/[).,]+$/, "")).filter(Boolean);
  const out = { valid: [], invalid: [], dupes: 0 };
  const seen = new Set();
  for (const raw of tokens) {
    let candidate = raw;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
      if (addScheme && /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#].*)?$/i.test(candidate)) candidate = `https://${candidate}`;
      else if (addScheme && /^localhost(?::\d+)?(?:[/?#].*)?$/i.test(candidate)) candidate = `http://${candidate}`;
    }
    let u;
    try { u = new URL(candidate); } catch (e) { out.invalid.push({ raw, why: "not a URL" }); continue; }
    if (u.protocol !== "http:" && u.protocol !== "https:") { out.invalid.push({ raw, why: `${u.protocol.replace(":", "")} links can't be opened` }); continue; }
    const key = u.href.replace(/#.*$/, "").replace(/\/$/, "");
    if (dedupe && seen.has(key)) { out.dupes++; continue; }
    seen.add(key);
    out.valid.push(u.href);
  }
  return out;
}

const CSS = `
  .mu-preview { max-height: 160px; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
  .mu-preview .row { display: flex; gap: 6px; align-items: baseline; font-size: 12px; padding: 2px 4px; border-radius: 5px; }
  .mu-preview .row:nth-child(odd) { background: rgba(255,255,255,0.03); }
  .mu-preview .n { color: var(--text-secondary); min-width: 22px; text-align: right; font-variant-numeric: tabular-nums; }
  .mu-preview .u { font-family: ui-monospace, Menlo, monospace; word-break: break-all; }
  .mu-preview .row.bad .u { color: #fbcfe8; text-decoration: line-through; }
  .mu-preview .row.done .n { color: #6ee7a8; }
  .mu-progress { height: 6px; border-radius: 4px; background: rgba(255,255,255,0.08); overflow: hidden; }
  .mu-progress > i { display: block; height: 100%; width: 0; background: var(--accent-gradient); transition: width .2s; }
  .mu-progress[hidden] { display: none; }
`;

export async function setupMultiUrl() {
  const p0 = (await storageGet(PREFS_KEY, {})) || {};
  if (state.activeTool !== "multi-url") return;
  const prefs = {
    dedupe: p0.dedupe !== false, addScheme: p0.addScheme !== false, background: p0.background !== false,
    delay: Number.isFinite(p0.delay) ? Math.min(10000, Math.max(0, p0.delay)) : 0,
    limit: Number.isFinite(p0.limit) ? Math.min(HARD_LIMIT, Math.max(1, p0.limit)) : 20,
  };

  const html = utShell(`
    <div class="ut-card">
      <label class="ut-label">URLs <span class="ut-muted">one per line, or separated by spaces or commas</span>
        <textarea class="ut-textarea mono" id="mu-input" rows="6" spellcheck="false" placeholder="https://example.com&#10;developer.mozilla.org&#10;…"></textarea>
      </label>
      <div class="ut-row">
        <button type="button" class="ut-btn small" id="mu-extract">Get links from this page</button>
        <select class="ut-select" id="mu-extract-scope" aria-label="Which links" style="width:auto">
          <option value="all">All links</option><option value="internal">This site only</option><option value="external">Other sites only</option>
        </select>
        <button type="button" class="ut-btn small" id="mu-clear">Clear</button>
      </div>
      <input class="ut-input" id="mu-filter" placeholder="Only links containing… (optional)" aria-label="Filter links">
    </div>

    <div class="ut-card">
      <div class="ut-card-title"><span id="mu-summary">Nothing to open yet</span></div>
      <div class="mu-preview" id="mu-preview"></div>
    </div>

    <details class="ut-card" id="mu-options">
      <summary>Options</summary>
      <label class="ut-label inline"><input type="checkbox" id="mu-dedupe"${prefs.dedupe ? " checked" : ""}> Skip duplicate URLs</label>
      <label class="ut-label inline"><input type="checkbox" id="mu-scheme"${prefs.addScheme ? " checked" : ""}> Add https:// to bare domains</label>
      <label class="ut-label inline"><input type="checkbox" id="mu-bg"${prefs.background ? " checked" : ""}> Open in the background</label>
      <div class="ut-grid2">
        <label class="ut-label">Delay (ms)<input class="ut-input" id="mu-delay" type="number" min="0" max="10000" step="100" value="${prefs.delay}"></label>
        <label class="ut-label">Open at most<input class="ut-input" id="mu-limit" type="number" min="1" max="${HARD_LIMIT}" value="${prefs.limit}"></label>
      </div>
    </details>

    <div class="ut-warn" id="mu-confirm" hidden></div>
    <div class="mu-progress" id="mu-progress" hidden><i></i></div>
    <div class="ut-row">
      <button type="button" class="ut-btn primary grow" id="mu-open" disabled>Open</button>
      <button type="button" class="ut-btn danger" id="mu-stop" hidden>Stop</button>
    </div>
    <div class="ut-muted" id="mu-status" aria-live="polite"></div>
    <div class="ut-muted">Tip: <span class="ut-kbd">Ctrl</span>+<span class="ut-kbd">Enter</span> in the list opens them.</div>
  `, CSS);

  openDrawer(toolName("multi-url"), "Open a list of links in new tabs", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    let parsed = { valid: [], invalid: [], dupes: 0 };
    let queue = [];
    let running = false;
    let stopFlag = false;
    let confirmArmed = false;
    let wait = null;

    const opts = () => ({
      dedupe: $("#mu-dedupe").checked, addScheme: $("#mu-scheme").checked, background: $("#mu-bg").checked,
      delay: Math.min(10000, Math.max(0, parseInt($("#mu-delay").value, 10) || 0)),
      limit: Math.min(HARD_LIMIT, Math.max(1, parseInt($("#mu-limit").value, 10) || 1)),
    });
    const savePrefs = debounce(() => storageSet(PREFS_KEY, opts()), 300);

    function refresh() {
      const o = opts();
      parsed = parseList($("#mu-input").value, o);
      const f = $("#mu-filter").value.trim().toLowerCase();
      const filtered = f ? parsed.valid.filter((u) => u.toLowerCase().includes(f)) : parsed.valid;
      queue = filtered.slice(0, o.limit);
      const skippedByLimit = filtered.length - queue.length;
      const bits = [];
      if (parsed.dupes) bits.push(`${parsed.dupes} duplicate${parsed.dupes === 1 ? "" : "s"} skipped`);
      if (parsed.invalid.length) bits.push(`${parsed.invalid.length} invalid`);
      if (f) bits.push(`${parsed.valid.length - filtered.length} filtered out`);
      if (skippedByLimit) bits.push(`${skippedByLimit} over the limit of ${o.limit}`);
      $("#mu-summary").textContent = queue.length ? `${queue.length} URL${queue.length === 1 ? "" : "s"} ready${bits.length ? ` · ${bits.join(" · ")}` : ""}` : (parsed.invalid.length ? `No valid URLs · ${bits.join(" · ")}` : "Nothing to open yet");
      $("#mu-preview").innerHTML = queue.length || parsed.invalid.length
        ? queue.map((u, i) => `<div class="row" data-i="${i}"><span class="n">${i + 1}</span><span class="u">${h(u)}</span></div>`).join("")
          + parsed.invalid.slice(0, 50).map((x) => `<div class="row bad"><span class="n">!</span><span class="u" title="${h(x.why)}">${h(x.raw)}</span><span class="ut-muted">${h(x.why)}</span></div>`).join("")
        : `<div class="ut-empty">Paste links above or get them from this page.</div>`;
      if (!running) {
        $("#mu-open").disabled = !queue.length;
        $("#mu-open").textContent = queue.length ? `Open ${queue.length} tab${queue.length === 1 ? "" : "s"}` : "Open";
      }
      confirmArmed = false;
      $("#mu-confirm").hidden = true;
      if (!running) { $("#mu-progress").hidden = true; $("#mu-progress > i").style.width = "0"; }
    }
    const refreshSoon = debounce(refresh, 120);

    function extract() {
      const scope = $("#mu-extract-scope").value;
      const here = location.hostname;
      const links = Array.from(document.querySelectorAll("a[href], area[href]"))
        .map((a) => a.href)
        .filter((href) => /^https?:/i.test(href))
        .filter((href) => {
          if (scope === "all") return true;
          let host = "";
          try { host = new URL(href).hostname; } catch (e) { return false; }
          return scope === "internal" ? host === here : host !== here;
        });
      const uniq = [...new Set(links.map((l) => l.replace(/#.*$/, "")))];
      $("#mu-input").value = uniq.join("\n");
      refresh();
      showToast(uniq.length ? `Found ${uniq.length} link${uniq.length === 1 ? "" : "s"}` : "No links found on this page");
    }

    let wake = null;
    const sleep = (ms) => new Promise((r) => { wake = r; wait = setTimeout(r, ms); });
    const interrupt = () => { clearTimeout(wait); if (wake) { wake(); wake = null; } };

    async function openAll() {
      if (running || !queue.length) return;
      if (queue.length > CONFIRM_OVER && !confirmArmed) {
        confirmArmed = true;
        const c = $("#mu-confirm");
        c.hidden = false;
        c.textContent = `This opens ${queue.length} tabs. Press Open again to go ahead.`;
        $("#mu-open").textContent = `Yes, open ${queue.length} tabs`;
        $("#mu-open").focus();
        $("#mu-open").scrollIntoView({ block: "nearest" });
        return;
      }
      $("#mu-confirm").hidden = true;
      const o = opts();
      const list = queue.slice();
      running = true; stopFlag = false;
      $("#mu-open").disabled = true;
      $("#mu-stop").hidden = false;
      $("#mu-progress").hidden = false;
      let opened = 0, failed = 0;
      for (let i = 0; i < list.length; i++) {
        if (stopFlag || state.activeTool !== "multi-url") break;
        try {
          await sendBg("util:openTab", { url: list[i], active: !o.background && i === list.length - 1, offset: i });
          opened++;
          const row = $(`#mu-preview .row[data-i="${i}"]`);
          if (row) { row.classList.add("done"); row.querySelector(".n").textContent = "✓"; }
        } catch (e) {
          failed++;
        }
        $("#mu-progress > i").style.width = `${Math.round(((i + 1) / list.length) * 100)}%`;
        $("#mu-status").textContent = `Opened ${opened} of ${list.length}${failed ? ` · ${failed} failed` : ""}`;
        if (o.delay && i < list.length - 1) await sleep(o.delay);
      }
      running = false;
      $("#mu-stop").hidden = true;
      $("#mu-open").disabled = false;
      $("#mu-status").textContent = `${stopFlag ? "Stopped. " : ""}Opened ${opened} of ${list.length} tab${list.length === 1 ? "" : "s"}${failed ? ` · ${failed} failed` : ""}.`;
      showToast(`Opened ${opened} tab${opened === 1 ? "" : "s"}`);
      confirmArmed = false;
      $("#mu-open").textContent = `Open ${queue.length} tab${queue.length === 1 ? "" : "s"}`;
    }

    $("#mu-input").addEventListener("input", refreshSoon);
    $("#mu-input").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); refresh(); openAll(); } });
    $("#mu-filter").addEventListener("input", refreshSoon);
    ["#mu-dedupe", "#mu-scheme", "#mu-bg", "#mu-delay", "#mu-limit"].forEach((id) => $(id).addEventListener("change", () => { refresh(); savePrefs(); }));
    $("#mu-extract").addEventListener("click", extract);
    $("#mu-clear").addEventListener("click", () => { $("#mu-input").value = ""; $("#mu-filter").value = ""; $("#mu-status").textContent = ""; refresh(); $("#mu-input").focus(); });
    $("#mu-open").addEventListener("click", openAll);
    $("#mu-stop").addEventListener("click", () => { stopFlag = true; interrupt(); });

    registerCleanup(() => { stopFlag = true; interrupt(); refreshSoon.cancel(); savePrefs.cancel(); });
    refresh();
  });
}
