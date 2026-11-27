// Design Prompt: analyse the page (or one picked element) and write a
// structured build brief in Markdown: colour palette with roles, type scale,
// spacing scale, radii, shadows, layout, components and ready-to-paste CSS
// tokens. Everything is computed locally from computed styles; no AI and no
// network calls. Copy it, or download it as .md (or JSON tokens).
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { escapeHTML, copyText, formatElementSelector, uniqueSelector } from "../utils.js";
import { isHUDElement } from "../ui/highlight.js";
import { dzStyle, storageGet, storageSet, startElementPicker, downloadText } from "./design/common.js";
import { analyzeDesign } from "./design/analyze.js";

const ID = "design-prompt";
const STORE_KEY = "designPromptPrefs";

export const SECTIONS = [
  { id: "colors", label: "Colours" },
  { id: "type", label: "Typography" },
  { id: "spacing", label: "Spacing" },
  { id: "shape", label: "Radii & shadows" },
  { id: "layout", label: "Layout" },
  { id: "components", label: "Components" },
  { id: "tokens", label: "CSS tokens" },
  { id: "steps", label: "Build steps" },
];

// Markdown-safe inline text: no newlines, pipes or backticks from the page.
const md = (s) => String(s == null ? "" : s).replace(/[\r\n]+/g, " ").replace(/\|/g, "\\|").replace(/`/g, "'").trim();
const code = (s) => "`" + md(s) + "`";
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const FALLBACK = (fam) => (/mono|code|consol|courier/i.test(fam || "") ? "monospace" : /serif|garamond|georgia|times|baskerville|playfair|merriweather|lora/i.test(fam || "") && !/sans/i.test(fam || "") ? "serif" : "sans-serif");

export function buildBrief(a, { sections = SECTIONS.map((s) => s.id), scopeLabel = "Whole page", date = new Date() } = {}) {
  const on = (id) => sections.includes(id);
  const L = [];
  const t = a.typography;
  const roles = a.colors.roles;
  const role = (r) => (roles.find((x) => x.role === r) || {}).hex;

  L.push(`# Design brief: ${md(a.title) || "Untitled page"}`, "");
  L.push(`> Source: ${md(a.url)}  `, `> Scope: ${md(scopeLabel)} · ${a.scanned} elements analysed at ${a.viewport.w}×${a.viewport.h} · ${date.toISOString().slice(0, 10)}  `, "> Generated locally by Inspectr from computed styles.", "");
  L.push("## Overview", "");
  L.push(`- **Theme:** ${a.theme} (background ${code(role("Background") || "#FFFFFF")})`);
  if (t.headingFamily || t.bodyFamily) L.push(`- **Type:** ${md(t.headingFamily || t.bodyFamily)} for headings, ${md(t.bodyFamily || t.headingFamily)} for body text at ${t.baseSize}px`);
  if (a.spacing.unit) L.push(`- **Spacing:** ${a.spacing.unit}px grid`);
  if (a.layout.maxWidth) L.push(`- **Content width:** max ${a.layout.maxWidth}px`);
  const comps = componentList(a);
  if (comps.length) L.push(`- **Key components:** ${comps.slice(0, 6).map((c) => c.name.toLowerCase()).join(", ")}`);
  L.push("");

  if (on("colors")) {
    L.push("## Color palette", "");
    if (roles.length) {
      L.push("| Role | Color | Contrast on background | Used for |", "|---|---|---|---|");
      for (const r of roles) L.push(`| ${r.role} | ${code(r.hex)} | ${r.role === "Background" ? "–" : `${r.contrast.toFixed(2)}:1${r.contrast >= 4.5 ? " (AA)" : r.contrast >= 3 ? " (AA large)" : ""}`} | ${r.use} |`);
      L.push("");
    } else {
      L.push("_No colours found in this scope._", "");
    }
    if (a.colors.palette.length) L.push(`All colours by usage: ${a.colors.palette.map(code).join(", ")}`, "");
  }

  if (on("type")) {
    L.push("## Typography", "");
    if (!t.families.length) L.push("_No text found in this scope._", "");
    else {
      L.push(`- **Heading font:** ${md(t.headingFamily)}, ${FALLBACK(t.headingFamily)}`);
      L.push(`- **Body font:** ${md(t.bodyFamily)}, ${FALLBACK(t.bodyFamily)}`);
      if (t.monoFamily) L.push(`- **Code font:** ${md(t.monoFamily)}, monospace`);
      if (t.families.length > 2) L.push(`- **All families:** ${t.families.map(md).join(", ")}`);
      L.push(`- **Base size:** ${t.baseSize}px${t.ratio ? ` · heading scale ratio about ${t.ratio}` : ""}`);
      if (t.weights.length) L.push(`- **Weights in use:** ${t.weights.join(", ")}`);
      L.push("");
      const rows = Object.entries(t.styles);
      if (rows.length) {
        L.push("| Element | Font | Size | Weight | Line height | Letter spacing |", "|---|---|---|---|---|---|");
        for (const [tag, s] of rows) L.push(`| ${code(tag)} | ${md(s.family)} | ${s.size}px | ${s.weight} | ${s.lineHeight} | ${md(s.letterSpacing)}${s.transform && s.transform !== "none" ? `, ${md(s.transform)}` : ""} |`);
        L.push("");
      }
      L.push(`Type scale (px, largest first): ${t.scale.map((s) => s.size).join(" / ")}`, "");
    }
  }

  if (on("spacing")) {
    L.push("## Spacing", "");
    if (!a.spacing.scale.length) L.push("_No margins, paddings or gaps found._", "");
    else {
      L.push(a.spacing.unit ? `- **Base unit:** ${a.spacing.unit}px (${a.spacing.unitShare}% of spacing values are multiples)` : "- **Base unit:** none detected (values do not follow a 4 or 8px grid)");
      L.push(`- **Scale:** ${a.spacing.scale.map((v) => `${v}px`).join(", ")}`, "");
    }
  }

  if (on("shape")) {
    L.push("## Radii", "");
    L.push(a.radii.length ? a.radii.map((r) => `- ${code(r.value)} (${r.n}×)`).join("\n") : "_Square corners throughout._", "");
    L.push("## Shadows", "");
    L.push(a.shadows.length ? a.shadows.map((s, i) => `- shadow-${i + 1}: ${code(s.value)} (${s.n}×)`).join("\n") : "_No box shadows._", "");
  }

  if (on("layout")) {
    const lm = a.layout.landmarks;
    L.push("## Layout", "");
    const parts = ["header", "nav", "main", "aside", "footer"].filter((k) => lm[k]);
    L.push(`- **Structure:** ${parts.length ? parts.map((p) => `<${p}>`).join(" → ") : "no landmark elements"}${lm.sections ? `, ${lm.sections} section(s)` : ""}`);
    if (a.layout.maxWidth) L.push(`- **Container:** centred, max-width ${a.layout.maxWidth}px`);
    L.push(`- **Layout systems:** ${a.layout.flex} flex containers, ${a.layout.grid} grid containers`);
    if (a.layout.gridColumns.length) L.push(`- **Grid columns:** ${a.layout.gridColumns.map((g) => `${g.columns}-column (${g.n}×)`).join(", ")}`);
    if (a.layout.breakpoints.length) L.push(`- **Breakpoints:** ${a.layout.breakpoints.map((b) => `${b}px`).join(", ")}`);
    L.push("");
  }

  if (on("components")) {
    L.push("## Components", "");
    if (!comps.length) L.push("_No recognisable components in this scope._");
    for (const c of comps) L.push(`- **${c.name}**${c.detail ? `: ${c.detail}` : ""}`);
    L.push("");
  }

  if (on("tokens")) {
    L.push("## Design tokens", "", "```css", ":root {");
    for (const r of roles) L.push(`  --color-${slug(r.role)}: ${r.hex};`);
    if (t.headingFamily) L.push(`  --font-heading: "${md(t.headingFamily).replace(/"/g, "")}", ${FALLBACK(t.headingFamily)};`);
    if (t.bodyFamily) L.push(`  --font-body: "${md(t.bodyFamily).replace(/"/g, "")}", ${FALLBACK(t.bodyFamily)};`);
    if (t.monoFamily) L.push(`  --font-mono: "${md(t.monoFamily).replace(/"/g, "")}", monospace;`);
    t.scale.slice(0, 8).forEach((s, i) => L.push(`  --text-${i + 1}: ${s.size}px;`));
    a.spacing.scale.slice(0, 10).forEach((v, i) => L.push(`  --space-${i + 1}: ${v}px;`));
    a.radii.slice(0, 4).forEach((r, i) => L.push(`  --radius-${i + 1}: ${r.value.replace(" (pill)", "")};`));
    a.shadows.slice(0, 3).forEach((s, i) => L.push(`  --shadow-${i + 1}: ${md(s.value)};`));
    if (a.layout.maxWidth) L.push(`  --container: ${a.layout.maxWidth}px;`);
    L.push("}", "```", "");
    if (a.tokens.length) {
      L.push("Custom properties the page already defines on `:root`:", "");
      for (const [k, v] of a.tokens.slice(0, 25)) L.push(`- ${code(k)}: ${code(v)}`);
      L.push("");
    }
  }

  if (on("steps")) {
    L.push("## Build steps", "");
    const steps = [];
    steps.push(`Set the page background to ${role("Background") || "#FFFFFF"} and body text to ${role("Text") || "a near-black"} in ${md(t.bodyFamily || "the system font")} at ${t.baseSize}px.`);
    if (t.headingFamily && t.headingFamily !== t.bodyFamily) steps.push(`Use ${md(t.headingFamily)} for headings${t.styles.h1 ? ` (h1 ${t.styles.h1.size}px / ${t.styles.h1.weight})` : ""}.`);
    if (a.layout.maxWidth) steps.push(`Centre content in a ${a.layout.maxWidth}px container.`);
    if (a.spacing.unit) steps.push(`Space everything on a ${a.spacing.unit}px grid using the spacing scale above.`);
    const btn = primaryButton(a);
    if (btn) steps.push(`Primary buttons: background ${btn.bg}, text ${btn.color || "white"}, ${btn.radius}px radius, ${btn.padding} padding, weight ${btn.weight}.`);
    if (a.radii.length) steps.push(`Round cards and inputs with ${a.radii[0].value.replace(" (pill)", "")} corners${a.shadows.length ? " and use shadow-1 for raised surfaces" : ""}.`);
    steps.push("Check every text/background pair against WCAG AA (4.5:1 for body text).");
    steps.forEach((s, i) => L.push(`${i + 1}. ${s}`));
    L.push("");
  }
  return L.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function primaryButton(a) {
  const btns = a.components.buttons.filter((b) => b.bg);
  if (!btns.length) return null;
  const primary = (a.colors.roles.find((r) => r.role === "Primary") || {}).hex;
  return btns.find((b) => b.bg === primary) || btns[0];
}

export function componentList(a) {
  const c = a.components;
  const out = [];
  if (c.headers) out.push({ name: "Header", detail: c.navs ? "with navigation" : "" });
  if (c.navs) out.push({ name: "Navigation", detail: `${c.navLinks} link${c.navLinks === 1 ? "" : "s"} in the main nav` });
  if (c.buttons.length) {
    const b = primaryButton(a);
    out.push({ name: "Buttons", detail: `${c.buttons.length} total${b ? `; primary ${b.bg}${b.radius ? `, ${b.radius}px radius` : ""}, ${b.padding} padding` : ""}` });
  }
  if (c.cards) out.push({ name: "Cards", detail: `${c.cards} card-like container${c.cards === 1 ? "" : "s"}` });
  if (c.forms || c.inputs) out.push({ name: "Forms", detail: `${c.forms} form(s), ${c.inputs} field(s)` });
  if (c.links) out.push({ name: "Links", detail: `${c.links} inline/text links` });
  if (c.images) out.push({ name: "Images", detail: `${c.images}` });
  if (c.videos) out.push({ name: "Video", detail: `${c.videos}` });
  if (c.icons) out.push({ name: "Icons", detail: `${c.icons} inline SVG icon(s)` });
  if (c.tables) out.push({ name: "Tables", detail: `${c.tables}` });
  if (c.lists) out.push({ name: "Lists", detail: `${c.lists}` });
  if (c.badges) out.push({ name: "Badges / tags", detail: `${c.badges}` });
  if (c.tabs) out.push({ name: "Tabs", detail: `${c.tabs}` });
  if (c.accordions) out.push({ name: "Accordions", detail: `${c.accordions}` });
  if (c.dialogs) out.push({ name: "Dialogs", detail: `${c.dialogs}` });
  if (c.footers) out.push({ name: "Footer", detail: "" });
  return out;
}

export function buildTokensJSON(a) {
  const t = a.typography;
  return JSON.stringify({
    source: a.url,
    color: Object.fromEntries(a.colors.roles.map((r) => [slug(r.role), r.hex])),
    palette: a.colors.palette,
    font: { heading: t.headingFamily, body: t.bodyFamily, mono: t.monoFamily },
    fontSize: t.scale.map((s) => s.size),
    typeStyles: t.styles,
    spacing: a.spacing.scale,
    spacingUnit: a.spacing.unit,
    radius: a.radii.map((r) => r.value),
    shadow: a.shadows.map((s) => s.value),
    layout: { maxWidth: a.layout.maxWidth, breakpoints: a.layout.breakpoints },
    components: componentList(a).map((c) => c.name),
  }, null, 2) + "\n";
}

export async function setupDesignPrompt() {
  const stored = await storageGet(STORE_KEY);
  if (state.activeTool !== ID) return;
  let sections = Array.isArray(stored && stored.sections) ? stored.sections.filter((s) => SECTIONS.some((x) => x.id === s)) : SECTIONS.map((s) => s.id);
  let format = stored && stored.format === "json" ? "json" : "md";
  let scopeEl = null;
  let analysis = null;
  let output = "";
  let stopPicker = null;
  registerCleanup(() => { if (stopPicker) stopPicker(); });

  const html = `${dzStyle()}
    <style>
      .dp-swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); gap: 8px 6px; margin-top: 4px; }
      .dp-sw { display: flex; flex-direction: column; align-items: stretch; gap: 3px; min-width: 0; }
      .dp-sw span:first-child { height: 30px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.2); }
      .dp-sw span:last-child { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--text-secondary); }
      .dp-sw .dp-role { font-family: inherit; font-size: 12px; font-weight: 600; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .dp-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
      .dp-stat { background: rgba(0,0,0,0.25); border-radius: 8px; padding: 6px 8px; min-width: 0; }
      .dp-stat b { display: block; font-size: 13px; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .dp-stat span { font-size: 12px; color: var(--text-secondary); }
      .dp-sections { display: grid; grid-template-columns: 1fr 1fr; gap: 0 8px; }
      #dp-output { max-height: 300px; }
    </style>
    <div class="dz" id="dp-root">
      <div class="dz-card">
        <div class="dz-h">Scope</div>
        <div class="dz-seg" role="group" aria-label="Scope">
          <button type="button" id="dp-scope-page" aria-pressed="true">Whole page</button>
          <button type="button" id="dp-scope-pick" aria-pressed="false">Pick an element…</button>
        </div>
        <p class="dz-muted" id="dp-scope-label" aria-live="polite"></p>
      </div>
      <div class="dz-card" id="dp-summary"></div>
      <div class="dz-card">
        <div class="dz-h">Include</div>
        <div class="dp-sections" id="dp-sections">
          ${SECTIONS.map((s) => `<label class="dz-check"><input type="checkbox" value="${s.id}"> ${s.label}</label>`).join("")}
        </div>
      </div>
      <div class="dz-card">
        <div class="dz-h">Brief
          <span class="dz-seg" role="group" aria-label="Format" style="margin:0; width:150px;">
            <button type="button" data-format="md" aria-pressed="true">Markdown</button>
            <button type="button" data-format="json" aria-pressed="false">JSON</button>
          </span>
        </div>
        <pre class="dz-code" id="dp-output" tabindex="0" aria-label="Generated design brief"></pre>
        <div class="dz-row" style="margin-top:8px;">
          <button type="button" class="dz-btn primary" id="dp-copy">Copy</button>
          <button type="button" class="dz-btn" id="dp-download">Download .md</button>
          <button type="button" class="dz-btn" id="dp-refresh" title="Analyse again (after scrolling or changing the page)">Re-analyse</button>
        </div>
      </div>
      <p class="dz-muted">Paste the brief into your design notes, a ticket, or an AI coding assistant to rebuild the look. It is computed on this device; nothing is sent anywhere.</p>
    </div>`;

  openDrawer(toolName(ID), "Turn this page into a build brief", html, (slot) => {
    const $ = (sel) => slot.querySelector(sel);

    const scopeLabel = () => (scopeEl ? `Element ${uniqueSelector(scopeEl) || formatElementSelector(scopeEl)}` : "Whole page");

    const renderSummary = () => {
      const a = analysis;
      const box = $("#dp-summary");
      if (!a || !a.scanned) {
        box.innerHTML = `<div class="dz-empty">Nothing visible to analyse here. Pick a larger element or scroll to the content.</div>`;
        return;
      }
      const t = a.typography;
      box.innerHTML = `
        <div class="dz-h">At a glance <span class="dz-tag">${a.scanned} elements</span></div>
        <div class="dp-swatches" id="dp-swatches">
          ${a.colors.roles.map((r) => `<div class="dp-sw" title="${escapeHTML(r.role)} ${escapeHTML(r.hex)}"><span style="background:${escapeHTML(r.hex)}"></span><span class="dp-role">${escapeHTML(r.role)}</span><span>${escapeHTML(r.hex)}</span></div>`).join("")}
        </div>
        <hr class="dz-sep">
        <div class="dp-stats">
          <div class="dp-stat"><b title="${escapeHTML(t.headingFamily || "–")}">${escapeHTML(t.headingFamily || "–")}</b><span>Heading font</span></div>
          <div class="dp-stat"><b title="${escapeHTML(t.bodyFamily || "–")}">${escapeHTML(t.bodyFamily || "–")}</b><span>Body font, ${escapeHTML(String(t.baseSize))}px</span></div>
          <div class="dp-stat"><b>${a.spacing.unit ? `${a.spacing.unit}px grid` : "No grid"}</b><span>Spacing</span></div>
          <div class="dp-stat"><b>${escapeHTML(String(componentList(a).length))}</b><span>Component types</span></div>
        </div>`;
    };

    const render = () => {
      output = analysis && analysis.scanned
        ? (format === "json" ? buildTokensJSON(analysis) : buildBrief(analysis, { sections, scopeLabel: scopeLabel() }))
        : "";
      $("#dp-output").textContent = output || "Nothing to describe yet.";
      $("#dp-copy").disabled = !output;
      $("#dp-download").disabled = !output;
      $("#dp-download").textContent = format === "json" ? "Download .json" : "Download .md";
      $("#dp-scope-page").setAttribute("aria-pressed", scopeEl ? "false" : "true");
      $("#dp-scope-pick").setAttribute("aria-pressed", scopeEl ? "true" : "false");
      $("#dp-scope-label").textContent = scopeEl ? `Analysing ${scopeLabel().replace(/^Element /, "")} and everything inside it.` : "Analysing everything visible on the page.";
      slot.querySelectorAll("#dp-sections input").forEach((i) => { i.checked = sections.includes(i.value); i.disabled = format === "json"; });
      slot.querySelectorAll("[data-format]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.format === format ? "true" : "false"));
    };

    const analyse = () => {
      const root = scopeEl && scopeEl.isConnected ? scopeEl : (document.body || document.documentElement);
      try {
        analysis = analyzeDesign(root, { isExcluded: (el) => isHUDElement(el) || /^inspectr-/.test(el.id || "") });
      } catch (e) {
        analysis = null;
        showToast("Couldn't analyse this page", "error");
      }
      renderSummary();
      render();
    };

    const savePrefs = () => storageSet(STORE_KEY, { sections, format });

    $("#dp-sections").addEventListener("change", () => {
      sections = Array.from(slot.querySelectorAll("#dp-sections input:checked")).map((i) => i.value);
      savePrefs();
      render();
    });
    slot.querySelectorAll("[data-format]").forEach((b) => {
      b.onclick = () => { format = b.dataset.format; savePrefs(); render(); };
    });
    $("#dp-scope-page").onclick = () => { if (stopPicker) { stopPicker(); stopPicker = null; } scopeEl = null; analyse(); };
    $("#dp-scope-pick").onclick = () => {
      if (stopPicker) stopPicker();
      $("#dp-scope-label").textContent = "Click any element on the page (Esc cancels).";
      stopPicker = startElementPicker({
        label: "Analyse",
        onPick: (el) => {
          stopPicker = null;
          scopeEl = el;
          if (state.activeTool !== ID) return;
          analyse();
          showToast(`Analysing ${formatElementSelector(el)}`);
        },
        onCancel: () => { stopPicker = null; if (state.activeTool === ID) render(); },
      });
    };
    $("#dp-refresh").onclick = () => { analyse(); showToast("Brief updated"); };
    $("#dp-copy").onclick = () => copyText(output, showToast, format === "json" ? "Design tokens copied" : "Design brief copied");
    $("#dp-download").onclick = async () => {
      const host = (location.hostname || "page").replace(/^www\./, "").replace(/[^a-z0-9.-]+/gi, "-");
      const name = `design-brief-${host}${scopeEl ? "-element" : ""}.${format === "json" ? "json" : "md"}`;
      try {
        await downloadText(output, name);
        showToast(`Saved ${name}`);
      } catch (e) {
        showToast(`Download failed: ${e.message}`, "error");
      }
    };

    analyse();
  });
}
