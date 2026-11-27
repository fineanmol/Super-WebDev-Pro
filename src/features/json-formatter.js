// JSON Formatter: paste, load a file or take the current page's raw JSON;
// format / minify / validate (with line and column), sort keys, explore a
// collapsible tree (click a key to copy its JSONPath), and convert to CSV or
// YAML. Everything runs locally in the drawer.
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import {
  DEV_CSS, el, copy, downloadText, pickTextFile, fmtBytes, byteLength, widenDrawer, isolateKeys,
  codeTextarea, tabStrip, parseJSON, sortKeysDeep, renderJsonTree, toCSV, toYAML,
} from "./dev/ui.js";

const ID = "json-formatter";
const MAX_TREE_BYTES = 8 * 1024 * 1024;

// The page itself is raw JSON when Chrome shows it as text (application/json,
// text/plain) or the body is a lone <pre> that parses.
function pageJsonText() {
  const ct = (document.contentType || "").toLowerCase();
  const body = document.body;
  if (!body) return null;
  const isText = /json|text\/plain/.test(ct);
  // Chrome shows raw JSON as a <pre> (newer versions add a pretty-print
  // control beside it).
  const pre = isText ? body.querySelector(":scope > pre") : (body.children.length === 1 && body.firstElementChild.tagName === "PRE" ? body.firstElementChild : null);
  const raw = pre ? pre.textContent : (isText ? body.innerText : null);
  if (!raw || !raw.trim()) return null;
  const t = raw.trim();
  if (!/^[[{"\-\d]|^(true|false|null)$/.test(t)) return null;
  return parseJSON(t).ok || /json/.test(ct) ? t : null;
}

function countNodes(v, budget = { n: 0 }) {
  if (budget.n > 1e6) return budget.n;
  budget.n++;
  if (v && typeof v === "object") for (const x of Array.isArray(v) ? v : Object.values(v)) countNodes(x, budget);
  return budget.n;
}

export function setupJsonFormatter() {
  const pageText = pageJsonText();
  openDrawer(toolName(ID), pageText ? "This page is JSON" : "Format, validate and explore JSON", `${DEV_CSS}<div class="dv" id="jf-root"></div>`, (slot) => {
    widenDrawer(480);
    isolateKeys(slot);
    build(slot.querySelector("#jf-root"), pageText);
  });
}

function build(root, pageText) {
  let indent = "2";
  let sortKeys = false;
  let view = "tree";
  let parsed = null; // { ok, value } of the current input
  let tree = null;

  const input = el("textarea", {
    class: "dv-textarea", id: "jf-input", rows: "9", "aria-label": "JSON input",
    placeholder: '{"paste": "JSON here", "or": ["load a file", "use this page"]}',
    style: "min-height:150px;max-height:40vh",
  });
  codeTextarea(input);

  const status = el("div", { class: "dv-status", id: "jf-status", role: "status", "aria-live": "polite" });
  const out = el("div", { id: "jf-output" });

  const indentSel = el("select", { class: "dv-select", id: "jf-indent", "aria-label": "Indentation" },
    el("option", { value: "2", text: "2 spaces" }), el("option", { value: "4", text: "4 spaces" }), el("option", { value: "tab", text: "Tabs" }));
  indentSel.addEventListener("change", () => { indent = indentSel.value; });

  const sortBox = el("input", { type: "checkbox", id: "jf-sort" });
  sortBox.addEventListener("change", () => { sortKeys = sortBox.checked; validate(); renderView(); });

  const ind = () => (indent === "tab" ? "\t" : Number(indent));
  const current = () => (sortKeys && parsed && parsed.ok ? sortKeysDeep(parsed.value) : parsed && parsed.value);

  function validate() {
    const text = input.value;
    status.className = "dv-status";
    input.classList.remove("invalid");
    if (!text.trim()) {
      parsed = null;
      status.textContent = "";
      return false;
    }
    parsed = parseJSON(text);
    if (parsed.ok) {
      const v = parsed.value;
      const kind = Array.isArray(v) ? `array of ${v.length}` : v && typeof v === "object" ? `object with ${Object.keys(v).length} keys` : typeof v;
      status.className = "dv-status ok";
      status.textContent = `Valid JSON · ${kind} · ${countNodes(v).toLocaleString()} values · ${fmtBytes(byteLength(text))}`;
      return true;
    }
    input.classList.add("invalid");
    status.className = "dv-status err";
    status.textContent = `Line ${parsed.line}, column ${parsed.col}: ${parsed.error}\n${parsed.snippet}\n${parsed.caret}`;
    return false;
  }

  function selectError() {
    if (!parsed || parsed.ok || parsed.pos == null) return;
    input.focus();
    const p = Math.min(parsed.pos, input.value.length);
    input.setSelectionRange(p, Math.min(p + 1, input.value.length));
  }

  function format() {
    if (!validate()) { selectError(); return; }
    input.value = JSON.stringify(current(), null, ind());
    validate();
    renderView();
  }
  function minify() {
    if (!validate()) { selectError(); return; }
    input.value = JSON.stringify(current());
    validate();
    renderView();
  }

  const filter = el("input", { class: "dv-input dv-grow", id: "jf-filter", type: "search", placeholder: "Filter keys and values", "aria-label": "Filter the tree" });
  let filterTimer = 0;
  filter.addEventListener("input", () => { clearTimeout(filterTimer); filterTimer = setTimeout(renderView, 160); });

  function renderView() {
    out.textContent = "";
    tree = null;
    if (!parsed) {
      out.append(el("div", { class: "dv-empty", text: "Paste JSON above, load a .json file, or open this tool on a page that shows raw JSON and press “Use this page”." }));
      return;
    }
    if (!parsed.ok) {
      out.append(el("div", { class: "dv-empty", text: "Fix the error above to see the tree and conversions." }));
      return;
    }
    const v = current();
    if (view === "tree") {
      if (byteLength(input.value) > MAX_TREE_BYTES) {
        out.append(el("div", { class: "dv-empty", text: "This JSON is too large to draw as a tree. Use Format, CSV or YAML." }));
        return;
      }
      const box = el("div", { id: "jf-tree" });
      out.append(
        el("div", { class: "dv-row", style: "margin-bottom:6px" },
          filter,
          el("button", { type: "button", class: "dv-btn small", id: "jf-expand", text: "Expand all", onclick: () => tree && tree.expandAll() }),
          el("button", { type: "button", class: "dv-btn small", id: "jf-collapse", text: "Collapse", onclick: () => tree && tree.collapseAll() })),
        el("div", { class: "dv-muted", style: "margin-bottom:6px", text: "Click a key to copy its JSONPath." }),
        box);
      tree = renderJsonTree(box, v, { expandDepth: 2, filter: filter.value });
    } else {
      const text = view === "csv" ? toCSV(v) : toYAML(v);
      const ext = view === "csv" ? "csv" : "yaml";
      out.append(
        el("div", { class: "dv-row", style: "margin-bottom:6px" },
          el("span", { class: "dv-label dv-grow", text: view === "csv" ? "CSV (nested keys flattened with dots)" : "YAML" }),
          el("button", { type: "button", class: "dv-btn small", id: `jf-copy-${ext}`, text: "Copy", onclick: () => copy(text, `${ext.toUpperCase()} copied`) }),
          el("button", { type: "button", class: "dv-btn small", id: `jf-save-${ext}`, text: "Save", onclick: () => downloadText(`data.${ext}`, text, ext === "csv" ? "text/csv" : "text/yaml") })),
        el("pre", { class: "dv-pre", id: `jf-${ext}`, text }));
    }
  }

  const views = tabStrip([{ id: "tree", label: "Tree" }, { id: "csv", label: "CSV" }, { id: "yaml", label: "YAML" }], view, (id) => { view = id; renderView(); }, "Output view");

  const pageBtn = el("button", {
    type: "button", class: "dv-btn", id: "jf-use-page", text: "Use this page",
    title: pageText ? "Load the JSON this page shows" : "This page isn't raw JSON",
    disabled: !pageText,
    onclick: () => { input.value = pageText; format(); },
  });
  const loadBtn = el("button", {
    type: "button", class: "dv-btn", id: "jf-load", text: "Open file…",
    onclick: async () => {
      const text = await pickTextFile(".json,application/json,text/plain");
      if (text == null) return;
      input.value = text;
      validate();
      renderView();
    },
  });
  const pasteBtn = el("button", {
    type: "button", class: "dv-btn", id: "jf-paste", text: "Paste",
    onclick: async () => {
      try {
        input.value = await navigator.clipboard.readText();
        validate();
        renderView();
      } catch (e) {
        input.focus();
        status.className = "dv-status warn";
        status.textContent = "The page blocked clipboard reading. Press Ctrl+V in the box instead.";
      }
    },
  });
  const clearBtn = el("button", { type: "button", class: "dv-icon-btn", id: "jf-clear", text: "Clear", onclick: () => { input.value = ""; validate(); renderView(); input.focus(); } });

  root.append(
    el("div", { class: "dv-row" }, pageBtn, pasteBtn, loadBtn, el("span", { class: "dv-grow" }), clearBtn),
    input,
    el("div", { class: "dv-row" },
      el("button", { type: "button", class: "dv-btn primary", id: "jf-format", text: "Format", title: "Ctrl+Enter", onclick: format }),
      el("button", { type: "button", class: "dv-btn", id: "jf-minify", text: "Minify", title: "Ctrl+Shift+Enter", onclick: minify }),
      el("button", { type: "button", class: "dv-btn", id: "jf-validate", text: "Validate", onclick: () => { if (!validate()) selectError(); renderView(); } }),
      indentSel,
      el("label", { class: "dv-check", for: "jf-sort" }, sortBox, "Sort keys")),
    el("div", { class: "dv-row" },
      el("button", { type: "button", class: "dv-btn small", id: "jf-copy", text: "Copy JSON", onclick: () => { if (validate()) copy(JSON.stringify(current(), null, ind()), "JSON copied"); else selectError(); } }),
      el("button", { type: "button", class: "dv-btn small", id: "jf-save", text: "Save .json", onclick: () => { if (validate()) downloadText("data.json", JSON.stringify(current(), null, ind())); else selectError(); } }),
      el("span", { class: "dv-muted" }, el("span", { class: "dv-kbd", text: "Ctrl+Enter" }), " format")),
    status,
    views,
    out,
  );

  let inputTimer = 0;
  input.addEventListener("input", () => {
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => { validate(); renderView(); }, 250);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      if (e.shiftKey) minify(); else format();
    }
  });

  if (pageText) { input.value = pageText; format(); }
  else { validate(); renderView(); }
  input.focus();
}
