// Regex Tester: pattern + flags against your own text or the page's text,
// with live match highlighting, a capture-group table, a replace preview and
// a library of common patterns. Matching runs in a Web Worker with a time
// budget, so a catastrophically backtracking pattern is stopped instead of
// freezing the tab.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { utShell, h, copy, debounce, storageGet, storageSet } from "./util/ui.js";

const TIME_BUDGET_MS = 1500;
const MAX_MATCHES = 5000;
const MAX_RENDER = 60000; // characters of text shown with highlights
const PAGE_TEXT_LIMIT = 200000;
const PREFS_KEY = "regexTesterPrefs";

const FLAGS = [
  ["g", "global", "Find all matches, not just the first"],
  ["i", "ignore case", "Case-insensitive"],
  ["m", "multiline", "^ and $ match at line breaks"],
  ["s", "dotAll", ". also matches line breaks"],
  ["u", "unicode", "Unicode code points and \\p{…} classes"],
  ["y", "sticky", "Match only at lastIndex"],
];

export const LIBRARY = [
  ["Email address", "[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+", "gi"],
  ["URL (http/https)", "https?:\\/\\/[^\\s/$.?#][^\\s]*", "gi"],
  ["IPv4 address", "\\b(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\b", "g"],
  ["Hex colour", "#(?:[0-9a-fA-F]{3,4}){1,2}\\b", "g"],
  ["ISO date (YYYY-MM-DD)", "\\b(?<year>\\d{4})-(?<month>0[1-9]|1[0-2])-(?<day>0[1-9]|[12]\\d|3[01])\\b", "g"],
  ["Time (HH:MM, 24h)", "\\b(?:[01]\\d|2[0-3]):[0-5]\\d\\b", "g"],
  ["UUID", "\\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\b", "gi"],
  ["Phone number (international)", "\\+?\\d{1,3}[\\s.-]?\\(?\\d{2,4}\\)?[\\s.-]?\\d{3,4}[\\s.-]?\\d{3,4}", "g"],
  ["Semantic version", "\\bv?(\\d+)\\.(\\d+)\\.(\\d+)(?:-([\\w.-]+))?(?:\\+([\\w.-]+))?\\b", "g"],
  ["HTML tag", "<\\/?([a-z][a-z0-9-]*)\\b[^>]*>", "gi"],
  ["Number (with decimals)", "-?\\d+(?:[.,]\\d+)?", "g"],
  ["Slug", "^[a-z0-9]+(?:-[a-z0-9]+)*$", "gm"],
  ["Trailing whitespace", "[ \\t]+$", "gm"],
  ["Duplicate word", "\\b(\\w+)\\s+\\1\\b", "gi"],
  ["JWT", "eyJ[\\w-]+\\.[\\w-]+\\.[\\w-]*", "g"],
  ["Postal code (US ZIP)", "\\b\\d{5}(?:-\\d{4})?\\b", "g"],
];

// Runs inside the worker (and, as a fallback, on the page).
function runRegex({ pattern, flags, text, replace, max }) {
  const out = { matches: [], total: 0, truncated: false, replaced: null, error: null, ms: 0 };
  const t0 = Date.now();
  let re;
  try { re = new RegExp(pattern, flags); } catch (e) { out.error = e.message; return out; }
  const global = re.global || re.sticky;
  if (global) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      out.total++;
      if (out.matches.length < max) {
        out.matches.push({ i: m.index, t: m[0], g: m.slice(1).map((x) => (x === undefined ? null : x)), n: m.groups ? Object.assign({}, m.groups) : null });
      } else {
        out.truncated = true;
      }
      if (m[0] === "") re.lastIndex += 1;
      if (!re.global) break; // sticky without g: one match
    }
  } else {
    const m = re.exec(text);
    if (m) {
      out.total = 1;
      out.matches.push({ i: m.index, t: m[0], g: m.slice(1).map((x) => (x === undefined ? null : x)), n: m.groups ? Object.assign({}, m.groups) : null });
    }
  }
  if (replace !== null) {
    re.lastIndex = 0;
    out.replaced = text.replace(re, replace);
  }
  out.ms = Date.now() - t0;
  return out;
}

const WORKER_SRC = `const runRegex = ${runRegex.toString()};\nself.onmessage = (e) => { const r = runRegex(e.data); r.id = e.data.id; self.postMessage(r); };`;

// Patterns with a quantified group that itself contains a quantifier, e.g.
// (a+)+ or (\\w*)*: the classic catastrophic-backtracking shape.
export function looksCatastrophic(pattern) {
  return /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/.test(pattern);
}

const CSS = `
  .rx-pattern { display: flex; align-items: center; gap: 0; background: rgba(0,0,0,0.32); border: 1px solid rgba(255,255,255,0.14); border-radius: 8px; padding: 0 8px; }
  .rx-pattern:focus-within { border-color: var(--accent-purple); box-shadow: 0 0 0 2px rgba(94,234,212,0.25); }
  .rx-pattern .slash { color: #8f8f9a; font: 14px ui-monospace, monospace; }
  .rx-pattern input { flex: 1; min-width: 0; background: none; border: 0; color: var(--text-primary); padding: 8px 4px; font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; outline: none; }
  .rx-pattern .flags { color: var(--accent-purple); font: 13px ui-monospace, monospace; min-width: 12px; }
  .rx-pattern input:focus-visible { outline: none !important; }
  .rx-pattern[aria-invalid="true"] { border-color: #f9a8d4; }
  .rx-flags { display: flex; gap: 4px; flex-wrap: wrap; }
  .rx-flags button { font: 600 12px ui-monospace, monospace; padding: 4px 9px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.05); color: var(--text-secondary); cursor: pointer; }
  .rx-flags button[aria-pressed="true"] { background: rgba(94,234,212,0.2); color: #f7f7fa; border-color: rgba(94,234,212,0.5); }
  .rx-view { background: rgba(0,0,0,0.32); border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 8px 9px; font: 12px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; max-height: 200px; overflow: auto; color: #e5e7eb; }
  .rx-view mark { background: rgba(94,234,212,0.32); color: #fff; border-radius: 3px; box-shadow: 0 0 0 1px rgba(94,234,212,0.6); padding: 0 1px; }
  .rx-view mark.alt { background: rgba(14,165,233,0.35); box-shadow: 0 0 0 1px rgba(14,165,233,0.7); }
  .rx-view mark.empty { padding: 0; border-left: 2px solid #5eead4; background: none; box-shadow: none; }
  .rx-status { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
  .rx-groups { max-height: 220px; overflow: auto; }
  .rx-groups td.idx { color: var(--text-secondary); white-space: nowrap; }
  .rx-groups .grp { display: block; }
  .rx-groups .grp b { color: #7dd3fc; font-weight: 600; }
`;

export async function setupRegexTester() {
  const prefs = (await storageGet(PREFS_KEY, {})) || {};
  if (state.activeTool !== "regex-tester") return;
  const pattern0 = typeof prefs.pattern === "string" ? prefs.pattern : "(\\w+)@(\\w+)\\.com";
  const flags0 = typeof prefs.flags === "string" ? prefs.flags.replace(/[^gimsuy]/g, "") : "g";
  const text0 = typeof prefs.text === "string" ? prefs.text : "Contact alice@example.com or bob@test.com for details.\nSupport: help@acme.com";

  const html = utShell(`
    <div class="ut-card">
      <label class="ut-label" for="rx-pattern">Pattern</label>
      <div class="rx-pattern" id="rx-pattern-box"><span class="slash">/</span><input id="rx-pattern" spellcheck="false" autocomplete="off" value="${h(pattern0)}" aria-describedby="rx-error"><span class="slash">/</span><span class="flags" id="rx-flags-text"></span></div>
      <div class="rx-flags" role="group" aria-label="Flags" id="rx-flags">${FLAGS.map(([f, name, tip]) => `<button type="button" data-flag="${f}" aria-pressed="${flags0.includes(f)}" title="${h(tip)}" aria-label="${f}: ${name}">${f}</button>`).join("")}</div>
      <div class="ut-error" id="rx-error" role="alert"></div>
      <div class="ut-row">
        <select class="ut-select grow" id="rx-library" aria-label="Common patterns"><option value="">Common patterns…</option>${LIBRARY.map(([n], i) => `<option value="${i}">${h(n)}</option>`).join("")}</select>
        <button type="button" class="ut-btn small" id="rx-copy-regex" title="Copy as a JavaScript literal">Copy /re/</button>
      </div>
    </div>

    <div class="ut-card">
      <div class="ut-card-title"><span>Test text</span><span class="ut-row"><button type="button" class="ut-btn small" id="rx-page-text">Use page text</button><button type="button" class="ut-btn small" id="rx-clear-text">Clear</button></span></div>
      <textarea class="ut-textarea mono" id="rx-text" rows="5" spellcheck="false" aria-label="Test text">${h(text0)}</textarea>
      <div class="rx-status"><span class="ut-badge teal" id="rx-count" aria-live="polite">–</span><span class="ut-muted" id="rx-time"></span></div>
      <div class="rx-view" id="rx-view" aria-label="Matches highlighted"></div>
    </div>

    <details class="ut-card" id="rx-groups-box" open>
      <summary>Matches &amp; groups</summary>
      <div class="rx-groups" id="rx-groups"></div>
    </details>

    <details class="ut-card" id="rx-replace-box">
      <summary>Replace</summary>
      <input class="ut-input mono" id="rx-replace" spellcheck="false" placeholder="Replacement, e.g. $2: $1 or $<year>" aria-label="Replacement">
      <div class="ut-out" id="rx-replaced"></div>
      <div class="ut-row"><button type="button" class="ut-btn small" id="rx-copy-replaced">Copy result</button><span class="ut-muted">$1, $&lt;name&gt;, $&amp; and $$ work as in JavaScript.</span></div>
    </details>
  `, CSS);

  openDrawer(toolName("regex-tester"), "Live matches, groups and replace", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    const patternEl = $("#rx-pattern"), textEl = $("#rx-text"), replaceEl = $("#rx-replace");
    let worker = null;
    let workerBlocked = false;
    let timer = null;
    let seq = 0;
    let lastResult = null;

    const flags = () => Array.from(slot.querySelectorAll("#rx-flags button[aria-pressed='true']")).map((b) => b.dataset.flag).join("");

    function newWorker() {
      if (workerBlocked) return null;
      try {
        const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: "text/javascript" }));
        const w = new Worker(url);
        URL.revokeObjectURL(url);
        w.onmessage = (e) => { if (e.data && e.data.id === seq) { clearTimeout(timer); show(e.data); } };
        w.onerror = (e) => {
          // A page CSP that blocks blob: workers surfaces here.
          e.preventDefault();
          workerBlocked = true;
          killWorker();
          run();
        };
        return w;
      } catch (e) {
        workerBlocked = true;
        return null;
      }
    }
    function killWorker() {
      clearTimeout(timer);
      if (worker) { try { worker.terminate(); } catch (e) {} worker = null; }
    }

    function savePrefs() {
      storageSet(PREFS_KEY, { pattern: patternEl.value, flags: flags(), text: textEl.value.length <= 20000 ? textEl.value : "" });
    }
    const savePrefsSoon = debounce(savePrefs, 400);

    function setStatus(count, time, kind = "teal") {
      const c = $("#rx-count");
      c.textContent = count;
      c.className = `ut-badge ${kind}`;
      $("#rx-time").textContent = time;
    }

    function run() {
      const pattern = patternEl.value;
      const f = flags();
      $("#rx-flags-text").textContent = f;
      $("#rx-error").textContent = "";
      $("#rx-pattern-box").removeAttribute("aria-invalid");
      savePrefsSoon();
      if (!pattern) {
        lastResult = null;
        setStatus("No pattern", "", "amber");
        renderView(null);
        renderGroups(null);
        $("#rx-replaced").textContent = "";
        return;
      }
      // Syntax errors are reported without a round trip.
      try { new RegExp(pattern, f); } catch (e) {
        $("#rx-error").textContent = e.message.replace(/^Invalid regular expression: /, "");
        $("#rx-pattern-box").setAttribute("aria-invalid", "true");
        setStatus("Invalid", "", "rose");
        renderView(null); renderGroups(null);
        return;
      }
      const job = { id: ++seq, pattern, flags: f, text: textEl.value, replace: replaceEl.value === "" && !$("#rx-replace-box").open ? null : replaceEl.value, max: MAX_MATCHES };
      if (!worker) worker = newWorker();
      if (worker) {
        setStatus("Matching…", "", "blue");
        clearTimeout(timer);
        timer = setTimeout(() => {
          killWorker();
          lastResult = null;
          setStatus("Stopped", `over ${TIME_BUDGET_MS / 1000} s`, "rose");
          $("#rx-error").textContent = `Stopped after ${TIME_BUDGET_MS / 1000} seconds: this pattern takes too long on this text, most likely catastrophic backtracking (nested quantifiers such as (a+)+). Make the inner part more specific or use an anchor.`;
          renderView(null); renderGroups(null);
        }, TIME_BUDGET_MS);
        worker.postMessage(job);
        return;
      }
      // No worker on this page (its security policy blocks them): run here,
      // but refuse the shapes that can hang the tab.
      if (looksCatastrophic(pattern) && textEl.value.length > 30) {
        setStatus("Not run", "", "amber");
        $("#rx-error").textContent = "This page blocks the background matcher, and this pattern has nested quantifiers that could freeze the tab, so it was not run. Simplify the pattern or test it on another page.";
        renderView(null); renderGroups(null);
        return;
      }
      show(Object.assign(runRegex(job), { id: job.id }));
    }
    const runSoon = debounce(run, 150);

    function show(r) {
      if (r.error) {
        $("#rx-error").textContent = r.error;
        setStatus("Invalid", "", "rose");
        return;
      }
      lastResult = r;
      const n = r.total;
      setStatus(n === 0 ? "No match" : `${n}${r.truncated ? "+" : ""} match${n === 1 ? "" : "es"}`, `${r.ms} ms${workerBlocked ? " · on page" : ""}`, n ? "teal" : "amber");
      renderView(r);
      renderGroups(r);
      $("#rx-replaced").textContent = r.replaced === null ? "" : r.replaced;
    }

    function renderView(r) {
      const text = textEl.value;
      const view = $("#rx-view");
      if (!text) { view.innerHTML = `<span class="ut-muted">Type or paste text to test against.</span>`; return; }
      const shown = text.slice(0, MAX_RENDER);
      if (!r || !r.matches.length) { view.textContent = shown + (text.length > MAX_RENDER ? "\n…" : ""); return; }
      let out = "", pos = 0;
      r.matches.forEach((m, k) => {
        if (m.i >= shown.length || m.i < pos) return;
        out += h(shown.slice(pos, m.i));
        const end = Math.min(m.i + m.t.length, shown.length);
        out += m.t.length
          ? `<mark class="${k % 2 ? "alt" : ""}" data-match="${k}" title="Match ${k + 1} at ${m.i}">${h(shown.slice(m.i, end))}</mark>`
          : `<mark class="empty" data-match="${k}" title="Empty match ${k + 1} at ${m.i}"></mark>`;
        pos = end;
      });
      out += h(shown.slice(pos));
      if (text.length > MAX_RENDER) out += `\n<span class="ut-muted">… ${text.length - MAX_RENDER} more characters not shown</span>`;
      view.innerHTML = out;
    }

    function renderGroups(r) {
      const box = $("#rx-groups");
      if (!r || !r.matches.length) { box.innerHTML = `<div class="ut-empty">${r ? "No matches yet. Adjust the pattern or the flags." : "Matches and their capture groups appear here."}</div>`; return; }
      const rows = r.matches.slice(0, 200).map((m, k) => {
        const named = m.n ? Object.entries(m.n) : [];
        const groups = m.g.map((g, gi) => `<span class="grp"><b>$${gi + 1}</b> ${g === null ? '<span class="ut-muted">(no match)</span>' : h(g)}</span>`).join("")
          + named.map(([k2, v]) => `<span class="grp"><b>&lt;${h(k2)}&gt;</b> ${v === null || v === undefined ? '<span class="ut-muted">(no match)</span>' : h(v)}</span>`).join("");
        return `<tr><td class="idx">${k + 1}</td><td>${m.t ? h(m.t) : '<span class="ut-muted">(empty)</span>'}<div class="ut-muted">at ${m.i}</div></td><td>${groups || '<span class="ut-muted">–</span>'}</td></tr>`;
      }).join("");
      box.innerHTML = `<table class="ut-table" id="rx-groups-table"><thead><tr><th>#</th><th>Match</th><th>Groups</th></tr></thead><tbody>${rows}</tbody></table>${r.matches.length > 200 ? `<div class="ut-muted">Showing the first 200 of ${r.total}.</div>` : ""}`;
    }

    // Events
    patternEl.addEventListener("input", runSoon);
    textEl.addEventListener("input", runSoon);
    replaceEl.addEventListener("input", runSoon);
    $("#rx-replace-box").addEventListener("toggle", run);
    $("#rx-flags").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-flag]");
      if (!b) return;
      b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
      run();
    });
    $("#rx-library").addEventListener("change", (e) => {
      const item = LIBRARY[Number(e.target.value)];
      if (!item) return;
      patternEl.value = item[1];
      slot.querySelectorAll("#rx-flags button").forEach((b) => b.setAttribute("aria-pressed", String(item[2].includes(b.dataset.flag))));
      e.target.value = "";
      run();
      patternEl.focus();
    });
    $("#rx-copy-regex").addEventListener("click", () => {
      if (patternEl.value) copy(`/${patternEl.value.replace(/(^|[^\\])\//g, "$1\\/")}/${flags()}`, "Regex copied");
    });
    $("#rx-page-text").addEventListener("click", () => {
      const t = (document.body ? document.body.innerText : document.documentElement.textContent || "") || "";
      textEl.value = t.slice(0, PAGE_TEXT_LIMIT);
      run();
    });
    $("#rx-clear-text").addEventListener("click", () => { textEl.value = ""; run(); textEl.focus(); });
    $("#rx-copy-replaced").addEventListener("click", () => {
      const t = $("#rx-replaced").textContent;
      if (lastResult && lastResult.replaced !== null) copy(t, "Replaced text copied");
    });

    registerCleanup(() => { runSoon.cancel(); savePrefsSoon.cancel(); savePrefs(); killWorker(); seq++; });
    run();
  });
}
