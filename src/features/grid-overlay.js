// Grid Overlay: a configurable column grid and baseline grid drawn over the
// page to check alignment.
//
// The overlay lives in the HUD's shadow root (click-through, under the
// panel), so the page DOM is never touched. Settings persist in
// chrome.storage.local ("gridOverlaySettings"). Presets can be responsive:
// the container width and column count follow the viewport like the real
// framework does.
import { state } from "../state.js";
import { openDrawer, closeDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { trackListener, registerCleanup } from "../core/tool-manager.js";
import { parseAnyColor } from "../utils.js";
import { dzStyle, storageGet, storageSet, clamp, isTextEntry } from "./design/common.js";

const ID = "grid-overlay";
const STORE_KEY = "gridOverlaySettings";

// Responsive container rules: [minViewport, maxWidth, columns?, margin?]
const RESPONSIVE = {
  bootstrap: { label: "Bootstrap 5 containers", steps: [[1400, 1320], [1200, 1140], [992, 960], [768, 720], [576, 540], [0, 0]] },
  tailwind: { label: "Tailwind .container", steps: [[1536, 1536], [1280, 1280], [1024, 1024], [768, 768], [640, 640], [0, 0]] },
  material: { label: "Material 3 window classes", steps: [[840, 0, 12, 24], [600, 0, 8, 24], [0, 0, 4, 16]] },
};

export const GRID_PRESETS = [
  { id: "bootstrap", label: "Bootstrap 12", s: { columns: 12, gutter: 24, margin: 12, maxWidth: 1320, responsive: "bootstrap", showBaseline: false } },
  { id: "tailwind", label: "Tailwind container", s: { columns: 12, gutter: 24, margin: 16, maxWidth: 1280, responsive: "tailwind", showBaseline: false } },
  { id: "8pt", label: "8pt grid", s: { columns: 12, gutter: 16, margin: 16, maxWidth: 0, responsive: "", showBaseline: true, baseline: 8 } },
  { id: "material", label: "Material 3", s: { columns: 12, gutter: 24, margin: 24, maxWidth: 0, responsive: "material", showBaseline: false } },
  { id: "960", label: "960 grid", s: { columns: 12, gutter: 20, margin: 0, maxWidth: 960, responsive: "", showBaseline: false } },
  { id: "mobile4", label: "Mobile 4", s: { columns: 4, gutter: 16, margin: 16, maxWidth: 0, responsive: "", showBaseline: false } },
];

export const GRID_DEFAULTS = Object.freeze({
  columns: 12, gutter: 24, margin: 24, maxWidth: 1200, responsive: "",
  color: "#f43f5e", opacity: 14, style: "fill", numbers: true,
  showColumns: true, showBaseline: false, baseline: 8, baselineColor: "#0ea5e9", baselineOpacity: 35, offset: 0,
  preset: "",
});

const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

export function normalizeGrid(raw) {
  const s = { ...GRID_DEFAULTS };
  if (!raw || typeof raw !== "object") return s;
  const num = (k, lo, hi) => { const n = Number(raw[k]); if (Number.isFinite(n)) s[k] = Math.round(clamp(n, lo, hi)); };
  num("columns", 1, 24); num("gutter", 0, 120); num("margin", 0, 400); num("maxWidth", 0, 4000);
  num("opacity", 2, 80); num("baseline", 2, 64); num("baselineOpacity", 5, 100); num("offset", 0, 200);
  if (isHex(raw.color)) s.color = raw.color;
  if (isHex(raw.baselineColor)) s.baselineColor = raw.baselineColor;
  if (raw.style === "fill" || raw.style === "outline") s.style = raw.style;
  if (typeof raw.responsive === "string" && (raw.responsive === "" || RESPONSIVE[raw.responsive])) s.responsive = raw.responsive;
  for (const k of ["numbers", "showColumns", "showBaseline"]) if (typeof raw[k] === "boolean") s[k] = raw[k];
  if (typeof raw.preset === "string" && (raw.preset === "" || GRID_PRESETS.some((p) => p.id === raw.preset))) s.preset = raw.preset;
  return s;
}

// The grid actually drawn at viewport width `vw`.
export function effectiveGrid(s, vw) {
  let { columns, maxWidth, margin } = s;
  const r = s.responsive && RESPONSIVE[s.responsive];
  if (r) {
    const step = r.steps.find(([min]) => vw >= min) || r.steps[r.steps.length - 1];
    maxWidth = step[1];
    if (step[2]) columns = step[2];
    if (step[3] !== undefined) margin = step[3];
  }
  const avail = Math.max(0, vw - margin * 2);
  const width = maxWidth ? Math.min(avail, maxWidth) : avail;
  const colWidth = columns > 0 ? (width - s.gutter * (columns - 1)) / columns : 0;
  return { columns, maxWidth, margin, width, colWidth, left: Math.round((vw - width) / 2) };
}

const rgba = (hex, pct) => {
  const c = parseAnyColor(hex) || { r: 244, g: 63, b: 94 };
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.round(pct) / 100})`;
};

export function setupGridOverlay() {
  const root = state.shadowRoot;
  const overlay = document.createElement("div");
  overlay.className = "grid-overlay-layer";
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText = "position:fixed;top:0;left:0;height:100vh;pointer-events:none;z-index:2147483000;";
  const cols = document.createElement("div");
  cols.className = "grid-overlay-columns";
  const rows = document.createElement("div");
  rows.className = "grid-overlay-baseline";
  rows.style.cssText = "position:absolute;inset:0;";
  overlay.append(rows, cols);
  root.appendChild(overlay);
  registerCleanup(() => overlay.remove());

  let s = { ...GRID_DEFAULTS };
  let saveTimer = null;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => storageSet(STORE_KEY, s), 200); };
  registerCleanup(() => { if (saveTimer) { clearTimeout(saveTimer); storageSet(STORE_KEY, s); } });

  const viewportWidth = () => document.documentElement.clientWidth || window.innerWidth;
  let info = () => {};

  const draw = () => {
    const vw = viewportWidth();
    overlay.style.width = `${vw}px`;
    const g = effectiveGrid(s, vw);
    cols.style.cssText = `position:absolute;top:0;bottom:0;left:${g.left}px;width:${g.width}px;display:${s.showColumns ? "grid" : "none"};grid-template-columns:repeat(${g.columns}, minmax(0, 1fr));column-gap:${s.gutter}px;`;
    const fill = s.style === "fill" ? rgba(s.color, s.opacity) : "transparent";
    const edge = rgba(s.color, Math.min(100, s.opacity * 3 + 20));
    if (cols.children.length !== g.columns) {
      cols.textContent = "";
      for (let i = 0; i < g.columns; i++) {
        const c = document.createElement("div");
        c.className = "grid-overlay-col";
        const n = document.createElement("span");
        n.textContent = String(i + 1);
        c.appendChild(n);
        cols.appendChild(c);
      }
    }
    for (const c of cols.children) {
      c.style.cssText = `height:100%;background:${fill};box-shadow:inset 1px 0 0 ${edge}, inset -1px 0 0 ${edge};position:relative;`;
      const n = c.firstChild;
      n.style.cssText = `display:${s.numbers ? "block" : "none"};position:absolute;top:6px;left:50%;transform:translateX(-50%);font:600 12px/1 system-ui,sans-serif;color:#fff;background:${rgba(s.color, 85)};padding:2px 5px;border-radius:6px;`;
    }
    rows.style.display = s.showBaseline ? "block" : "none";
    rows.style.backgroundImage = `repeating-linear-gradient(to bottom, ${rgba(s.baselineColor, s.baselineOpacity)} 0 1px, transparent 1px ${s.baseline}px)`;
    rows.style.backgroundPosition = `0 ${s.offset - (window.scrollY % s.baseline)}px`;
    overlay.dataset.columns = String(g.columns);
    info(g, vw);
  };

  trackListener(window, "resize", draw);
  trackListener(window, "scroll", () => {
    if (s.showBaseline) rows.style.backgroundPosition = `0 ${s.offset - (window.scrollY % s.baseline)}px`;
  }, true);

  // A hand edit leaves the preset that was selected.
  const change = (patch) => {
    s = normalizeGrid({ ...s, preset: "", ...patch });
    draw();
    save();
  };

  let refresh = null;
  trackListener(document, "keydown", (e) => {
    if (!e.altKey || e.shiftKey || e.ctrlKey || e.metaKey) return;
    if (e.code !== "KeyG" && e.code !== "KeyB") return;
    if (isTextEntry(e)) return;
    e.preventDefault();
    if (e.code === "KeyG") {
      s = { ...s, showColumns: !s.showColumns };
      showToast(s.showColumns ? "Columns shown" : "Columns hidden", s.showColumns ? "ok" : "off");
    } else {
      s = { ...s, showBaseline: !s.showBaseline };
      showToast(s.showBaseline ? "Baseline shown" : "Baseline hidden", s.showBaseline ? "ok" : "off");
    }
    draw();
    save();
    if (refresh) refresh();
  }, true);

  const numField = (id, label, key, min, max, unit = "px") => `
    <div class="dz-field" style="grid-template-columns: 84px 1fr 98px;">
      <label for="${id}">${label}</label>
      <input type="range" class="dz-range" id="${id}-range" data-key="${key}" min="${min}" max="${max}" step="1" aria-label="${label}">
      <span class="dz-row tight" style="flex-wrap:nowrap;"><input type="number" class="dz-input dz-num mono" id="${id}" data-key="${key}" min="${min}" max="${max}" style="width:74px; flex-shrink:0;"><span class="dz-muted">${unit}</span></span>
    </div>`;

  const html = `${dzStyle()}
    <div class="dz" id="go-root">
      <div class="dz-card">
        <div class="dz-h">Presets</div>
        <div class="dz-row tight" id="go-presets">
          ${GRID_PRESETS.map((p) => `<button type="button" class="dz-btn small" data-preset="${p.id}" aria-pressed="false">${p.label}</button>`).join("")}
        </div>
        <p class="dz-muted" id="go-info" style="margin-top:10px;" aria-live="polite"></p>
      </div>

      <div class="dz-card">
        <div class="dz-h">
          <label class="dz-check" style="margin:0; text-transform:none; letter-spacing:0; font-weight:700; color:var(--text-primary);"><input type="checkbox" id="go-show-cols"> Columns</label>
          <span class="dz-muted"><span class="dz-kbd">Alt</span>+<span class="dz-kbd">G</span></span>
        </div>
        ${numField("go-columns", "Columns", "columns", 1, 24, "")}
        ${numField("go-gutter", "Gutter", "gutter", 0, 120)}
        ${numField("go-margin", "Side margin", "margin", 0, 400)}
        ${numField("go-maxwidth", "Max width", "maxWidth", 0, 4000)}
        <p class="dz-muted" id="go-responsive-note"></p>
        <div class="dz-row" style="margin-top:8px;">
          <input type="color" class="dz-color" id="go-color" aria-label="Column colour">
          <input type="text" class="dz-input mono" id="go-color-hex" aria-label="Column colour hex" style="width:84px;" maxlength="7" spellcheck="false">
          <div class="dz-seg" role="group" aria-label="Column style" style="margin:0; flex:1;">
            <button type="button" data-style="fill">Filled</button>
            <button type="button" data-style="outline">Outline</button>
          </div>
        </div>
        ${numField("go-opacity", "Opacity", "opacity", 2, 80, "%")}
        <label class="dz-check"><input type="checkbox" id="go-numbers"> Number the columns</label>
      </div>

      <div class="dz-card">
        <div class="dz-h">
          <label class="dz-check" style="margin:0; text-transform:none; letter-spacing:0; font-weight:700; color:var(--text-primary);"><input type="checkbox" id="go-show-base"> Baseline rows</label>
          <span class="dz-muted"><span class="dz-kbd">Alt</span>+<span class="dz-kbd">B</span></span>
        </div>
        ${numField("go-baseline", "Row height", "baseline", 2, 64)}
        ${numField("go-offset", "Top offset", "offset", 0, 200)}
        <div class="dz-row" style="margin-top:6px;">
          <input type="color" class="dz-color" id="go-bcolor" aria-label="Baseline colour">
          <span class="dz-muted">Line colour</span>
        </div>
        ${numField("go-bopacity", "Line opacity", "baselineOpacity", 5, 100, "%")}
      </div>

      <div class="dz-row">
        <button type="button" class="dz-btn" id="go-hide-panel" title="Keep the grid and close this panel (Esc turns the grid off)">Hide panel, keep grid</button>
        <button type="button" class="dz-btn" id="go-reset">Reset</button>
      </div>
      <p class="dz-muted" style="margin-top:10px;">Settings are saved and come back next time. Esc turns the grid off.</p>
    </div>`;

  openDrawer(toolName(ID), "Column and baseline guides", html, (slot) => {
    const $ = (sel) => slot.querySelector(sel);

    info = (g, vw) => {
      const el = $("#go-info");
      if (!el || !el.isConnected) return;
      const r = s.responsive ? RESPONSIVE[s.responsive] : null;
      el.textContent = `Viewport ${vw}px · container ${Math.round(g.width)}px · ${g.columns} columns of ${Math.max(0, g.colWidth).toFixed(1)}px · gutter ${s.gutter}px${r ? ` · ${r.label}` : ""}`;
      const note = $("#go-responsive-note");
      note.textContent = r ? `${r.label}: max width${s.responsive === "material" ? ", columns and margin follow" : " follows"} the viewport. Edit a value to switch to a fixed grid.` : "";
      note.style.display = r ? "block" : "none";
    };

    const syncControls = () => {
      for (const input of slot.querySelectorAll("[data-key]")) {
        const k = input.dataset.key;
        if (state.shadowRoot.activeElement === input && input.type === "number") continue; // don't fight the typist
        input.value = String(s[k]);
      }
      $("#go-show-cols").checked = s.showColumns;
      $("#go-show-base").checked = s.showBaseline;
      $("#go-numbers").checked = s.numbers;
      $("#go-color").value = s.color;
      $("#go-color-hex").value = s.color;
      $("#go-bcolor").value = s.baselineColor;
      slot.querySelectorAll("[data-style]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.style === s.style ? "true" : "false"));
      slot.querySelectorAll("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.preset === s.preset ? "true" : "false"));
    };
    refresh = syncControls;

    slot.addEventListener("input", (e) => {
      const k = e.target.dataset && e.target.dataset.key;
      if (!k || e.target.value === "") return;
      const patch = { [k]: Number(e.target.value) };
      // Editing the container by hand leaves the responsive preset.
      if (["columns", "maxWidth", "margin"].includes(k)) patch.responsive = "";
      change(patch);
      // Keep the twin control (slider <-> number box) in step.
      slot.querySelectorAll(`[data-key="${k}"]`).forEach((other) => { if (other !== e.target) other.value = String(s[k]); });
      slot.querySelectorAll("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", "false"));
    });
    $("#go-show-cols").onchange = (e) => { s = { ...s, showColumns: e.target.checked }; draw(); save(); };
    $("#go-show-base").onchange = (e) => { s = { ...s, showBaseline: e.target.checked }; draw(); save(); };
    $("#go-numbers").onchange = (e) => { s = { ...s, numbers: e.target.checked }; draw(); save(); };
    $("#go-color").oninput = (e) => { s = { ...s, color: e.target.value }; $("#go-color-hex").value = e.target.value; draw(); save(); };
    $("#go-color-hex").onchange = (e) => {
      const v = e.target.value.trim();
      const c = parseAnyColor(v);
      if (!c) { e.target.setAttribute("aria-invalid", "true"); showToast("Enter a colour like #f43f5e", "error"); return; }
      e.target.removeAttribute("aria-invalid");
      const hex = `#${[c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
      s = { ...s, color: hex };
      syncControls(); draw(); save();
    };
    $("#go-bcolor").oninput = (e) => { s = { ...s, baselineColor: e.target.value }; draw(); save(); };
    slot.querySelectorAll("[data-style]").forEach((b) => { b.onclick = () => { s = { ...s, style: b.dataset.style }; syncControls(); draw(); save(); }; });
    $("#go-presets").onclick = (e) => {
      const b = e.target.closest("[data-preset]");
      if (!b) return;
      const p = GRID_PRESETS.find((x) => x.id === b.dataset.preset);
      s = normalizeGrid({ ...s, ...p.s, showColumns: true, preset: p.id });
      syncControls(); draw(); save();
      showToast(`${p.label} grid`);
    };
    $("#go-reset").onclick = () => { s = { ...GRID_DEFAULTS }; syncControls(); draw(); save(); showToast("Grid reset"); };
    $("#go-hide-panel").onclick = () => { closeDrawer(); showToast("Grid stays on. Esc turns it off."); };

    syncControls();
    draw();

    storageGet(STORE_KEY).then((raw) => {
      if (state.activeTool !== ID || !raw) return;
      s = normalizeGrid(raw);
      if (slot.isConnected) syncControls();
      draw();
    });
  });
}
