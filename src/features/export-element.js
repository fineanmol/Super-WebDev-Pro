import { state } from '../state.js';
import { openDrawer, closeDrawer } from '../ui/drawer.js';
import { ensureHUD } from '../ui/hud.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, updateInspectorTooltip, isHUDElement } from '../ui/highlight.js';
import { deactivateCurrentTool, trackListener } from '../core/tool-manager.js';
import { escapeHTML } from '../utils.js';
import { getSetting } from '../settings-store.js';

export   function setupExportElement() {
    const guideHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
          <span>📤</span> Code Exporter Active
        </div>
        <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
          Hover and click on any webpage layout segment to download its clean HTML/CSS source packages or open in CodePen.
        </p>
      </div>
      <div id="export-element-details" style="display: none; margin-top: 14px;"></div>
    `;

    openDrawer("Export Element", "Build standalone layouts code", guideHTML);

    trackListener(document, "mouseover", (e) => {
      if (!e.isTrusted || isHUDElement(e.target) || e.target === document.body || e.target === document.documentElement) return;
      const rect = e.target.getBoundingClientRect();
      showHighlight(rect, `Export: ${e.target.tagName.toLowerCase()}`, "var(--accent-emerald)");
    }, true);

    trackListener(document, "mouseout", (e) => {
      if (isHUDElement(e.target)) return;
      hideHighlight();
    }, true);

    trackListener(document, "click", (e) => {
      // Ignore synthetic clicks (e.g. our own download link) and the HUD.
      if (!e.isTrusted || isHUDElement(e.target)) return;
      if (e.target === document.documentElement) return;
      e.preventDefault();
      e.stopPropagation();

      renderExportDetailsInDrawer(e.target);
    }, true);
  }


// Root element: the full layout set. Children: only what differs from the
// inherited / initial value, so the snippet stays readable.
const ROOT_PROPS = [
  "background-color", "background-image", "color", "font-family", "font-size", "font-weight", "line-height",
  "text-align", "padding", "margin", "border", "border-radius", "box-shadow",
  "width", "height", "display", "flex-direction", "flex-wrap", "justify-content", "align-items", "gap",
  "grid-template-columns", "grid-template-rows"
];
const INHERITED_PROPS = ["color", "font-family", "font-size", "font-weight", "line-height", "text-align", "letter-spacing", "text-transform"];
const BOX_PROPS = {
  "background-color": (v) => v !== "rgba(0, 0, 0, 0)" && v !== "transparent",
  "background-image": (v) => v !== "none",
  "padding": (v) => v !== "0px",
  "margin": (v) => v !== "0px",
  "border": (v) => !/^0px|none/.test(v),
  "border-radius": (v) => v !== "0px",
  "box-shadow": (v) => v !== "none",
  "display": (v) => /flex|grid|none|inline-block/.test(v),
  "flex-direction": (v) => v !== "row",
  "justify-content": (v) => v !== "normal",
  "align-items": (v) => v !== "normal",
  "gap": (v) => v !== "normal",
  "grid-template-columns": (v) => v !== "none",
  "text-decoration-line": (v) => v !== "none"
};

function declarations(el, parentComputed, isRoot) {
  const cs = window.getComputedStyle(el);
  const out = [];
  if (isRoot) {
    for (const p of ROOT_PROPS) {
      const v = cs.getPropertyValue(p);
      if (v && !(p === "background-image" && v === "none") && !(p === "gap" && v === "normal") && !(p.startsWith("grid-") && v === "none")) out.push([p, v]);
    }
    return out;
  }
  for (const p of INHERITED_PROPS) {
    const v = cs.getPropertyValue(p);
    if (v && (!parentComputed || parentComputed.getPropertyValue(p) !== v)) out.push([p, v]);
  }
  for (const [p, keep] of Object.entries(BOX_PROPS)) {
    const v = cs.getPropertyValue(p);
    if (v && keep(v)) out.push([p, v]);
  }
  return out;
}

// Builds the exported markup and CSS from a DOM clone of the element.
export function buildExport(element) {
  const tag = element.tagName.toLowerCase();
  const inline = !!getSetting("exportInlineCSS");
  const clone = element.cloneNode(true);
  // Never export scripts or inline event handlers.
  clone.querySelectorAll("script").forEach(n => n.remove());
  [clone, ...clone.querySelectorAll("*")].forEach(n => {
    for (const attr of Array.from(n.attributes)) {
      if (/^on/i.test(attr.name)) n.removeAttribute(attr.name);
    }
  });

  let cssText = `/* Exported style rules for <${tag}> */\n.exported-element {\n`;
  for (const [p, v] of declarations(element, null, true)) cssText += `  ${p}: ${v};\n`;
  cssText += `}\n`;

  if (inline) {
    // Walk original and clone in parallel (same tree order) and inline each
    // child's own styles so nested text colours, spacing etc. survive.
    const origAll = Array.from(element.querySelectorAll("*")).filter(n => n.tagName.toLowerCase() !== "script");
    const cloneAll = Array.from(clone.querySelectorAll("*"));
    origAll.forEach((orig, i) => {
      const c = cloneAll[i];
      if (!c) return;
      const decls = declarations(orig, orig.parentElement ? window.getComputedStyle(orig.parentElement) : null, false);
      c.removeAttribute("style");
      if (decls.length) c.setAttribute("style", decls.map(([p, v]) => `${p}: ${v}`).join("; "));
    });
  }

  clone.removeAttribute("style");
  clone.setAttribute("class", "exported-element");
  return { tag, html: clone.outerHTML, css: cssText };
}

export   function renderExportDetailsInDrawer(element) {
    const detailsSlot = state.shadowRoot.getElementById("export-element-details");
    if (!detailsSlot) return;

    detailsSlot.style.display = "block";

    const { tag, html: htmlClean, css: cssText } = buildExport(element);

    detailsSlot.innerHTML = `
      <div style="font-size:12px; color:var(--text-secondary); margin-bottom:12px; border-top: 1px solid rgba(255,255,255,0.06); padding-top:12px;">Export &lt;${escapeHTML(tag)}&gt; snippet:</div>
      <div style="display:flex; flex-direction:column; gap:12px;">
        <button id="export-dl-btn" class="hud-btn primary" style="justify-content:center; padding:10px;">💾 Download HTML/CSS</button>
        <button id="export-copy-btn" class="hud-btn" style="justify-content:center; padding:10px;">📋 Copy HTML</button>
        <button id="export-cp-btn" class="hud-btn" style="justify-content:center; padding:10px; background:#000; border-color:#222;">🚀 Open in CodePen</button>
      </div>
      <div style="margin-top:16px;">
        <span style="font-size:12px; color:var(--text-secondary); display:block; margin-bottom:6px;">Clean HTML:</span>
        <textarea aria-label="Exported HTML" style="width:100%; height:100px; font-size:12px; font-family:monospace; background:rgba(0,0,0,0.2); border:1px solid rgba(255,255,255,0.06); border-radius:6px; color:#c8c8d0; padding:6px; resize:none;" readonly></textarea>
      </div>
    `;
    // Set as a value, never parsed as markup.
    detailsSlot.querySelector("textarea").value = htmlClean;

    detailsSlot.querySelector("#export-dl-btn").onclick = () => {
      const fullHTML = `<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <title>Exported ${tag}</title>\n  <style>\n    body { background: #ffffff; display:flex; justify-content:center; align-items:center; min-height:100vh; margin:0; }\n    ${cssText}\n  </style>\n</head>\n<body>\n  ${htmlClean}\n</body>\n</html>`;
      const blob = new Blob([fullHTML], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      // A detached link: its click never reaches the page or our own listeners.
      const a = document.createElement("a");
      a.href = url;
      a.download = `exported-${tag}.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast("Downloaded standalone HTML");
    };

    detailsSlot.querySelector("#export-copy-btn").onclick = () => {
      navigator.clipboard.writeText(htmlClean).then(
        () => showToast("HTML copied to clipboard"),
        () => showToast("Clipboard access was blocked on this page")
      );
    };

    detailsSlot.querySelector("#export-cp-btn").onclick = () => {
      const payload = {
        title: `Exported <${tag}>`,
        html: htmlClean,
        css: cssText,
        editors: "110"
      };
      const form = document.createElement("form");
      form.method = "POST";
      form.action = "https://codepen.io/pen/define";
      form.target = "_blank";

      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "data";
      input.value = JSON.stringify(payload);

      form.appendChild(input);
      (document.body || document.documentElement).appendChild(form);
      form.submit();
      form.remove();
      showToast("Opening CodePen…");
    };
  }
