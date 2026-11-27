// Dark Mode: force a dark theme on any site.
//
// How it works: a full-viewport, click-through overlay with
// `backdrop-filter: invert(1) hue-rotate(180deg) ...` flips everything painted
// under it, and a small page stylesheet pre-inverts images, video, canvas and
// iframes so the overlay turns them back to their real colours ("smart
// inversion"). invert+hue-rotate(180deg) is its own inverse, so media come out
// exact. The HUD sits above the overlay and is never touched. "Dim" mode skips
// the inversion and only applies brightness / contrast / sepia / grayscale.
//
// Settings are remembered per hostname in chrome.storage.local
// ("darkModeSites": { [host]: settings }) and re-applied when a remembered
// site loads (this module runs with the content script on every page).
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { trackListener, registerCleanup } from "../core/tool-manager.js";
import { escapeHTML, parseColor, luminance } from "../utils.js";
import { dzStyle, storageGet, storageSet, clamp, isTextEntry } from "./design/common.js";

const ID = "dark-mode";
const KEY = "darkModeSites";
const OVERLAY_ID = "inspectr-dark-mode-overlay";
const STYLE_ID = "inspectr-dark-mode-media";

export const DARK_DEFAULTS = Object.freeze({ mode: "smart", brightness: 100, contrast: 100, sepia: 0, grayscale: 0, keepMedia: true, keepBgImages: false });

const PRESETS = [
  { id: "balanced", label: "Balanced", s: { mode: "smart", brightness: 100, contrast: 100, sepia: 0, grayscale: 0 } },
  { id: "soft", label: "Soft", s: { mode: "smart", brightness: 92, contrast: 88, sepia: 8, grayscale: 0 } },
  { id: "contrast", label: "High contrast", s: { mode: "smart", brightness: 105, contrast: 125, sepia: 0, grayscale: 0 } },
  { id: "warm", label: "Warm night", s: { mode: "smart", brightness: 88, contrast: 95, sepia: 35, grayscale: 0 } },
  { id: "dim", label: "Dim only", s: { mode: "dim", brightness: 70, contrast: 100, sepia: 10, grayscale: 0 } },
];

const SLIDERS = [
  { key: "brightness", label: "Brightness", min: 50, max: 150 },
  { key: "contrast", label: "Contrast", min: 50, max: 150 },
  { key: "sepia", label: "Sepia", min: 0, max: 100 },
  { key: "grayscale", label: "Grayscale", min: 0, max: 100 },
];

// The storage key for this page's site. file:// pages share one entry.
export function siteKey() {
  return location.hostname || (location.protocol === "file:" ? "file://" : location.origin) || "this page";
}

// Coerces anything read from storage into valid settings.
export function normalizeDark(raw) {
  const s = { ...DARK_DEFAULTS };
  if (!raw || typeof raw !== "object") return s;
  if (raw.mode === "smart" || raw.mode === "dim") s.mode = raw.mode;
  for (const { key, min, max } of SLIDERS) {
    const n = Number(raw[key]);
    if (Number.isFinite(n)) s[key] = Math.round(clamp(n, min, max));
  }
  if (typeof raw.keepMedia === "boolean") s.keepMedia = raw.keepMedia;
  if (typeof raw.keepBgImages === "boolean") s.keepBgImages = raw.keepBgImages;
  return s;
}

export function darkFilter(s) {
  const parts = [];
  if (s.mode === "smart") parts.push("invert(1)", "hue-rotate(180deg)");
  parts.push(`brightness(${s.brightness}%)`, `contrast(${s.contrast}%)`, `sepia(${s.sepia}%)`, `grayscale(${s.grayscale}%)`);
  return parts.join(" ");
}

let applied = null; // settings currently on the page, or null

export function isDarkApplied() {
  return !!applied;
}

export function applyDark(settings) {
  const root = document.documentElement;
  if (!(root instanceof HTMLElement)) return false;
  const s = normalizeDark(settings);
  let ov = document.getElementById(OVERLAY_ID);
  if (!ov) {
    ov = document.createElement("div");
    ov.id = OVERLAY_ID;
    ov.setAttribute("aria-hidden", "true");
    root.appendChild(ov);
  }
  const f = darkFilter(s);
  ov.style.cssText = [
    "position:fixed", "inset:0", "width:100vw", "height:100vh", "margin:0", "padding:0", "border:0",
    "pointer-events:none", "z-index:2147483646", "background:transparent", "display:block",
    `backdrop-filter:${f}`, `-webkit-backdrop-filter:${f}`,
  ].map((d) => `${d} !important`).join(";");

  // Pre-invert media so the overlay shows them in their real colours.
  const selectors = [];
  if (s.mode === "smart" && s.keepMedia) selectors.push("img", "video", "canvas", "iframe", "embed", "object", "svg image");
  if (s.mode === "smart" && s.keepBgImages) selectors.push('[style*="background-image"]', '[style*="background:url"]', '[style*="background: url"]');
  let st = document.getElementById(STYLE_ID);
  if (selectors.length) {
    if (!st) {
      st = document.createElement("style");
      st.id = STYLE_ID;
      root.appendChild(st);
    }
    st.textContent = `${selectors.join(",\n")} { filter: invert(1) hue-rotate(180deg) !important; }`;
  } else if (st) {
    st.remove();
  }
  applied = s;
  return true;
}

export function removeDark() {
  const ov = document.getElementById(OVERLAY_ID);
  if (ov) ov.remove();
  const st = document.getElementById(STYLE_ID);
  if (st) st.remove();
  applied = null;
}

// Effective page background: the first opaque background of <html> or <body>.
export function pageLooksDark() {
  for (const el of [document.documentElement, document.body]) {
    if (!el) continue;
    const c = parseColor(getComputedStyle(el).backgroundColor);
    if (c && c.a > 0.5) return luminance(c) < 0.18;
  }
  return false; // the canvas default is white
}

async function readSites() {
  const v = await storageGet(KEY);
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}

async function writeSite(host, settings) {
  const sites = await readSites();
  if (settings) sites[host] = normalizeDark(settings);
  else delete sites[host];
  await storageSet(KEY, sites);
  return sites;
}

// ---------------------------------------------------------------------------
// Apply on load for remembered sites, and follow changes made in other tabs.
// ---------------------------------------------------------------------------
(function autoApply() {
  try {
    if (typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get(KEY, (res) => {
      if (chrome.runtime.lastError || !res || !res[KEY]) return;
      const s = res[KEY][siteKey()];
      if (s && !applied) applyDark(s);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[KEY]) return;
      if (state.activeTool === ID) return; // the open panel owns the page
      const next = changes[KEY].newValue && changes[KEY].newValue[siteKey()];
      if (next) applyDark(next);
      else removeDark();
    });
  } catch (e) {
    /* extension context gone; nothing to do */
  }
})();

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------
export async function setupDarkMode() {
  const host = siteKey();
  const sites = await readSites();
  if (state.activeTool !== ID) return;
  const stored = sites[host];
  let s = normalizeDark(stored || applied || DARK_DEFAULTS);
  let on = !!applied;
  let remember = stored ? true : !on; // default on for a fresh start
  const alreadyDark = pageLooksDark();
  if (!on && !stored && alreadyDark) s = normalizeDark({ ...s, mode: "dim", brightness: 85 });

  // Turning the tool off keeps a remembered dark theme and drops a preview.
  registerCleanup(() => {
    if (!remember) removeDark();
  });

  let saveTimer = null;
  const persist = (now = false) => {
    clearTimeout(saveTimer);
    const run = () => { if (remember && on) writeSite(host, s); };
    if (now) run();
    else saveTimer = setTimeout(run, 250);
  };
  registerCleanup(() => { if (saveTimer) { clearTimeout(saveTimer); if (remember && on) writeSite(host, s); } });

  const html = `${dzStyle()}
    <div class="dz" id="dm-root">
      ${alreadyDark ? `<div class="dz-note" id="dm-already">This page already has a dark background. Smart invert would make it light; "Dim only" is selected instead.</div>` : ""}
      <div class="dz-card">
        <button type="button" class="dz-switch" id="dm-toggle" role="switch" aria-checked="false">
          <span>Dark mode on <span class="sdp-mono" id="dm-host">${escapeHTML(host)}</span></span>
          <span class="dz-track" aria-hidden="true"></span>
        </button>
        <label class="dz-check" style="margin-top:10px;"><input type="checkbox" id="dm-remember"> Remember for this site (applies on every visit)</label>
        <p class="dz-muted" id="dm-status" aria-live="polite"></p>
      </div>

      <div class="dz-card">
        <div class="dz-h">Mode</div>
        <div class="dz-seg" role="radiogroup" aria-label="Dark mode style" id="dm-mode">
          <button type="button" role="radio" data-mode="smart">Smart invert</button>
          <button type="button" role="radio" data-mode="dim">Dim only</button>
        </div>
        <label class="dz-check"><input type="checkbox" id="dm-keep-media"> Keep images, video and canvas in true colour</label>
        <label class="dz-check"><input type="checkbox" id="dm-keep-bg"> Also keep inline background images natural</label>
      </div>

      <div class="dz-card">
        <div class="dz-h">Adjust <button type="button" class="dz-btn small" id="dm-reset">Reset</button></div>
        ${SLIDERS.map((sl) => `
          <div class="dz-field">
            <label for="dm-${sl.key}">${sl.label}</label>
            <input type="range" class="dz-range" id="dm-${sl.key}" data-key="${sl.key}" min="${sl.min}" max="${sl.max}" step="1">
            <output class="dz-val" id="dm-${sl.key}-val" for="dm-${sl.key}"></output>
          </div>`).join("")}
        <div class="dz-h" style="margin-top:10px;">Presets</div>
        <div class="dz-row tight" id="dm-presets">
          ${PRESETS.map((p) => `<button type="button" class="dz-btn small" data-preset="${p.id}">${p.label}</button>`).join("")}
        </div>
      </div>

      <div class="dz-card">
        <div class="dz-h">Remembered sites <span class="dz-tag" id="dm-count">0</span></div>
        <div class="dz-list" id="dm-sites"></div>
      </div>
      <p class="dz-muted"><span class="dz-kbd">Alt</span>+<span class="dz-kbd">Shift</span>+<span class="dz-kbd">D</span> toggles dark mode while this panel is open. Everything runs locally.</p>
    </div>`;

  openDrawer(toolName(ID), "Force a dark theme on any site", html, (slot) => {
    const $ = (sel) => slot.querySelector(sel);
    const toggle = $("#dm-toggle");
    const rememberBox = $("#dm-remember");
    const status = $("#dm-status");

    const renderSites = async () => {
      const list = await readSites();
      if (state.activeTool !== ID) return;
      const hosts = Object.keys(list).sort();
      $("#dm-count").textContent = String(hosts.length);
      const box = $("#dm-sites");
      if (!hosts.length) {
        box.innerHTML = `<div class="dz-empty">No sites yet. Turn dark mode on with "Remember" checked to add this one.</div>`;
        return;
      }
      box.innerHTML = hosts.map((h) => `
        <div class="dz-row" style="justify-content:space-between; padding:4px 2px;">
          <span class="sdp-mono dz-grow" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHTML(h)}">${escapeHTML(h)}${h === host ? ' <span class="dz-tag">this site</span>' : ""}</span>
          <button type="button" class="dz-btn small" data-forget="${escapeHTML(h)}" aria-label="Forget ${escapeHTML(h)}">Forget</button>
        </div>`).join("");
    };

    const render = () => {
      toggle.setAttribute("aria-checked", on ? "true" : "false");
      rememberBox.checked = remember;
      status.textContent = on
        ? (remember ? `On and remembered: ${host} opens dark next time.` : "On for this visit only. It turns off when you close the panel.")
        : "Off. Turn it on to preview the dark theme.";
      slot.querySelectorAll("#dm-mode button").forEach((b) => b.setAttribute("aria-checked", b.dataset.mode === s.mode ? "true" : "false"));
      $("#dm-keep-media").checked = s.keepMedia;
      $("#dm-keep-bg").checked = s.keepBgImages;
      $("#dm-keep-media").disabled = s.mode !== "smart";
      $("#dm-keep-bg").disabled = s.mode !== "smart";
      for (const sl of SLIDERS) {
        $(`#dm-${sl.key}`).value = String(s[sl.key]);
        $(`#dm-${sl.key}-val`).textContent = `${s[sl.key]}%`;
      }
    };

    const update = ({ save = true } = {}) => {
      if (on) applyDark(s);
      if (save) persist();
      render();
    };

    const setOn = async (next) => {
      on = next;
      if (on) {
        applyDark(s);
        if (remember) await writeSite(host, s);
        showToast("Dark mode on");
      } else {
        removeDark();
        await writeSite(host, null);
        showToast("Dark mode off", "off");
      }
      if (state.activeTool !== ID) return;
      render();
      renderSites();
    };

    toggle.onclick = () => setOn(!on);
    rememberBox.onchange = async () => {
      remember = rememberBox.checked;
      if (on) await writeSite(host, remember ? s : null);
      if (state.activeTool !== ID) return;
      render();
      renderSites();
    };
    slot.querySelectorAll("#dm-mode button").forEach((b) => {
      b.onclick = () => { s = { ...s, mode: b.dataset.mode }; update(); };
    });
    $("#dm-mode").addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      s = { ...s, mode: s.mode === "smart" ? "dim" : "smart" };
      update();
      const b = slot.querySelector(`#dm-mode button[data-mode="${s.mode}"]`);
      if (b) b.focus();
    });
    $("#dm-keep-media").onchange = (e) => { s = { ...s, keepMedia: e.target.checked }; update(); };
    $("#dm-keep-bg").onchange = (e) => { s = { ...s, keepBgImages: e.target.checked }; update(); };
    for (const sl of SLIDERS) {
      $(`#dm-${sl.key}`).oninput = (e) => { s = { ...s, [sl.key]: Number(e.target.value) }; update(); };
    }
    $("#dm-reset").onclick = () => { s = normalizeDark({ ...DARK_DEFAULTS, mode: s.mode }); update(); };
    $("#dm-presets").onclick = (e) => {
      const b = e.target.closest("[data-preset]");
      if (!b) return;
      const p = PRESETS.find((x) => x.id === b.dataset.preset);
      s = normalizeDark({ ...s, ...p.s });
      if (!on) { setOn(true); return; }
      update();
    };
    $("#dm-sites").onclick = async (e) => {
      const b = e.target.closest("[data-forget]");
      if (!b) return;
      const h = b.dataset.forget;
      if (h === host) {
        remember = false;
        if (on) { on = false; removeDark(); }
      }
      await writeSite(h, null);
      if (state.activeTool !== ID) return;
      render();
      renderSites();
      showToast(`Forgot ${h}`, "off");
    };

    trackListener(document, "keydown", (e) => {
      if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.code !== "KeyD") return;
      if (isTextEntry(e)) return;
      e.preventDefault();
      setOn(!on);
    }, true);

    render();
    renderSites();
  });
}
