// Save as PDF: tunes the page for printing (hide fixed bars, ads and other
// clutter, keep background colours, show link URLs, page size and margins,
// print only the main content or one element) and opens the browser's print
// dialog, where "Save as PDF" is the destination. Needs no extra permission.
//
// The page is only touched while printing or previewing: a print stylesheet
// and a few data attributes are added, and removed again afterwards.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { showOutlines, hideOutlines } from "../ui/multi-outline.js";
import { toolName } from "../core/tool-catalog.js";
import { trackListener, registerCleanup } from "../core/tool-manager.js";
import { escapeHTML } from "../utils.js";
import { styleTag, createPicker, storageGet, storageSet, describeEl, plural } from "./data/common.js";
import { findMainContent } from "./data/extract.js";

const ID = "save-pdf";
const PREF_KEY = "savePdfPrefs";
const STYLE_ID = "inspectr-print-css";
const MARK = "data-inspectr-pdf";
const PATH = "data-inspectr-pdf-path";
const TARGET = "data-inspectr-pdf-target";
const DEFAULTS = {
  mode: "page", hideFixed: true, hideClutter: true, hideNav: false, backgrounds: true,
  linkUrls: false, expandDetails: true, avoidBreaks: true, size: "auto", orientation: "auto", margins: "default",
};
const CLUTTER = /(^|[\s_-])(ad|ads|adv|advert|advertisement|adsbygoogle|sponsor|sponsored|promo|promoted|cookie|cookies|consent|gdpr|newsletter|subscribe|share|sharing|social|comments?|related|recommended|outbrain|taboola|popup|modal-backdrop)([\s_-]|$)/i;
const AD_FRAME = /doubleclick|googlesyndication|adservice|amazon-adsystem|adnxs|taboola|outbrain/i;

const isHud = (el) => state.hostEl && (el === state.hostEl || state.hostEl.contains(el));

// What printing would change, found fresh each time.
function analyse(o, target) {
  const hide = new Set();
  const flow = new Set();
  const body = document.body;
  if (!body) return { hide, flow };
  const mainEl = target || findMainContent();
  const bodyText = (body.innerText || "").length || 1;
  const protects = (el) => mainEl && (el === mainEl || el.contains(mainEl));
  const all = body.getElementsByTagName("*");
  const limit = Math.min(all.length, 25000);
  for (let i = 0; i < limit; i++) {
    const el = all[i];
    if (isHud(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none") continue;
    if (o.hideFixed && (cs.position === "fixed" || cs.position === "sticky")) {
      if (protects(el)) { flow.add(el); continue; }
      const big = (el.innerText || "").length > bodyText * 0.5;
      if (cs.position === "sticky" || big) flow.add(el); else hide.add(el);
      continue;
    }
    if (o.hideClutter && !protects(el)) {
      const ci = `${typeof el.className === "string" ? el.className : ""} ${el.id || ""}`;
      const isAdFrame = el.localName === "iframe" && AD_FRAME.test(el.getAttribute("src") || "");
      const isAdIns = el.localName === "ins" && /adsbygoogle/.test(ci);
      if (isAdFrame || isAdIns || (CLUTTER.test(ci) && (el.innerText || "").length < bodyText * 0.3)) { hide.add(el); continue; }
      const label = (el.getAttribute("aria-label") || "").toLowerCase();
      if (label === "advertisement" || label === "ad") { hide.add(el); continue; }
    }
    if (o.hideNav && !protects(el) && el.matches("nav, [role=navigation], footer, [role=contentinfo], body > header, header[role=banner], [role=banner]")) hide.add(el);
  }
  // Drop children of hidden elements (keeps counts honest).
  for (const el of Array.from(hide)) {
    for (let p = el.parentElement; p; p = p.parentElement) if (hide.has(p)) { hide.delete(el); break; }
  }
  return { hide, flow };
}

function buildCss(o, { screen }) {
  const rules = [];
  if (!screen) rules.push(`#super-webdev-hud-host { display: none !important; }`);
  rules.push(`[${MARK}~="hide"] { display: none !important; }`);
  rules.push(`[${MARK}~="flow"] { position: static !important; inset: auto !important; transform: none !important; }`);
  if (o.backgrounds) rules.push(`html, body, body * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }`);
  if (o.linkUrls) rules.push(`a[href^="http"]:not(:has(img))::after { content: " (" attr(href) ")"; font-size: 0.85em; font-weight: normal; word-break: break-all; color: #444; }`);
  if (o.avoidBreaks) {
    rules.push(`img, svg, video, figure, pre, blockquote, tr, li { break-inside: avoid; page-break-inside: avoid; }`);
    rules.push(`h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }`);
  }
  if (o.mode !== "page") {
    rules.push(`[${PATH}] > :not([${PATH}]):not([${TARGET}]):not(#super-webdev-hud-host) { display: none !important; }`);
    rules.push(`[${PATH}]:not(html):not(body) { margin: 0 !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; position: static !important; transform: none !important; width: auto !important; max-width: none !important; min-height: 0 !important; height: auto !important; overflow: visible !important; display: block !important; float: none !important; }`);
    rules.push(`body[${PATH}] { margin: 0 !important; padding: 0 !important; }`);
    rules.push(`[${TARGET}] { position: static !important; transform: none !important; margin: 0 auto !important; max-width: 100% !important; float: none !important; }`);
  }
  return rules.join("\n");
}

function pageRule(o) {
  const parts = [];
  if (o.size !== "auto") parts.push(o.size);
  if (o.orientation !== "auto") parts.push(o.orientation);
  const margin = { none: "0", narrow: "6mm", wide: "20mm" }[o.margins];
  if (!parts.length && !margin) return "";
  return `@page { ${parts.length ? `size: ${parts.join(" ")};` : ""} ${margin ? `margin: ${margin};` : ""} }`;
}

export async function setupSavePdf() {
  const saved = await storageGet(PREF_KEY, {});
  if (state.activeTool !== ID) return;
  const o = { ...DEFAULTS, ...(saved && typeof saved === "object" ? saved : {}) };
  if (o.mode === "element") o.mode = "page";
  let picked = null;
  let preview = false;
  let printing = false;
  let applied = null; // { marked: [el], opened: [details], style }
  let root = null;
  const picker = createPicker();

  const target = () => (o.mode === "element" ? (picked && picked.isConnected ? picked : null) : o.mode === "main" ? findMainContent() : null);

  const unapply = () => {
    if (!applied) return;
    applied.style.remove();
    for (const el of applied.marked) { el.removeAttribute(MARK); el.removeAttribute(PATH); el.removeAttribute(TARGET); }
    for (const d of applied.opened) d.open = false;
    applied = null;
  };

  const apply = () => {
    unapply();
    const t = target();
    const { hide, flow } = analyse(o, t);
    const marked = [];
    const mark = (el, attr, val) => { el.setAttribute(attr, val); marked.push(el); };
    hide.forEach((el) => mark(el, MARK, "hide"));
    flow.forEach((el) => mark(el, MARK, "flow"));
    if (o.mode !== "page" && t) {
      mark(t, TARGET, "");
      for (let p = t.parentElement; p; p = p.parentElement) mark(p, PATH, "");
    }
    const opened = [];
    if (o.expandDetails) document.querySelectorAll("details:not([open])").forEach((d) => { if (!isHud(d)) { d.open = true; opened.push(d); } });
    const style = document.createElement("style");
    style.id = STYLE_ID;
    const css = buildCss(o, { screen: false });
    style.textContent = `${pageRule(o)}\n@media print {\n${css}\n}\n${preview ? `@media screen {\n${buildCss(o, { screen: true })}\n}` : ""}`;
    (document.head || document.documentElement).appendChild(style);
    applied = { marked: Array.from(new Set(marked)), opened, style, hide: hide.size, flow: flow.size };
    return applied;
  };

  const summary = () => {
    const t = target();
    const { hide, flow } = analyse(o, t);
    const parts = [];
    if (o.mode === "element") parts.push(t ? `Printing only <strong>${escapeHTML(describeEl(t))}</strong>.` : "Pick the element to print.");
    else if (o.mode === "main") parts.push(t ? `Printing the main content (<strong>${escapeHTML(describeEl(t))}</strong>).` : "No main content found: the whole page prints.");
    if (hide.size) parts.push(`${plural(hide.size, "element")} hidden (fixed bars, ads, clutter${o.hideNav ? ", navigation" : ""}).`);
    if (flow.size) parts.push(`${plural(flow.size, "sticky element")} kept in the flow.`);
    if (!parts.length) parts.push("The page prints as it is, with your page settings.");
    return parts.join(" ");
  };

  const refresh = () => {
    if (!root) return;
    if (!printing) unapply();
    root.querySelector("#pdf-summary").innerHTML = summary();
    root.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === o.mode)));
    const pv = root.querySelector("#pdf-preview");
    pv.setAttribute("aria-pressed", String(preview));
    pv.classList.toggle("on", preview);
    pv.textContent = preview ? "Stop preview" : "Preview on page";
    root.querySelector("#pdf-print").disabled = o.mode === "element" && !target();
    if (preview) apply();
    storageSet(PREF_KEY, { ...o, mode: o.mode === "element" ? "page" : o.mode });
  };

  const html = `${styleTag()}
    <div class="dt" id="pdf-root">
      <div class="dt-seg" role="group" aria-label="What to print">
        <button data-mode="page">Whole page</button>
        <button data-mode="main">Main content</button>
        <button data-mode="element">Element</button>
      </div>
      <p class="dt-muted" id="pdf-summary" role="status" aria-live="polite"></p>
      <button class="dt-btn primary" id="pdf-print" title="Opens the print dialog: choose “Save as PDF” as the destination (Ctrl+P works too while this tool is open)">Save as PDF…</button>
      <button class="dt-btn" id="pdf-preview" aria-pressed="false">Preview on page</button>
      <section class="dt-section" aria-label="Clean up">
        <div class="dt-h">Clean up</div>
        <label class="dt-check"><input type="checkbox" data-opt="hideFixed"> Hide fixed headers, cookie bars and overlays (sticky ones stay in place)</label>
        <label class="dt-check"><input type="checkbox" data-opt="hideClutter"> Remove ads, share buttons, comments and newsletter boxes</label>
        <label class="dt-check"><input type="checkbox" data-opt="hideNav"> Hide navigation, site header and footer</label>
        <label class="dt-check"><input type="checkbox" data-opt="expandDetails"> Expand collapsed &lt;details&gt; sections</label>
      </section>
      <section class="dt-section" aria-label="Output">
        <div class="dt-h">Output</div>
        <label class="dt-check"><input type="checkbox" data-opt="backgrounds"> Print background colours and images</label>
        <label class="dt-check"><input type="checkbox" data-opt="linkUrls"> Write link URLs after links</label>
        <label class="dt-check"><input type="checkbox" data-opt="avoidBreaks"> Don't split images, code and quotes across pages</label>
        <div class="dt-btns two">
          <label class="dt-label">Paper<select class="dt-select" data-sel="size"><option value="auto">Default</option><option value="A4">A4</option><option value="letter">Letter</option><option value="legal">Legal</option><option value="A3">A3</option><option value="A5">A5</option></select></label>
          <label class="dt-label">Orientation<select class="dt-select" data-sel="orientation"><option value="auto">Default</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
          <label class="dt-label" style="grid-column:1 / -1">Margins<select class="dt-select" data-sel="margins"><option value="default">Default</option><option value="none">None</option><option value="narrow">Narrow</option><option value="wide">Wide</option></select></label>
        </div>
      </section>
    </div>`;

  openDrawer(toolName(ID), "Clean, print-ready PDFs", html, (slot) => { root = slot.querySelector("#pdf-root"); });
  if (!root) return;

  root.querySelectorAll("[data-opt]").forEach((cb) => {
    cb.checked = !!o[cb.dataset.opt];
    cb.onchange = () => { o[cb.dataset.opt] = cb.checked; refresh(); };
  });
  root.querySelectorAll("[data-sel]").forEach((sel) => {
    sel.value = o[sel.dataset.sel];
    sel.onchange = () => { o[sel.dataset.sel] = sel.value; refresh(); };
  });
  root.querySelectorAll("[data-mode]").forEach((b) => {
    b.onclick = () => {
      o.mode = b.dataset.mode;
      if (o.mode === "element") startPick(); else picker.stop();
      refresh();
    };
  });

  const startPick = () => {
    picked = null;
    picker.start({
      label: (el) => `Print ${describeEl(el)}`,
      onPick(el) {
        picked = el;
        refresh();
        showOutlines([{ el }], { color: "#5eead4" });
        setTimeout(hideOutlines, 1500);
      },
      onCancel() { if (!picked) { o.mode = "page"; refresh(); } },
    });
  };

  root.querySelector("#pdf-preview").onclick = () => {
    preview = !preview;
    refresh();
    if (preview) window.scrollTo(0, 0);
    showToast(preview ? "Previewing the print layout" : "Preview off", preview ? "ok" : "off");
  };

  const doPrint = () => {
    if (o.mode === "element" && !target()) { showToast("Pick an element first", "error"); return; }
    printing = true;
    apply();
    try {
      window.print();
    } finally {
      // print() blocks until the dialog closes in Chrome; tidy up afterwards.
      printing = false;
      if (!preview) unapply(); else apply();
    }
  };
  root.querySelector("#pdf-print").onclick = doPrint;

  // Ctrl+P while the tool is open gets the same treatment.
  trackListener(window, "beforeprint", () => { if (!printing && !preview) apply(); });
  trackListener(window, "afterprint", () => { if (!printing && !preview) unapply(); });

  registerCleanup(() => { preview = false; unapply(); hideOutlines(); });
  refresh();
}
