import { state } from '../state.js';
import { openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, isHUDElement } from '../ui/highlight.js';
import { showOutlines, hideOutlines } from '../ui/multi-outline.js';
import { trackListener, registerCleanup } from '../core/tool-manager.js';
import { escapeHTML, parseColor, contrastRatio, blendOver, formatElementSelector, runInIdleChunks, copyText } from '../utils.js';

// Automated accessibility checks (a WCAG subset). Each check yields a list
// of { el, message, severity } where severity is "error", "warning" or
// "review". Every finding can be located and highlighted on the page.

const MAX_ITEMS = 200;

// Hidden from everyone: not rendered, invisible, aria-hidden or zero-size.
function isHidden(el) {
  if (!el || isHUDElement(el)) return true;
  if (el.closest("[hidden], [aria-hidden='true']")) return true;
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return true;
  if (cs.display === "contents") return false;
  const r = el.getBoundingClientRect();
  return r.width === 0 && r.height === 0;
}

const textOf = (el) => (el ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "");

// Accessible name (simplified accname): aria-labelledby, aria-label, own
// text, title, or the alt of an image / title of an svg inside.
export function accessibleName(el) {
  const labelledby = el.getAttribute("aria-labelledby");
  if (labelledby) {
    const txt = labelledby.split(/\s+/).map((id) => textOf(document.getElementById(id))).join(" ").trim();
    if (txt) return txt;
  }
  const aria = (el.getAttribute("aria-label") || "").trim();
  if (aria) return aria;
  if (el.tagName === "INPUT") {
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (["button", "submit", "reset"].includes(type)) return (el.value || "").trim() || (type === "submit" ? "Submit" : type === "reset" ? "Reset" : "");
    if (type === "image") return (el.getAttribute("alt") || "").trim();
  }
  const own = textOf(el);
  if (own) return own;
  const title = (el.getAttribute("title") || "").trim();
  if (title) return title;
  const imgAlt = Array.from(el.querySelectorAll("img[alt]")).map((i) => i.alt).join(" ").trim();
  if (imgAlt) return imgAlt;
  return Array.from(el.querySelectorAll("svg title")).map((t) => t.textContent).join(" ").trim();
}

function hasLabel(inp) {
  if (inp.closest("label")) return textOf(inp.closest("label")).length > 0 || !!inp.closest("label").querySelector("img[alt]");
  if (inp.id && document.querySelector(`label[for="${CSS.escape(inp.id)}"]`)) return true;
  if ((inp.getAttribute("aria-label") || "").trim()) return true;
  const lb = inp.getAttribute("aria-labelledby");
  if (lb && lb.split(/\s+/).some((id) => textOf(document.getElementById(id)))) return true;
  return !!(inp.getAttribute("title") || "").trim();
}

// Effective background behind an element. Returns { color } or
// { review: true } when an image or gradient makes it unknowable.
function backgroundOf(el) {
  const layers = [];
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (cs.backgroundImage && cs.backgroundImage !== "none") return { review: true };
    const c = parseColor(cs.backgroundColor);
    if (c && c.a > 0) {
      layers.push(c);
      if (c.a >= 1) break;
    }
  }
  let bg = { r: 255, g: 255, b: 255, a: 1 };
  for (let i = layers.length - 1; i >= 0; i--) bg = blendOver(layers[i], bg);
  return { color: bg };
}

// Contrast check, run in idle chunks over every element with its own text.
function contrastScan(signal, onProgress) {
  const items = [];
  const root = document.body || document.documentElement;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const seen = new Set();
  let checked = 0;
  return runInIdleChunks(() => {
    const t0 = performance.now();
    while (performance.now() - t0 < 12) {
      if (!walker.nextNode()) return true;
      const el = walker.currentNode.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (el.closest("script, style, noscript, template, option") || isHUDElement(el) || isHidden(el)) continue;
      checked++;
      const cs = getComputedStyle(el);
      const fg = parseColor(cs.color);
      if (!fg || fg.a === 0) continue;
      const size = parseFloat(cs.fontSize) || 16;
      const bold = parseInt(cs.fontWeight, 10) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      const required = large ? 3 : 4.5;
      const bg = backgroundOf(el);
      if (bg.review) {
        items.push({ el, severity: "review", message: `Text over a background image or gradient: check contrast manually (needs ${required}:1)` });
        continue;
      }
      const ratio = contrastRatio(fg.a < 1 ? blendOver(fg, bg.color) : fg, bg.color);
      if (ratio < required) {
        items.push({ el, severity: "error", ratio, required, message: `Contrast ${(Math.floor(ratio * 100) / 100).toFixed(2)}:1 (needs ${required}:1${large ? ", large text" : ""})` });
      }
    }
    if (onProgress) onProgress(checked);
    return false;
  }, { signal }).then(() => ({ items, checked }));
}

// All synchronous checks. Each returns { id, title, icon, desc, items, passText }.
function runChecks() {
  const visible = (sel) => Array.from(document.querySelectorAll(sel)).filter((el) => !isHidden(el));
  const checks = [];

  // Images
  const images = visible("img");
  const missingAlt = images.filter((img) => !img.hasAttribute("alt") && !/^(presentation|none)$/.test(img.getAttribute("role") || ""));
  checks.push({
    id: "img-alt", icon: "🖼️", title: "Images without alt text",
    desc: `Found ${missingAlt.length} image(s) lacking an alt attribute. Use alt="" for purely decorative images.`,
    items: missingAlt.map((el) => ({ el, severity: "error", message: `No alt · ${fileOf(el)}` })),
  });

  // Buttons
  const buttons = visible("button, [role='button'], input[type='button'], input[type='submit'], input[type='reset'], input[type='image']");
  const unnamedButtons = buttons.filter((b) => !accessibleName(b));
  checks.push({
    id: "button-name", icon: "🎛️", title: "Buttons without an accessible name",
    desc: `Found ${unnamedButtons.length} button(s) lacking text or aria-labels, so screen readers announce just "button".`,
    items: unnamedButtons.map((el) => ({ el, severity: "error", message: "Button has no text, aria-label, aria-labelledby or title" })),
  });

  // Links
  const links = visible("a[href]");
  const emptyLinks = links.filter((a) => !accessibleName(a) && a.getAttribute("role") !== "button");
  checks.push({
    id: "link-name", icon: "🔗", title: "Empty links",
    desc: `Found ${emptyLinks.length} link(s) with an href but no accessible name.`,
    items: emptyLinks.map((el) => ({ el, severity: "error", message: `Link has no name · ${(el.getAttribute("href") || "").slice(0, 60)}` })),
  });

  // Form controls
  const inputs = visible("input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']):not([type='image']), select, textarea");
  const unlabeled = inputs.filter((i) => !hasLabel(i));
  checks.push({
    id: "label", icon: "✍️", title: "Form controls without a label",
    desc: `Found ${unlabeled.length} input field(s) without a matching label or ARIA label. A placeholder is not a label.`,
    items: unlabeled.map((el) => ({ el, severity: "error", message: `Unlabelled ${el.tagName.toLowerCase()}${el.placeholder ? ` (placeholder "${el.placeholder.slice(0, 30)}")` : ""}` })),
  });

  // Headings
  const headings = visible("h1, h2, h3, h4, h5, h6, [role='heading'][aria-level]");
  const level = (h) => (/^H[1-6]$/.test(h.tagName) ? +h.tagName[1] : parseInt(h.getAttribute("aria-level"), 10) || 2);
  const headingItems = [];
  const h1s = headings.filter((h) => level(h) === 1);
  if (h1s.length === 0) headingItems.push({ el: document.body || document.documentElement, severity: "warning", message: "Page has no <h1>" });
  if (h1s.length > 1) h1s.slice(1).forEach((h) => headingItems.push({ el: h, severity: "warning", message: `Multiple <h1> elements (${h1s.length})` }));
  let prev = 0;
  for (const h of headings) {
    const l = level(h);
    if (prev && l > prev + 1) headingItems.push({ el: h, severity: "warning", message: `Heading level skips from h${prev} to h${l}` });
    prev = l;
  }
  checks.push({ id: "headings", icon: "📑", title: "Heading structure", desc: `${headings.length} headings, ${h1s.length} h1.`, items: headingItems });

  // Document language
  const lang = (document.documentElement.getAttribute("lang") || "").trim();
  checks.push({
    id: "lang", icon: "🌐", title: "Page language",
    desc: lang ? `html lang="${lang}"` : "The <html> element has no lang attribute.",
    items: lang ? [] : [{ el: document.documentElement, severity: "error", message: "Missing html[lang]" }],
  });

  // Duplicate ids
  const ids = new Map();
  for (const el of document.querySelectorAll("[id]")) {
    if (isHUDElement(el)) continue;
    const id = el.id;
    if (!id) continue;
    if (!ids.has(id)) ids.set(id, []);
    ids.get(id).push(el);
  }
  const dupItems = [];
  for (const [id, els] of ids) if (els.length > 1) els.slice(1).forEach((el) => dupItems.push({ el, severity: "warning", message: `Duplicate id "${id}" (${els.length}×)` }));
  checks.push({ id: "duplicate-id", icon: "🆔", title: "Duplicate ids", desc: "Duplicate ids break label and aria references.", items: dupItems });

  // Positive tabindex
  const posTab = visible("[tabindex]").filter((el) => parseInt(el.getAttribute("tabindex"), 10) > 0);
  checks.push({
    id: "tabindex", icon: "⇥", title: "Positive tabindex", desc: "tabindex above 0 changes the natural keyboard order.",
    items: posTab.map((el) => ({ el, severity: "warning", message: `tabindex="${el.getAttribute("tabindex")}"` })),
  });

  // Iframes
  const frames = visible("iframe").filter((f) => !(f.getAttribute("title") || "").trim() && !(f.getAttribute("aria-label") || "").trim());
  checks.push({
    id: "frame-title", icon: "🪟", title: "Iframes without a title", desc: "Frames need a title that describes their content.",
    items: frames.map((el) => ({ el, severity: "error", message: "iframe has no title" })),
  });

  // Main landmark
  const hasMain = !!document.querySelector("main, [role='main']");
  checks.push({
    id: "main", icon: "🧭", title: "Main landmark", desc: hasMain ? "A main landmark is present." : "No <main> or role=main landmark.",
    items: hasMain ? [] : [{ el: document.body || document.documentElement, severity: "warning", message: "Page has no main landmark" }],
  });

  // Viewport zoom
  const vp = document.querySelector("meta[name='viewport']");
  const vpItems = [];
  if (vp) {
    const content = (vp.getAttribute("content") || "").toLowerCase();
    if (/user-scalable\s*=\s*(no|0)/.test(content)) vpItems.push({ el: vp, severity: "error", message: "user-scalable=no blocks zooming" });
    const m = /maximum-scale\s*=\s*([\d.]+)/.exec(content);
    if (m && parseFloat(m[1]) < 2) vpItems.push({ el: vp, severity: "error", message: `maximum-scale=${m[1]} limits zooming` });
  }
  checks.push({ id: "viewport", icon: "🔍", title: "Zoom allowed", desc: "The viewport must allow zooming to at least 200%.", items: vpItems });

  return checks;
}

function fileOf(img) {
  const src = img.getAttribute("src") || "";
  if (src.startsWith("data:")) return "inline data: image";
  return src.split("/").pop().split("?")[0] || "image";
}

export function setupA11yAudit() {
  const abort = new AbortController();
  let badgesOn = false;
  let checks = runChecks();
  let contrast = null;
  const flat = [];

  registerCleanup(() => { abort.abort(); hideOutlines(); });

  const sevBadge = (sev) => `<span class="sdp-badge ${sev === "error" ? "fail" : "warn"}">${sev === "review" ? "review" : sev}</span>`;

  const sectionHTML = (c, startIdx) => {
    const errors = c.items.filter((i) => i.severity === "error").length;
    const shown = c.items.slice(0, MAX_ITEMS);
    const status = c.items.length === 0
      ? '<span class="sdp-badge pass">✓ pass</span>'
      : `<span class="sdp-badge ${errors ? "fail" : "warn"}">${c.items.length}</span>`;
    return `
      <details class="sdp-section" data-check="${c.id}" ${c.items.length && c.id !== "contrast-review" ? "open" : ""}>
        <summary><span>${c.icon}</span><span style="flex:1;">${escapeHTML(c.title)}</span>${status}</summary>
        <div class="sdp-section-body">
          <div class="audit-card-desc" style="margin-bottom:6px;">${escapeHTML(c.desc)}</div>
          ${shown.map((item, i) => `
            <div class="sdp-list-row a11y-item" data-idx="${startIdx + i}" tabindex="0" role="button" title="Click to scroll to this element">
              <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                <span class="sdp-badge" style="margin-right:4px;">${startIdx + i + 1}</span><span class="sdp-mono">${escapeHTML(formatElementSelector(item.el))}</span>
                <span style="color:var(--text-secondary);"> · ${escapeHTML(item.message)}</span>
              </span>
              ${sevBadge(item.severity)}
            </div>`).join("")}
          ${c.items.length > MAX_ITEMS ? `<div class="sdp-muted">Showing first ${MAX_ITEMS} of ${c.items.length}.</div>` : ""}
        </div>
      </details>`;
  };

  const allChecks = () => {
    const list = checks.slice();
    if (contrast) {
      const fails = contrast.items.filter((i) => i.severity === "error");
      const review = contrast.items.filter((i) => i.severity === "review");
      list.unshift({
        id: "contrast", icon: "🌓", title: "Color contrast (WCAG AA)",
        desc: `Found ${fails.length} text element(s) below the minimum contrast ratio (4.5:1, or 3:1 for large text). ${contrast.checked} text elements checked.`,
        items: fails,
      });
      list.splice(1, 0, {
        id: "contrast-review", icon: "👁️", title: "Contrast: needs manual review",
        desc: "Text over a background image or gradient cannot be checked automatically.",
        items: review,
      });
    }
    return list;
  };

  const markdown = () => {
    const lines = [`# Accessibility report: ${document.title || location.href}`, "", `URL: ${location.href}`, ""];
    for (const c of allChecks()) {
      lines.push(`## ${c.title} (${c.items.length ? c.items.length + " issue(s)" : "pass"})`);
      for (const item of c.items.slice(0, MAX_ITEMS)) lines.push(`- [${item.severity}] \`${formatElementSelector(item.el)}\`: ${item.message}`);
      lines.push("");
    }
    lines.push("_Automated subset of WCAG 2.1 checks; not a substitute for a full manual review._");
    return lines.join("\n");
  };

  const drawBadges = () => {
    if (!badgesOn) { hideOutlines(); return; }
    showOutlines(flat.map((it, i) => ({ el: it.el, label: i + 1, color: it.severity === "error" ? "#e11d48" : "#ca8a04" })), { numbered: true });
  };

  const render = () => {
    const list = allChecks();
    flat.length = 0;
    let errors = 0, warnings = 0, passes = 0;
    let body = "";
    for (const c of list) {
      if (!c.items.length) passes++;
      for (const it of c.items) { if (it.severity === "error") errors++; else warnings++; }
      body += sectionHTML(c, flat.length);
      flat.push(...c.items.slice(0, MAX_ITEMS));
    }
    const html = `
      <div class="audit-card ${errors === 0 ? "audit-success" : "audit-warning"}">
        <div class="audit-card-title">♿ Audit Status</div>
        <div class="audit-card-desc">
          Found <b>${errors + warnings}</b> accessibility issues on this webpage.
        </div>
        <div class="sdp-row" style="margin-top:8px;" id="a11y-score">
          <span class="sdp-badge fail">${errors} errors</span>
          <span class="sdp-badge warn">${warnings} warnings</span>
          <span class="sdp-badge pass">${passes} checks passed</span>
        </div>
        <div id="a11y-progress" class="sdp-muted" style="margin-top:6px;">${contrast ? "" : "Checking colour contrast…"}</div>
        <div class="sdp-row" style="margin-top:8px;">
          <label class="sdp-muted" style="display:flex; align-items:center; gap:4px; cursor:pointer;">
            <input type="checkbox" id="a11y-show-all" ${badgesOn ? "checked" : ""}> Show all on page
          </label>
          <button type="button" class="hud-btn" id="a11y-copy-report" style="margin-left:auto;">Copy report</button>
        </div>
      </div>
      ${body}
      <div class="sdp-muted" style="margin-top:10px; padding:8px; border-top:1px solid rgba(255,255,255,0.06);">
        This is an automated subset of WCAG 2.1 checks. It does not replace a full manual WCAG review with assistive technology.
      </div>`;

    openDrawer("A11y Audit", "WCAG accessibility checker", html, (slot) => {
      slot.querySelector("#a11y-show-all").onchange = (e) => { badgesOn = e.target.checked; drawBadges(); };
      slot.querySelector("#a11y-copy-report").onclick = () => copyText(markdown(), showToast, "Copied accessibility report (Markdown)");
      slot.querySelectorAll(".a11y-item").forEach((row) => {
        const item = flat[parseInt(row.dataset.idx, 10)];
        if (!item) return;
        const hl = () => {
          if (!item.el.isConnected || state.activeTool !== "a11y-audit") return;
          showHighlight(item.el.getBoundingClientRect(), formatElementSelector(item.el), item.severity === "error" ? "#e11d48" : "#ca8a04");
        };
        row.onmouseenter = hl;
        row.onmouseleave = () => hideHighlight();
        const locate = () => {
          if (!item.el.isConnected) return;
          item.el.scrollIntoView({ block: "center", behavior: "instant" });
          requestAnimationFrame(() => {
            hl();
            if (state.highlightOverlay && state.highlightOverlay.animate) {
              state.highlightOverlay.animate([{ opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }], { duration: 450, iterations: 3 });
            }
            drawBadges();
          });
        };
        row.onclick = locate;
        row.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); locate(); } };
      });
      drawBadges();
    });
  };

  // Keep badges glued to their elements while the page scrolls.
  let raf = 0;
  const onScroll = () => {
    if (!badgesOn || raf) return;
    raf = requestAnimationFrame(() => { raf = 0; drawBadges(); });
  };
  trackListener(document, "scroll", onScroll, true);
  trackListener(window, "resize", onScroll);

  render();
  contrastScan(abort.signal, (n) => {
    const p = state.shadowRoot && state.shadowRoot.getElementById("a11y-progress");
    if (p) p.textContent = `Checking colour contrast… ${n} text elements`;
  }).then((res) => {
    if (abort.signal.aborted || state.activeTool !== "a11y-audit" || !res) return;
    contrast = res;
    render();
  });
}
