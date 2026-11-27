// Table Capture: finds every <table> and ARIA grid/table on the page,
// previews it, and exports it as CSV, TSV, JSON, Markdown or Excel (.xlsx),
// or copies it for pasting into Google Sheets / Excel.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { showOutlines, hideOutlines } from "../ui/multi-outline.js";
import { toolName } from "../core/tool-catalog.js";
import { trackListener, registerCleanup } from "../core/tool-manager.js";
import { escapeHTML } from "../utils.js";
import { styleTag, downloadBlob, copyWithToast, slug, plural, createPicker, cleanText, storageGet, storageSet } from "./data/common.js";
import { buildExport, toTSV, toHTMLTable, toCSV, toMarkdownTable, toJSON } from "./data/formats.js";

const ID = "table-capture";
const PREF_KEY = "tableCapturePrefs";
const PREVIEW_ROWS = 50;
const DEFAULT_OPTS = { header: true, merged: "repeat", links: "text", hidden: false, trim: true, safe: true };

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------
const isHud = (el) => state.hostEl && (el === state.hostEl || state.hostEl.contains(el));

function isShown(el) {
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
  // display:contents rows (common in CSS-grid based ARIA grids) have no box.
  if (cs.display === "contents") return !el.parentElement || isShown(el.parentElement);
  return el.getClientRects().length > 0;
}

export function findTables(root = document) {
  const out = [];
  const seen = new Set();
  const consider = (el, kind) => {
    if (seen.has(el) || isHud(el)) return;
    seen.add(el);
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (kind === "table" && (role === "presentation" || role === "none")) return;
    out.push({ el, kind });
  };
  root.querySelectorAll("table").forEach((t) => consider(t, "table"));
  root.querySelectorAll("[role=grid], [role=treegrid], [role=table]").forEach((g) => {
    if (g.localName !== "table") consider(g, "aria");
  });
  // Document order.
  out.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  return out;
}

function cellText(cell, opts) {
  let t;
  try { t = cell.innerText; } catch (e) { t = null; }
  if (t == null || (!t && cell.textContent)) t = cell.textContent;
  t = String(t || "");
  return opts.trim ? cleanText(t) : t.replace(/\r/g, "");
}

function cellLink(cell) {
  const a = cell.matches && cell.matches("a[href]") ? cell : cell.querySelector && cell.querySelector("a[href]");
  if (!a) {
    const img = cell.querySelector && cell.querySelector("img[src]");
    return img ? img.currentSrc || img.src : "";
  }
  const href = a.href;
  return /^(https?|mailto|ftp):/i.test(href) ? href : "";
}

// Rows of { text, link, head } with row/colspans expanded.
function htmlTableGrid(table, opts) {
  const grid = [];
  const heads = [];
  const rows = Array.from(table.rows).filter((r) => opts.hidden || isShown(r));
  rows.forEach((tr, r) => {
    grid[r] = grid[r] || [];
    let c = 0;
    for (const cell of tr.cells) {
      if (!opts.hidden && getComputedStyle(cell).display === "none") continue;
      while (grid[r][c] !== undefined) c++;
      const cs = Math.max(1, Math.min(100, parseInt(cell.getAttribute("colspan") || "1", 10) || 1));
      let rs = parseInt(cell.getAttribute("rowspan") || "1", 10);
      if (rs === 0) rs = rows.length - r;
      rs = Math.max(1, Math.min(rows.length - r, rs || 1));
      const v = { text: cellText(cell, opts), link: cellLink(cell), head: cell.localName === "th" };
      for (let dr = 0; dr < rs; dr++) {
        grid[r + dr] = grid[r + dr] || [];
        for (let dc = 0; dc < cs; dc++) {
          const first = dr === 0 && dc === 0;
          grid[r + dr][c + dc] = first || opts.merged === "repeat" ? v : { text: "", link: "", head: v.head };
        }
      }
      c += cs;
    }
    heads[r] = tr.parentElement && tr.parentElement.localName === "thead";
  });
  return { grid: grid.map((r) => r || []), theadRows: heads };
}

function ariaGrid(el, opts) {
  const rows = Array.from(el.querySelectorAll("[role=row]")).filter((r) => r.closest("[role=grid], [role=treegrid], [role=table]") === el && (opts.hidden || isShown(r)));
  const grid = rows.map((row) => Array.from(row.querySelectorAll("[role=cell], [role=gridcell], [role=columnheader], [role=rowheader]"))
    .filter((c) => c.closest("[role=row]") === row && (opts.hidden || isShown(c)))
    .map((c) => ({ text: cellText(c, opts), link: cellLink(c), head: /header/.test(c.getAttribute("role")) })));
  const theadRows = rows.map((r) => {
    const g = r.closest("[role=rowgroup]");
    return !!(g && g === el.querySelector("[role=rowgroup]") && r.querySelector("[role=columnheader]"));
  });
  return { grid, theadRows };
}

// The table as rows of strings, plus whether its first row is a header.
export function tableRows(entry, opts) {
  const { grid } = entry.kind === "table" ? htmlTableGrid(entry.el, opts) : ariaGrid(entry.el, opts);
  const width = grid.reduce((m, r) => Math.max(m, r.length), 0);
  let rows = grid.filter((r) => r.length).map((r) => Array.from({ length: width }, (_, i) => r[i] || { text: "", link: "", head: false }));
  const detectedHeader = rows.length > 1 && rows[0].every((c) => c.head || !c.text);
  if (opts.links === "columns") {
    const linkCols = [];
    for (let c = 0; c < width; c++) if (rows.some((r, i) => (i > 0 || !detectedHeader) && r[c].link)) linkCols.push(c);
    rows = rows.map((r, i) => {
      const out = [];
      r.forEach((cell, c) => {
        out.push(cell);
        if (linkCols.includes(c)) out.push({ text: i === 0 && detectedHeader ? `${cell.text || `Column ${c + 1}`} URL` : cell.link, link: "", head: cell.head });
      });
      return out;
    });
  } else if (opts.links === "markdown") {
    rows = rows.map((r) => r.map((c) => (c.link && c.text && !c.head ? { ...c, text: `[${c.text}](${c.link})` } : c)));
  }
  return { rows: rows.map((r) => r.map((c) => c.text)), detectedHeader, numeric: rows.length ? rows[0].map((_, c) => rows.slice(1).filter((r) => r[c].text).every((r) => /^[-+]?[$€£¥]?\s?[\d.,]+%?$/.test(r[c].text.trim())) && rows.slice(1).some((r) => r[c].text)) : [] };
}

function tableLabel(entry, i) {
  const el = entry.el;
  const cap = el.localName === "table" && el.caption ? cleanText(el.caption.textContent) : "";
  if (cap) return cap;
  const aria = el.getAttribute("aria-label");
  if (aria && aria.trim()) return cleanText(aria);
  const lb = el.getAttribute("aria-labelledby");
  if (lb) {
    const t = lb.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((n) => n.textContent).join(" ");
    if (t.trim()) return cleanText(t);
  }
  // Nearest heading before the table.
  let n = el;
  for (let hops = 0; n && hops < 6; hops++) {
    let p = n.previousElementSibling;
    while (p) {
      if (/^h[1-6]$/.test(p.localName)) return cleanText(p.textContent);
      const h = p.querySelector && p.querySelector("h1, h2, h3, h4, h5, h6");
      if (h && !p.querySelector("table")) return cleanText(h.textContent);
      p = p.previousElementSibling;
    }
    n = n.parentElement;
  }
  return `Table ${i + 1}`;
}

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------
export async function setupTableCapture() {
  const saved = await storageGet(PREF_KEY, {});
  if (state.activeTool !== ID) return;
  const opts = { ...DEFAULT_OPTS, ...(saved && typeof saved === "object" ? saved : {}) };
  let tables = [];
  let selected = -1;
  let root = null;
  const picker = createPicker();

  const html = `${styleTag()}
    <div class="dt" id="tc-root">
      <div class="dt-row">
        <div class="dt-grow dt-muted" id="tc-summary" role="status" aria-live="polite">Scanning…</div>
        <button class="dt-btn" id="tc-pick" title="Click a table on the page">Pick on page</button>
        <button class="dt-btn" id="tc-rescan" title="Scan the page again" aria-label="Rescan the page">↻</button>
      </div>
      <div class="dt-list" id="tc-list" role="listbox" aria-label="Tables on this page"></div>
      <div id="tc-detail"></div>
    </div>`;

  openDrawer(toolName(ID), "Tables and grids on this page", html, (slot) => { root = slot; });
  if (!root) return;
  const $ = (sel) => root.querySelector(sel);

  const scan = () => {
    tables = findTables().map((t, i) => ({ ...t, label: tableLabel(t, i) }));
    tables.forEach((t) => {
      t.visible = isShown(t.el);
      const { rows } = tableRows(t, { ...opts, links: "text" });
      t.rows = rows.length;
      t.cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
    });
    tables = tables.filter((t) => t.rows > 0 && (opts.hidden || t.visible));
    if (selected >= tables.length) selected = -1;
    renderList();
    if (tables.length === 1 && selected < 0) select(0, { scroll: false });
    else renderDetail();
  };

  const renderList = () => {
    const list = $("#tc-list");
    const count = tables.length;
    $("#tc-summary").textContent = count ? `${plural(count, "table")} found` : "No tables found";
    if (!count) {
      list.innerHTML = `<div class="dt-empty">
        <div class="dt-empty-title">No tables on this page</div>
        <p class="dt-muted">Inspectr looks for HTML &lt;table&gt; elements and ARIA grids (role="grid", "table" or "treegrid"). Content that only looks like a table is a list: try the Web Scraper for that.</p>
        <label class="dt-check"><input type="checkbox" id="tc-hidden-empty" ${opts.hidden ? "checked" : ""}> Include hidden tables</label>
      </div>`;
      const cb = $("#tc-hidden-empty");
      cb.onchange = () => { opts.hidden = cb.checked; savePrefs(); scan(); };
      return;
    }
    list.innerHTML = tables.map((t, i) => `
      <button class="dt-item" role="option" data-i="${i}" aria-selected="${i === selected}" tabindex="${i === (selected < 0 ? 0 : selected) ? 0 : -1}">
        <span class="dt-item-title">${escapeHTML(t.label)}</span>
        <span class="dt-item-meta"><span>${t.rows} × ${t.cols}</span><span class="dt-badge">${t.kind === "table" ? "&lt;table&gt;" : "ARIA " + escapeHTML(t.el.getAttribute("role"))}</span>${t.visible ? "" : '<span class="dt-badge warn">hidden</span>'}</span>
      </button>`).join("");
    list.querySelectorAll(".dt-item").forEach((b) => {
      const i = +b.dataset.i;
      b.onclick = () => select(i);
      b.onmouseenter = () => outline(i);
      b.onmouseleave = () => outline(selected);
      b.onfocus = () => outline(i);
    });
  };

  const outline = (i) => {
    const t = tables[i];
    if (t && t.el.isConnected) showOutlines([{ el: t.el, label: String(i + 1) }], { color: "#5eead4", numbered: true });
    else hideOutlines();
  };

  const select = (i, { scroll = true, focus = false } = {}) => {
    selected = i;
    const t = tables[i];
    root.querySelectorAll(".dt-item").forEach((b) => {
      const on = +b.dataset.i === i;
      b.setAttribute("aria-selected", on);
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    });
    if (t && scroll) {
      t.el.scrollIntoView({ block: "center", behavior: "instant" });
    }
    outline(i);
    renderDetail();
  };

  const current = () => {
    const t = tables[selected];
    if (!t || !t.el.isConnected) return null;
    const res = tableRows(t, opts);
    let rows = res.rows;
    const header = opts.header === "auto" ? res.detectedHeader : !!opts.header;
    return { t, rows, header, numeric: res.numeric };
  };

  const fileBase = (t) => `${slug(document.title || location.hostname)}-${slug(t.label, "table")}`;

  const renderDetail = () => {
    const box = $("#tc-detail");
    const cur = current();
    if (!cur) {
      box.innerHTML = tables.length ? `<p class="dt-muted">Select a table to preview and export it. Use <span class="dt-kbd">↑</span> <span class="dt-kbd">↓</span> to move through the list.</p>` : "";
      return;
    }
    const { t, rows, header, numeric } = cur;
    const head = header && rows.length ? rows[0] : null;
    const body = (header ? rows.slice(1) : rows);
    const shown = body.slice(0, PREVIEW_ROWS);
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    box.innerHTML = `
      <div class="dt-section" aria-label="Selected table">
        <div class="dt-h"><span>${escapeHTML(t.label)}</span><span class="dt-count">${body.length} × ${width}</span></div>
        <div class="dt-table-wrap" tabindex="0" aria-label="Preview">
          <table class="dt-table">
            ${head ? `<thead><tr>${head.map((h) => `<th scope="col">${escapeHTML(h)}</th>`).join("")}</tr></thead>` : ""}
            <tbody>${shown.map((r) => `<tr>${r.map((c, i) => `<td class="${numeric[i] ? "num" : ""}" title="${escapeHTML(c)}">${escapeHTML(c)}</td>`).join("")}</tr>`).join("")}</tbody>
          </table>
        </div>
        ${body.length > PREVIEW_ROWS ? `<p class="dt-muted">Showing ${PREVIEW_ROWS} of ${body.length} rows. Exports include every row.</p>` : ""}
        <button class="dt-btn primary" id="tc-copy-sheets" title="Copies tab-separated cells plus an HTML table: paste straight into Google Sheets, Excel or Numbers">Copy for Sheets / Excel</button>
        <div class="dt-h" style="margin-top:2px">Download</div>
        <div class="dt-btns" role="group" aria-label="Download as">
          <button class="dt-btn" data-dl="csv">CSV</button>
          <button class="dt-btn" data-dl="xlsx">Excel</button>
          <button class="dt-btn" data-dl="json">JSON</button>
          <button class="dt-btn" data-dl="tsv">TSV</button>
          <button class="dt-btn" data-dl="md">Markdown</button>
          <button class="dt-btn" id="tc-locate" title="Scroll the page to this table">Locate</button>
        </div>
        <div class="dt-h" style="margin-top:2px">Copy as</div>
        <div class="dt-btns" role="group" aria-label="Copy as">
          <button class="dt-btn" data-copy="csv">CSV</button>
          <button class="dt-btn" data-copy="md">Markdown</button>
          <button class="dt-btn" data-copy="json">JSON</button>
        </div>
      </div>
      <div class="dt-section" aria-label="Options">
        <div class="dt-h">Options</div>
        <label class="dt-label">First row
          <select class="dt-select" id="tc-opt-header">
            <option value="true">Is the header</option>
            <option value="auto">Auto-detect (th cells)</option>
            <option value="false">Is data (no header)</option>
          </select>
        </label>
        <label class="dt-label">Links in cells
          <select class="dt-select" id="tc-opt-links">
            <option value="text">Text only</option>
            <option value="columns">Add a URL column</option>
            <option value="markdown">[text](url)</option>
          </select>
        </label>
        <label class="dt-label">Merged cells
          <select class="dt-select" id="tc-opt-merged">
            <option value="repeat">Repeat the value</option>
            <option value="blank">Leave blank</option>
          </select>
        </label>
        <label class="dt-check"><input type="checkbox" id="tc-opt-hidden"> Include hidden rows and tables</label>
        <label class="dt-check"><input type="checkbox" id="tc-opt-trim"> Collapse whitespace</label>
        <label class="dt-check"><input type="checkbox" id="tc-opt-safe"> Protect CSV/TSV from spreadsheet formulas (prefix =, +, -, @ with ')</label>
      </div>`;
    $("#tc-opt-header").value = String(opts.header);
    $("#tc-opt-links").value = opts.links;
    $("#tc-opt-merged").value = opts.merged;
    $("#tc-opt-hidden").checked = !!opts.hidden;
    $("#tc-opt-trim").checked = !!opts.trim;
    $("#tc-opt-safe").checked = !!opts.safe;
    const bindOpt = (id, key, parse) => {
      const el = $(id);
      el.onchange = () => {
        opts[key] = parse(el);
        savePrefs();
        if (key === "hidden") scan(); else renderDetail();
      };
    };
    bindOpt("#tc-opt-header", "header", (el) => (el.value === "auto" ? "auto" : el.value === "true"));
    bindOpt("#tc-opt-links", "links", (el) => el.value);
    bindOpt("#tc-opt-merged", "merged", (el) => el.value);
    bindOpt("#tc-opt-hidden", "hidden", (el) => el.checked);
    bindOpt("#tc-opt-trim", "trim", (el) => el.checked);
    bindOpt("#tc-opt-safe", "safe", (el) => el.checked);

    $("#tc-copy-sheets").onclick = () => {
      const c = current();
      if (!c) return;
      copyWithToast(toTSV(c.rows, { safe: opts.safe }), toHTMLTable(c.rows, c.header), `Copied ${plural(c.rows.length, "row")}: paste into your spreadsheet`);
    };
    root.querySelectorAll("[data-copy]").forEach((b) => {
      b.onclick = () => {
        const c = current();
        if (!c) return;
        const fmt = b.dataset.copy;
        const text = fmt === "csv" ? toCSV(c.rows, { safe: opts.safe }) : fmt === "md" ? toMarkdownTable(c.rows, c.header) : toJSON(c.rows, c.header);
        copyWithToast(text, null, `Copied as ${b.textContent.trim()}`);
      };
    });
    root.querySelectorAll("[data-dl]").forEach((b) => {
      b.onclick = () => {
        const c = current();
        if (!c) return;
        try {
          const f = buildExport(b.dataset.dl, c.rows, { header: c.header, safe: opts.safe, name: c.t.label });
          const name = `${fileBase(c.t)}.${f.ext}`;
          downloadBlob(f.data, name, f.mime);
          showToast(`Saved ${name}`);
        } catch (e) {
          showToast(`Export failed: ${e.message}`, "error");
        }
      };
    });
    $("#tc-locate").onclick = () => { const c = current(); if (c) { c.t.el.scrollIntoView({ block: "center", behavior: "smooth" }); outline(selected); } };
  };

  const savePrefs = () => storageSet(PREF_KEY, { ...opts });

  // Keyboard: arrows move through the list.
  $("#tc-root").addEventListener("keydown", (e) => {
    const item = e.target.closest && e.target.closest(".dt-item");
    if (!item || !tables.length) return;
    let i = +item.dataset.i;
    if (e.key === "ArrowDown") i = Math.min(tables.length - 1, i + 1);
    else if (e.key === "ArrowUp") i = Math.max(0, i - 1);
    else if (e.key === "Home") i = 0;
    else if (e.key === "End") i = tables.length - 1;
    else return;
    e.preventDefault();
    select(i, { focus: true });
  });

  $("#tc-rescan").onclick = () => { scan(); showToast(tables.length ? `${plural(tables.length, "table")} found` : "No tables found"); };
  $("#tc-pick").onclick = () => {
    const btn = $("#tc-pick");
    if (picker.active) { picker.stop(); btn.classList.remove("on"); btn.textContent = "Pick on page"; return; }
    btn.classList.add("on");
    btn.textContent = "Cancel pick";
    $("#tc-summary").textContent = "Click a table on the page (Esc cancels)";
    const owner = (el) => el.closest("table:not([role=presentation]):not([role=none]), [role=grid], [role=treegrid], [role=table]");
    picker.start({
      filter: (el) => owner(el) || el,
      label: (el) => (owner(el) === el ? "Capture this table" : "Not a table"),
      onPick(el) {
        btn.classList.remove("on");
        btn.textContent = "Pick on page";
        const tbl = owner(el);
        if (!tbl || tbl !== el) { renderList(); showToast("That is not a table", "error"); return; }
        let i = tables.findIndex((t) => t.el === tbl);
        if (i < 0) { scan(); i = tables.findIndex((t) => t.el === tbl); }
        renderList();
        if (i >= 0) select(i, { scroll: false });
      },
      onCancel() { btn.classList.remove("on"); btn.textContent = "Pick on page"; renderList(); },
    });
  };

  // Keep the outline glued to the table while the page scrolls.
  let raf = 0;
  const reflow = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; if (selected >= 0) outline(selected); });
  };
  trackListener(window, "scroll", reflow, true);
  trackListener(window, "resize", reflow);
  registerCleanup(() => { if (raf) cancelAnimationFrame(raf); hideOutlines(); });

  scan();
}
