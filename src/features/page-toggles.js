// Page Toggles: one-click switches that change how the page renders (CSS off,
// images off, hidden elements revealed, alt text labels, outlines, motion off,
// fixed/sticky bars hidden). Every switch records exactly what it changed and
// puts it back when it is turned off, and all of them turn off with the tool.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup, trackListener } from "../core/tool-manager.js";
import { isTypingTarget } from "../utils.js";
import { DEV_CSS, el, isolateKeys, toast } from "./dev/ui.js";

const ID = "page-toggles";
const MARK = "data-inspectr-toggle";
const HOST_ID = "super-webdev-hud-host";

// ---------------------------------------------------------------------------
// Helpers that remember and restore exactly
// ---------------------------------------------------------------------------

// Injected <style> tagged so "Disable all CSS" never disables our own sheets.
function addStyle(name, css) {
  const s = document.createElement("style");
  s.setAttribute(MARK, name);
  s.textContent = css;
  (document.head || document.documentElement).appendChild(s);
  return () => s.remove();
}

// Elements whose inline style another switch manages; "Disable all CSS" leaves
// their later style changes alone.
const touchedByToggles = new WeakSet();

// Records the original "style" / "hidden" attributes of elements we touch.
function attrRecorder({ shared = true } = {}) {
  const saved = new Map(); // el -> { style, hidden }
  return {
    remember(node) {
      if (saved.has(node)) return;
      if (shared) touchedByToggles.add(node);
      saved.set(node, {
        style: node.hasAttribute("style") ? node.getAttribute("style") : null,
        hidden: node.hasAttribute("hidden") ? node.getAttribute("hidden") : null,
      });
    },
    restore() {
      for (const [node, a] of saved) {
        // Read first: Chrome writes CSSOM changes back to the attribute lazily,
        // and an unsynced change would otherwise re-create style="" later.
        node.getAttribute("style");
        if (a.style === null) { node.style.cssText = ""; node.removeAttribute("style"); } else node.setAttribute("style", a.style);
        if (a.hidden === null) node.removeAttribute("hidden"); else node.setAttribute("hidden", a.hidden);
        if (shared) touchedByToggles.delete(node);
      }
      saved.clear();
    },
    get size() { return saved.size; },
  };
}

// Observers that react to page changes; records caused by our own switch
// operations are dropped (see ours()).
const observers = new Set();
function ours(fn) {
  try { return fn(); } finally { for (const o of observers) o.takeRecords(); }
}

const isOurs = (node) => node && (node.id === HOST_ID || (node.hasAttribute && node.hasAttribute(MARK)));

// Fixed-position overlay layer (inside the shadow root) that follows the page.
function overlayLayer(name) {
  const layer = document.createElement("div");
  layer.className = `dv-toggle-layer dv-toggle-${name}`;
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483639;";
  state.shadowRoot.appendChild(layer);
  return layer;
}

// ---------------------------------------------------------------------------
// The switches. Each on() returns its own off().
// ---------------------------------------------------------------------------

function disableCss() {
  const sheets = [];
  const rec = attrRecorder({ shared: false });
  const disableSheetsIn = () => {
    for (const node of document.querySelectorAll('style, link[rel~="stylesheet"]')) {
      if (isOurs(node)) continue;
      const sheet = node.sheet;
      if (sheet && !sheet.disabled && !sheets.includes(sheet)) { sheet.disabled = true; sheets.push(sheet); }
    }
  };
  disableSheetsIn();
  let adopted = null;
  try {
    if (document.adoptedStyleSheets && document.adoptedStyleSheets.length) {
      adopted = document.adoptedStyleSheets;
      document.adoptedStyleSheets = [];
    }
  } catch (e) { adopted = null; }
  const stripInline = (root) => {
    const nodes = root.querySelectorAll ? root.querySelectorAll("[style]") : [];
    for (const n of [root, ...nodes]) {
      if (!n.hasAttribute || !n.hasAttribute("style") || isOurs(n) || touchedByToggles.has(n) || n.closest(`#${HOST_ID}`)) continue;
      rec.remember(n);
      n.removeAttribute("style");
    }
  };
  stripInline(document.documentElement);
  // Sheets and inline styles added while the switch is on are disabled too.
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) if (n.nodeType === 1 && !isOurs(n)) { stripInline(n); }
      if (m.type === "attributes" && m.attributeName === "style" && !isOurs(m.target) && !touchedByToggles.has(m.target) && m.target.hasAttribute("style") && !m.target.closest(`#${HOST_ID}`)) {
        rec.remember(m.target);
        m.target.removeAttribute("style");
      }
    }
    disableSheetsIn();
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
  observers.add(mo);
  return () => {
    observers.delete(mo);
    mo.disconnect();
    for (const s of sheets) { try { s.disabled = false; } catch (e) {} }
    if (adopted) { try { document.adoptedStyleSheets = adopted; } catch (e) {} }
    rec.restore();
  };
}

function disableImages() {
  const off = addStyle("images", `
    img, picture, svg, image, input[type="image"], video[poster], object, embed { visibility: hidden !important; }
    *, *::before, *::after { background-image: none !important; }
    img { outline: 1px dashed rgba(14, 165, 233, 0.8) !important; outline-offset: -1px; }
  `);
  return off;
}

const SKIP_REVEAL = new Set(["HEAD", "SCRIPT", "STYLE", "LINK", "META", "TITLE", "TEMPLATE", "NOSCRIPT", "BASE", "SOURCE", "TRACK", "PARAM", "DATALIST", "OPTION", "OPTGROUP", "AREA", "MAP", "DIALOG", "SLOT"]);

function revealHidden() {
  const rec = attrRecorder();
  let count = 0;
  const all = document.body ? document.body.querySelectorAll("*") : [];
  const candidates = [];
  for (const n of all) {
    if (SKIP_REVEAL.has(n.tagName) || isOurs(n) || n.closest(`#${HOST_ID}`)) continue;
    if (n.tagName === "INPUT" && n.type === "hidden") continue;
    const cs = getComputedStyle(n);
    if (cs.display === "none" || cs.visibility === "hidden" || n.hasAttribute("hidden")) candidates.push([n, cs.display === "none" || n.hasAttribute("hidden"), cs.visibility === "hidden"]);
    if (candidates.length > 3000) break;
  }
  for (const [n, displayNone, invisible] of candidates) {
    // Skip elements inside a hidden ancestor we also reveal: revealing the
    // ancestor is enough, but their own display:none must go too.
    rec.remember(n);
    if (n.hasAttribute("hidden")) n.removeAttribute("hidden");
    if (displayNone) n.style.setProperty("display", "revert", "important");
    if (getComputedStyle(n).display === "none") n.style.setProperty("display", "block", "important");
    if (invisible) n.style.setProperty("visibility", "visible", "important");
    n.style.setProperty("outline", "2px dashed #f472b6", "important");
    n.style.setProperty("outline-offset", "-2px", "important");
    count++;
  }
  return { off: () => rec.restore(), count };
}

function altOverlays() {
  const layer = overlayLayer("alt");
  let raf = 0;
  const imgs = () => Array.from(document.images).filter((i) => !i.closest(`#${HOST_ID}`)).slice(0, 500);
  function draw() {
    raf = 0;
    layer.textContent = "";
    const vw = innerWidth, vh = innerHeight;
    for (const img of imgs()) {
      const r = img.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue;
      const has = img.hasAttribute("alt");
      const alt = img.getAttribute("alt") || "";
      const kind = !has ? "missing" : alt.trim() ? "ok" : "empty";
      const box = document.createElement("div");
      box.className = `dv-alt dv-alt-${kind}`;
      const colors = { ok: ["#5eead4", "rgba(4,34,29,0.92)", "#d1fae5"], empty: ["#fde047", "rgba(40,32,4,0.92)", "#fef9c3"], missing: ["#f472b6", "rgba(48,6,28,0.94)", "#fce7f3"] }[kind];
      box.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border:2px solid ${colors[0]};border-radius:2px;box-sizing:border-box;`;
      const label = document.createElement("div");
      label.style.cssText = `position:absolute;left:0;top:0;max-width:100%;padding:2px 6px;font:600 12px/1.4 system-ui,sans-serif;background:${colors[1]};color:${colors[2]};border-bottom-right-radius:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;`;
      label.textContent = kind === "ok" ? `alt: ${alt}` : kind === "empty" ? 'alt="" (decorative)' : "Missing alt";
      label.title = label.textContent;
      box.appendChild(label);
      layer.appendChild(box);
    }
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(draw); };
  draw();
  const listeners = [[window, "scroll", true], [window, "resize", false]];
  for (const [t, ev, cap] of listeners) t.addEventListener(ev, schedule, cap ? { capture: true, passive: true } : { passive: true });
  const timer = setInterval(schedule, 1000);
  const all = imgs();
  return {
    off: () => {
      for (const [t, ev, cap] of listeners) t.removeEventListener(ev, schedule, cap ? { capture: true } : undefined);
      clearInterval(timer);
      cancelAnimationFrame(raf);
      layer.remove();
    },
    stats: { total: all.length, missing: all.filter((i) => !i.hasAttribute("alt")).length, empty: all.filter((i) => i.hasAttribute("alt") && !i.getAttribute("alt").trim()).length },
  };
}

function outlineAll() {
  const colors = ["#5eead4", "#0ea5e9", "#f472b6", "#fde047", "#a78bfa", "#fb923c", "#6ee7a8"];
  const rules = colors.map((c, i) => `${"* ".repeat(i + 1)}{ outline: 1px solid ${c} !important; outline-offset: -1px !important; }`).join("\n");
  return addStyle("outline", `${rules}\n#${HOST_ID}, #${HOST_ID} * { outline: none !important; }`);
}

function stopMotion() {
  const offStyle = addStyle("motion", `
    *, *::before, *::after {
      animation-duration: 0.001ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important;
      transition-duration: 0.001ms !important; transition-delay: 0s !important; scroll-behavior: auto !important;
    }
    #${HOST_ID} { animation: none !important; }
  `);
  // Web Animations started by scripts (element.animate) pause too.
  const paused = [];
  try {
    for (const a of document.getAnimations()) {
      if (a.playState === "running" && !(a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest(`#${HOST_ID}`))) {
        if (typeof CSSAnimation !== "undefined" && a instanceof CSSAnimation) continue;
        if (typeof CSSTransition !== "undefined" && a instanceof CSSTransition) continue;
        a.pause();
        paused.push(a);
      }
    }
  } catch (e) {}
  // Autoplaying videos pause as well.
  const videos = [];
  for (const v of document.querySelectorAll("video")) {
    if (!v.paused) { try { v.pause(); videos.push(v); } catch (e) {} }
  }
  return () => {
    offStyle();
    for (const a of paused) { try { if (a.playState === "paused") a.play(); } catch (e) {} }
    for (const v of videos) { try { v.play().catch(() => {}); } catch (e) {} }
  };
}

function hideFixed() {
  const rec = attrRecorder();
  const hidden = new Set();
  const scan = () => {
    for (const n of document.body ? document.body.querySelectorAll("*") : []) {
      if (hidden.has(n) || isOurs(n) || n.closest(`#${HOST_ID}`)) continue;
      const pos = getComputedStyle(n).position;
      if (pos === "fixed" || pos === "sticky") {
        rec.remember(n);
        hidden.add(n);
        n.style.setProperty("visibility", "hidden", "important");
      }
    }
  };
  scan();
  // Cookie banners and chat bubbles often show up a few seconds later.
  const timer = setInterval(scan, 1500);
  const count = hidden.size;
  return { off: () => { clearInterval(timer); rec.restore(); }, count };
}

const TOGGLES = [
  { id: "css", label: "Disable all CSS", desc: "Stylesheets, <style> blocks and inline styles", key: "1", run: () => ({ off: disableCss() }) },
  { id: "images", label: "Disable images", desc: "Images, SVG, video posters and CSS backgrounds", key: "2", run: () => ({ off: disableImages() }) },
  { id: "hidden", label: "Show hidden elements", desc: "display:none, visibility:hidden and [hidden], outlined in pink", key: "3", run: () => { const r = revealHidden(); return { off: r.off, note: `${r.count} hidden element${r.count === 1 ? "" : "s"} revealed` }; } },
  { id: "alt", label: "Show alt text", desc: "Labels every image: alt text, decorative or missing", key: "4", run: () => { const r = altOverlays(); return { off: r.off, note: `${r.stats.total} images · ${r.stats.missing} missing alt · ${r.stats.empty} decorative` }; } },
  { id: "outline", label: "Outline all elements", desc: "Colour-coded by nesting depth", key: "5", run: () => ({ off: outlineAll() }) },
  { id: "motion", label: "Stop animations", desc: "Reduced-motion override: CSS animations, transitions, element.animate() and autoplay video", key: "6", run: () => ({ off: stopMotion() }) },
  { id: "fixed", label: "Hide fixed & sticky bars", desc: "Cookie banners, sticky headers, chat bubbles", key: "7", run: () => { const r = hideFixed(); return { off: r.off, note: `${r.count} fixed or sticky element${r.count === 1 ? "" : "s"} hidden` }; } },
];

export function setupPageToggles() {
  // Switches that are on, in the order they were turned on. Turning one off
  // unwinds the ones turned on after it (each restores exactly what it
  // recorded), then re-applies them, so the page always ends up exact.
  const stack = []; // [{ t, off }]
  const isOn = (id) => stack.some((x) => x.t.id === id);

  openDrawer(toolName(ID), "Switch page features on and off", `${DEV_CSS}<div class="dv" id="pt-root"></div>`, (slot) => {
    isolateKeys(slot);
    const root = slot.querySelector("#pt-root");
    const counter = el("span", { class: "dv-badge teal", id: "pt-count", text: "0 on" });
    const list = el("div", { class: "dv-list", id: "pt-list" });
    const switches = new Map();
    const noteOf = (id) => list.querySelector(`[data-note="${id}"]`);

    function sync() {
      for (const t of TOGGLES) switches.get(t.id).setAttribute("aria-checked", String(isOn(t.id)));
      counter.textContent = `${stack.length} on`;
      resetBtn.disabled = stack.length === 0;
    }

    function apply(t) {
      const r = t.run();
      stack.push({ t, off: r.off });
      const note = noteOf(t.id);
      if (note) note.textContent = r.note || "";
    }

    function set(t, on) {
      ours(() => setNow(t, on));
      sync();
    }

    function setNow(t, on) {
      if (on && !isOn(t.id)) {
        try { apply(t); } catch (e) { toast(`${t.label} couldn't run on this page`, "error"); }
      } else if (!on && isOn(t.id)) {
        const i = stack.findIndex((x) => x.t.id === t.id);
        const later = stack.splice(i + 1);
        for (const x of later.slice().reverse()) { try { x.off(); } catch (e) {} }
        const [mine] = stack.splice(i, 1);
        try { mine.off(); } catch (e) {}
        const note = noteOf(t.id);
        if (note) note.textContent = "";
        for (const x of later) { try { apply(x.t); } catch (e) {} }
      }
    }

    for (const t of TOGGLES) {
      const sw = el("button", { type: "button", class: "dv-switch", role: "switch", "aria-checked": "false", id: `pt-${t.id}`, "aria-labelledby": `pt-${t.id}-label` });
      sw.addEventListener("click", () => set(t, !isOn(t.id)));
      switches.set(t.id, sw);
      list.append(el("div", { class: "dv-item", style: "padding:9px 10px;display:flex;gap:10px;align-items:flex-start" },
        sw,
        el("div", { class: "dv-grow" },
          el("div", { class: "dv-row nowrap", style: "justify-content:space-between" },
            el("label", { id: `pt-${t.id}-label`, for: `pt-${t.id}`, style: "font-weight:600;cursor:pointer", text: t.label }),
            el("span", { class: "dv-kbd", title: `Press ${t.key} on the page`, text: t.key })),
          el("div", { class: "dv-muted", text: t.desc }),
          el("div", { class: "dv-muted", "data-note": t.id, style: "color:#99f6e4" }))));
    }

    const resetBtn = el("button", { type: "button", class: "dv-btn", id: "pt-reset", text: "Turn all off", onclick: () => { unwindAll(); sync(); toast("Page restored"); } });

    root.append(
      el("div", { class: "dv-row" }, counter, el("span", { class: "dv-muted dv-grow", text: "Everything is undone when you switch it off or close the tool." }), resetBtn),
      list,
      el("div", { class: "dv-muted" }, "Shortcuts: press ", el("span", { class: "dv-kbd", text: "1" }), "–", el("span", { class: "dv-kbd", text: "7" }), " on the page to flip a switch."),
    );
    sync();

    // Number keys flip switches while the tool is open (not while typing).
    trackListener(document, "keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTypingTarget(e)) return;
      const t = TOGGLES.find((x) => x.key === e.key);
      if (!t) return;
      e.preventDefault();
      set(t, !isOn(t.id));
    });
  });

  function unwindAll() {
    ours(() => { for (const x of stack.splice(0).reverse()) { try { x.off(); } catch (e) {} } });
    if (state.shadowRoot) state.shadowRoot.querySelectorAll("[data-note]").forEach((n) => { n.textContent = ""; });
  }
  registerCleanup(unwindAll);
}
