// Vision Simulator: see the page as people with colour-vision deficiencies or
// low vision do.
//
// A click-through overlay inside the HUD's shadow root carries
// `backdrop-filter: url(#svg-filter)`, so the page underneath is filtered while
// the Inspectr panel (stacked above the overlay) stays readable. Colour
// deficiencies use the Machado, Oliveira & Fernandes (2009) matrices in
// linear RGB, blended with the identity for partial severities. Nothing is
// written into the page's DOM.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { trackListener, registerCleanup } from "../core/tool-manager.js";
import { dzStyle, storageGet, storageSet, clamp, isTextEntry } from "./design/common.js";

const ID = "vision-simulator";
const STORE_KEY = "visionSimulatorPrefs";

const MATRICES = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  achroma: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
};

// kind: matrix (uses `m` + severity), blur, contrast, cataract, tunnel, macular
export const SIMULATIONS = [
  { id: "normal", name: "Normal vision", kind: "none", who: "Reference", desc: "The page as designed, with no simulation." },
  { id: "protanopia", name: "Protanopia", kind: "matrix", m: "protan", sev: 100, who: "About 1% of men", desc: "No red cones. Reds look dark and muddy; red and green are easy to confuse." },
  { id: "protanomaly", name: "Protanomaly", kind: "matrix", m: "protan", sev: 60, who: "About 1% of men", desc: "Weak red cones. Reds look duller and shift toward green." },
  { id: "deuteranopia", name: "Deuteranopia", kind: "matrix", m: "deutan", sev: 100, who: "About 1% of men", desc: "No green cones. Red, green, brown and orange blur together." },
  { id: "deuteranomaly", name: "Deuteranomaly", kind: "matrix", m: "deutan", sev: 60, who: "About 5% of men, the most common type", desc: "Weak green cones. Greens look redder; similar hues are hard to tell apart." },
  { id: "tritanopia", name: "Tritanopia", kind: "matrix", m: "tritan", sev: 100, who: "Fewer than 1 in 10,000 people", desc: "No blue cones. Blue looks green and yellow looks pink or grey." },
  { id: "tritanomaly", name: "Tritanomaly", kind: "matrix", m: "tritan", sev: 60, who: "Rare", desc: "Weak blue cones. Blue and green, and yellow and red, are hard to separate." },
  { id: "achromatopsia", name: "Achromatopsia", kind: "matrix", m: "achroma", sev: 100, who: "About 1 in 30,000 people", desc: "No colour vision at all: only lightness. Shows whether contrast alone carries meaning." },
  { id: "blur", name: "Blurred vision", kind: "blur", who: "Uncorrected short sight, tired eyes", desc: "Fine text and thin icons become hard to read. Check size and spacing." },
  { id: "low-contrast", name: "Low contrast", kind: "contrast", who: "Ageing eyes, glare, dim screens", desc: "Faint greys and subtle borders disappear. Check that text still stands out." },
  { id: "cataract", name: "Cataract", kind: "cataract", who: "Common after 60", desc: "Cloudy, yellowed and soft vision with reduced contrast." },
  { id: "tunnel", name: "Tunnel vision", kind: "tunnel", who: "Glaucoma, retinitis pigmentosa", desc: "Only the centre is visible. Content at the edges (menus, toasts) is missed." },
  { id: "macular", name: "Central loss", kind: "macular", who: "Macular degeneration", desc: "A blurred, dark spot in the middle of view; people rely on the edges." },
];

const DEFAULT_PREFS = { sim: "normal", severity: 100, blur: 3, contrast: 45, field: 30, split: false };

function normalizePrefs(raw) {
  const p = { ...DEFAULT_PREFS };
  if (!raw || typeof raw !== "object") return p;
  if (SIMULATIONS.some((s) => s.id === raw.sim)) p.sim = raw.sim;
  const num = (k, lo, hi) => { const n = Number(raw[k]); if (Number.isFinite(n)) p[k] = Math.round(clamp(n, lo, hi)); };
  num("severity", 0, 100); num("blur", 1, 12); num("contrast", 15, 90); num("field", 10, 70);
  p.split = raw.split === true;
  return p;
}

// Identity blended with a deficiency matrix: severity 0..1.
export function blendMatrix(m, severity) {
  const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return m.map((v, i) => I[i] * (1 - severity) + v * severity);
}

function feMatrixValues(m3) {
  const r = (n) => Number(n.toFixed(6));
  return `${r(m3[0])} ${r(m3[1])} ${r(m3[2])} 0 0 ${r(m3[3])} ${r(m3[4])} ${r(m3[5])} 0 0 ${r(m3[6])} ${r(m3[7])} ${r(m3[8])} 0 0 0 0 0 1 0`;
}

export function setupVisionSimulator() {
  const root = state.shadowRoot;
  const NS = "http://www.w3.org/2000/svg";

  // Filter definitions + overlay + split divider, all inside the shadow root.
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;";
  svg.innerHTML = `<filter id="inspectr-vs-filter" color-interpolation-filters="linearRGB" x="0" y="0" width="100%" height="100%"><feColorMatrix id="inspectr-vs-matrix" type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0"></feColorMatrix></filter>`;
  const overlay = document.createElement("div");
  overlay.className = "vs-overlay";
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText = "position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483000;display:none;";
  const divider = document.createElement("div");
  divider.className = "vs-divider";
  divider.setAttribute("aria-hidden", "true");
  divider.style.cssText = "position:fixed;top:0;bottom:0;left:50vw;width:2px;background:#5eead4;box-shadow:0 0 0 1px rgba(4,33,28,.6);pointer-events:none;z-index:2147483001;display:none;";
  divider.innerHTML = `<span style="position:absolute;bottom:16px;right:8px;font:600 12px system-ui,sans-serif;color:#04211c;background:#5eead4;padding:2px 8px;border-radius:8px;white-space:nowrap;">Simulated</span><span style="position:absolute;bottom:16px;left:8px;font:600 12px system-ui,sans-serif;color:#f7f7fa;background:#0b1115;padding:2px 8px;border-radius:8px;white-space:nowrap;">Original</span>`;
  root.append(svg, overlay, divider);
  registerCleanup(() => { svg.remove(); overlay.remove(); divider.remove(); });

  let prefs = { ...DEFAULT_PREFS };
  let saveTimer = null;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => storageSet(STORE_KEY, prefs), 250); };
  registerCleanup(() => clearTimeout(saveTimer));

  const current = () => SIMULATIONS.find((s) => s.id === prefs.sim) || SIMULATIONS[0];

  // Applies prefs to the overlay; returns a short description of what is on.
  const apply = () => {
    const sim = current();
    const matrixEl = svg.querySelector("#inspectr-vs-matrix");
    let backdrop = "none";
    let background = "transparent";
    if (sim.kind === "matrix") {
      matrixEl.setAttribute("values", feMatrixValues(blendMatrix(MATRICES[sim.m], prefs.severity / 100)));
      backdrop = "url(#inspectr-vs-filter)";
    } else if (sim.kind === "blur") {
      backdrop = `blur(${prefs.blur}px)`;
    } else if (sim.kind === "contrast") {
      backdrop = `contrast(${prefs.contrast}%) brightness(${100 + Math.round((100 - prefs.contrast) / 4)}%)`;
    } else if (sim.kind === "cataract") {
      backdrop = `blur(${Math.max(1, prefs.blur / 2)}px) sepia(40%) contrast(75%) brightness(108%)`;
    } else if (sim.kind === "tunnel") {
      const r = prefs.field;
      background = `radial-gradient(ellipse at center, transparent 0, transparent ${r}%, rgba(0,0,0,0.92) ${r + 18}%, #000 100%)`;
      backdrop = `blur(0.5px)`;
    } else if (sim.kind === "macular") {
      const r = prefs.field / 2;
      background = `radial-gradient(circle at center, rgba(25,25,25,0.9) 0, rgba(25,25,25,0.75) ${r * 0.5}%, rgba(25,25,25,0.25) ${r}%, transparent ${r + 8}%)`;
      backdrop = `blur(1.5px)`;
    }
    const on = sim.kind !== "none";
    overlay.style.display = on ? "block" : "none";
    overlay.style.backdropFilter = backdrop;
    overlay.style.webkitBackdropFilter = backdrop;
    overlay.style.background = background;
    overlay.style.width = prefs.split ? "50vw" : "100vw";
    overlay.dataset.sim = sim.id;
    divider.style.display = on && prefs.split ? "block" : "none";
  };

  const optionHTML = (s) => `
    <label class="vs-opt" data-sim="${s.id}">
      <input type="radio" name="vs-sim" value="${s.id}">
      <span class="vs-text">
        <span class="vs-name">${s.name}</span>
        <span class="vs-who">${s.who}</span>
        <span class="vs-desc">${s.desc}</span>
      </span>
    </label>`;

  const html = `${dzStyle()}
    <style>
      .vs-sticky { position: sticky; top: -20px; z-index: 2; background: #16212a; box-shadow: 0 8px 16px -8px rgba(0,0,0,0.6); }
      .vs-list { display: flex; flex-direction: column; gap: 6px; }
      .vs-opt { display: flex; gap: 10px; align-items: flex-start; padding: 9px 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.03); cursor: pointer; }
      .vs-opt:hover { background: rgba(255,255,255,0.07); }
      .vs-opt:has(input:checked) { border-color: rgba(94,234,212,0.6); background: rgba(94,234,212,0.1); }
      .vs-opt:has(input:focus-visible) { outline: 2px solid var(--accent-purple); outline-offset: 2px; }
      .vs-opt input { accent-color: var(--accent-purple); margin: 2px 0 0; flex-shrink: 0; }
      .vs-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .vs-name { font-size: 13px; font-weight: 700; color: var(--text-primary); }
      .vs-who { font-size: 12px; color: #99f6e4; }
      .vs-desc { font-size: 12px; color: var(--text-secondary); line-height: 1.4; }
    </style>
    <div class="dz" id="vs-root">
      <div class="dz-card vs-sticky">
        <div class="dz-h">Now showing <button type="button" class="dz-btn small primary" id="vs-reset">Reset to normal</button></div>
        <div id="vs-current" style="font-size:14px; font-weight:700;" aria-live="polite"></div>
        <div class="dz-seg" role="group" aria-label="Compare" style="margin:10px 0 4px;">
          <button type="button" id="vs-full" aria-pressed="true">Whole page</button>
          <button type="button" id="vs-split" aria-pressed="false">Split view</button>
        </div>
        <div id="vs-controls"></div>
      </div>
      <div class="vs-list" role="radiogroup" aria-label="Vision type" id="vs-list">
        ${SIMULATIONS.map(optionHTML).join("")}
      </div>
      <p class="dz-muted" style="margin-top:10px;"><span class="dz-kbd">Alt</span>+<span class="dz-kbd">Shift</span>+<span class="dz-kbd">V</span> steps to the next simulation; arrow keys move through the list. Simulations are approximations for design review, not a diagnosis.</p>
    </div>`;

  openDrawer(toolName(ID), "See the page through other eyes", html, (slot) => {
    const $ = (sel) => slot.querySelector(sel);

    const controlsHTML = () => {
      const sim = current();
      const field = (id, label, key, min, max, unit) => `
        <div class="dz-field">
          <label for="${id}">${label}</label>
          <input type="range" class="dz-range" id="${id}" data-key="${key}" min="${min}" max="${max}" step="1" value="${prefs[key]}">
          <output class="dz-val" for="${id}">${prefs[key]}${unit}</output>
        </div>`;
      if (sim.kind === "matrix" && sim.m !== "achroma") return field("vs-severity", "Severity", "severity", 0, 100, "%");
      if (sim.kind === "matrix") return field("vs-severity", "Strength", "severity", 0, 100, "%");
      if (sim.kind === "blur" || sim.kind === "cataract") return field("vs-blur", "Blur", "blur", 1, 12, "px");
      if (sim.kind === "contrast") return field("vs-contrast", "Contrast", "contrast", 15, 90, "%");
      if (sim.kind === "tunnel" || sim.kind === "macular") return field("vs-field", sim.kind === "tunnel" ? "Visible field" : "Spot size", "field", 10, 70, "%");
      return `<p class="dz-muted">Pick a simulation below. The Inspectr panel itself is never filtered.</p>`;
    };

    const render = () => {
      const sim = current();
      $("#vs-current").textContent = sim.name;
      $("#vs-full").setAttribute("aria-pressed", prefs.split ? "false" : "true");
      $("#vs-split").setAttribute("aria-pressed", prefs.split ? "true" : "false");
      $("#vs-controls").innerHTML = controlsHTML();
      slot.querySelectorAll('input[name="vs-sim"]').forEach((r) => { r.checked = r.value === sim.id; });
      $("#vs-reset").disabled = sim.id === "normal";
    };

    const select = (id, { focus = false } = {}) => {
      const sim = SIMULATIONS.find((s) => s.id === id);
      if (!sim) return;
      prefs = { ...prefs, sim: id };
      if (sim.sev !== undefined) prefs.severity = sim.sev;
      apply();
      render();
      save();
      if (focus) { const r = slot.querySelector(`input[name="vs-sim"][value="${id}"]`); if (r) r.focus(); }
    };

    $("#vs-list").addEventListener("change", (e) => {
      if (e.target && e.target.name === "vs-sim") select(e.target.value);
    });
    $("#vs-controls").addEventListener("input", (e) => {
      const k = e.target && e.target.dataset.key;
      if (!k) return;
      prefs = { ...prefs, [k]: Number(e.target.value) };
      const out = e.target.parentElement.querySelector("output");
      if (out) out.textContent = `${prefs[k]}${k === "blur" ? "px" : "%"}`;
      apply();
      save();
    });
    $("#vs-reset").onclick = () => { select("normal"); showToast("Normal vision restored", "off"); };
    $("#vs-full").onclick = () => { prefs = { ...prefs, split: false }; apply(); render(); save(); };
    $("#vs-split").onclick = () => { prefs = { ...prefs, split: true }; apply(); render(); save(); };

    trackListener(document, "keydown", (e) => {
      if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.code !== "KeyV") return;
      if (isTextEntry(e)) return;
      e.preventDefault();
      const i = SIMULATIONS.findIndex((s) => s.id === prefs.sim);
      const next = SIMULATIONS[(i + 1) % SIMULATIONS.length];
      select(next.id);
      showToast(next.name);
    }, true);

    render();
    // Restore the last comparison mode and sliders (never auto-start a
    // simulation: the page opens as designed).
    storageGet(STORE_KEY).then((raw) => {
      if (state.activeTool !== ID || !raw) return;
      const p = normalizePrefs(raw);
      prefs = { ...prefs, blur: p.blur, contrast: p.contrast, field: p.field, split: p.split };
      apply();
      render();
    });
  });
}
