(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res, err) => function __init() {
    if (err) throw err[0];
    try {
      return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
    } catch (e) {
      throw err = [e], e;
    }
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // src/state.js
  var state;
  var init_state = __esm({
    "src/state.js"() {
      state = {
        isSidebarOpen: false,
        activeTool: null,
        // "css-inspector", "live-text-editor", etc.
        sidebarEl: null,
        drawerEl: null,
        shadowRoot: null,
        hostDiv: null,
        hostEl: null,
        toastEl: null,
        sidebarVisible: false,
        sidebarPosition: "right",
        // Teardown callbacks registered by the active tool (see registerCleanup).
        toolCleanups: [],
        customStyleElement: null,
        paletteReturnFocus: null,
        eyeDropperOpen: false,
        // Tool specific state
        hoverEl: null,
        highlightOverlay: null,
        originalStyles: /* @__PURE__ */ new WeakMap(),
        originalText: /* @__PURE__ */ new WeakMap(),
        selectedElementForCss: null,
        activeInspectorTab: "all",
        outlinerColor: "rgba(184, 163, 252, 0.65)",
        // Responsive Viewer
        activeListeners: [],
        activeIFrames: [],
        deviceList: [],
        // Ruler
        rulerCanvas: null,
        disabledStyles: /* @__PURE__ */ new WeakMap(),
        disabledStyleValues: /* @__PURE__ */ new WeakMap(),
        // Font Changer: original page body font, restored on deactivate
        originalBodyFont: void 0,
        // Move Element: original inline transform per element (for accurate reset)
        moveOriginalTransforms: /* @__PURE__ */ new WeakMap(),
        selectedElementForMove: null,
        // Undo stacks for various tools
        undoStacks: {
          textEdits: [],
          deletedElements: [],
          movedElements: [],
          swappedImages: []
        }
      };
    }
  });

  // src/utils.js
  function formatElementSelector(el) {
    if (!el) return "";
    const tagName = el.tagName.toLowerCase();
    let idAttr = el.id ? `#${el.id}` : "";
    let classesAttr = "";
    if (el.classList && el.classList.length > 0) {
      const cls = Array.from(el.classList).filter((c) => typeof c === "string" && c.trim() && !c.startsWith("super-webdev-")).join(".");
      if (cls) classesAttr = `.${cls}`;
    }
    let selector = `${tagName}${idAttr}${classesAttr}`;
    if (selector.length > 30) {
      selector = selector.substring(0, 30) + "...";
    }
    return selector;
  }
  function getFirstFontFamily(fontFamilyStr) {
    if (!fontFamilyStr) return "sans-serif";
    const first = fontFamilyStr.split(",")[0].trim();
    return first.replace(/['"]/g, "");
  }
  function hexToRgb(hex) {
    let c = hex.replace(/^#/, "");
    if (c.length === 3) c = c.split("").map((x) => x + x).join("");
    const num = parseInt(c, 16);
    return { r: num >> 16 & 255, g: num >> 8 & 255, b: num & 255 };
  }
  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;
    if (max === min) {
      h = s = 0;
    } else {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r:
          h = (g - b) / d + (g < b ? 6 : 0);
          break;
        case g:
          h = (b - r) / d + 2;
          break;
        case b:
          h = (r - g) / d + 4;
          break;
      }
      h /= 6;
    }
    return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
  }
  function extractColor(propName, value) {
    if (!value) return null;
    if (propName === "color" || propName === "background-color") {
      return value;
    }
    const match = value.match(/(rgba?\(.*?\)|#[0-9a-fA-F]{3,8})/);
    return match ? match[0] : null;
  }
  function escapeHTML(str) {
    if (!str) return "";
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  }
  function parseColor(str) {
    if (!str) return null;
    const s = String(str).trim();
    let m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
    if (m) {
      let a = m[4] === void 0 ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      return { r: Math.round(+m[1]), g: Math.round(+m[2]), b: Math.round(+m[3]), a: isNaN(a) ? 1 : a };
    }
    m = s.match(/^#([0-9a-f]{3,8})$/i);
    if (m) {
      let h = m[1];
      if (h.length === 3 || h.length === 4) h = h.split("").map((x) => x + x).join("");
      if (h.length !== 6 && h.length !== 8) return null;
      const n = (i) => parseInt(h.slice(i, i + 2), 16);
      return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? Math.round(n(6) / 255 * 100) / 100 : 1 };
    }
    return null;
  }
  function toHex(c) {
    const hx = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
    let out = `#${hx(c.r)}${hx(c.g)}${hx(c.b)}`;
    if (c.a !== void 0 && c.a < 1) out += hx(Math.round(c.a * 255));
    return out.toUpperCase();
  }
  function formatColor(str, fmt) {
    const c = parseColor(str);
    if (!c) return String(str || "");
    if (fmt === "hex") return toHex(c);
    if (fmt === "hsl") {
      const h = rgbToHsl(c.r, c.g, c.b);
      return c.a < 1 ? `hsla(${h.h}, ${h.s}%, ${h.l}%, ${c.a})` : `hsl(${h.h}, ${h.s}%, ${h.l}%)`;
    }
    return c.a < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})` : `rgb(${c.r}, ${c.g}, ${c.b})`;
  }
  function isTypingTarget(e) {
    const t = e.composedPath && e.composedPath()[0] || e.target;
    if (!t || t.nodeType !== 1) return false;
    const tag = t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    return !!t.isContentEditable && t !== document.body && t !== document.documentElement;
  }
  function cssUrl(url) {
    return `url("${String(url).replace(/["\\\n\r]/g, (c) => encodeURIComponent(c))}")`;
  }
  function safeImageUrl(raw) {
    if (!raw) return null;
    try {
      const u = new URL(String(raw).trim(), document.baseURI);
      if (u.protocol === "http:" || u.protocol === "https:" || u.protocol === "blob:") return u.href;
      if (u.protocol === "data:" && /^data:image\//i.test(u.href)) return u.href;
    } catch (e) {
    }
    return null;
  }
  function luminance({ r, g, b }) {
    const ch = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  }
  function contrastRatio(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  function blendOver(top, bottom) {
    const a = top.a === void 0 ? 1 : top.a;
    return {
      r: Math.round(top.r * a + bottom.r * (1 - a)),
      g: Math.round(top.g * a + bottom.g * (1 - a)),
      b: Math.round(top.b * a + bottom.b * (1 - a)),
      a: 1
    };
  }
  function hslToRgb(h, s, l) {
    s /= 100;
    l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
  }
  function parseAnyColor(str) {
    if (!str) return null;
    const direct = parseColor(str);
    if (direct) return direct;
    const s = String(str).trim();
    const m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
    if (m) {
      const rgb = hslToRgb(+m[1], +m[2], +m[3]);
      let a = m[4] === void 0 ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      return { ...rgb, a: isNaN(a) ? 1 : a };
    }
    if (!/^[a-z]+$/i.test(s)) return null;
    try {
      if (!colorCanvasCtx) colorCanvasCtx = document.createElement("canvas").getContext("2d");
      colorCanvasCtx.fillStyle = "#010203";
      colorCanvasCtx.fillStyle = s;
      const out = colorCanvasCtx.fillStyle;
      if (out === "#010203" && s.toLowerCase() !== "#010203") return null;
      return parseColor(out);
    } catch (e) {
      return null;
    }
  }
  function colorTokens(value) {
    if (!value || value === "none") return [];
    const out = [];
    const re2 = /(rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]{3,8}\b)/gi;
    let m;
    while (m = re2.exec(value)) {
      const c = parseAnyColor(m[1]);
      if (c) out.push(c);
    }
    return out;
  }
  function fmtPx(v) {
    const r = Math.round(v * 2) / 2;
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }
  function runInIdleChunks(work, { signal } = {}) {
    return new Promise((resolve) => {
      const ric = window.requestIdleCallback ? (fn) => window.requestIdleCallback(fn, { timeout: 60 }) : (fn) => setTimeout(() => fn({ timeRemaining: () => 12, didTimeout: true }), 0);
      const step = (deadline) => {
        if (signal && signal.aborted) return resolve(false);
        let done = false;
        try {
          done = work(deadline);
        } catch (e) {
          done = true;
        }
        if (done) resolve(true);
        else ric(step);
      };
      ric(step);
    });
  }
  function hasOwnText(el) {
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 && n.data.trim()) return true;
    }
    return false;
  }
  function copyText(text, toast, okMsg) {
    const done = () => toast && toast(okMsg || "Copied to clipboard");
    const fail = () => toast && toast("Clipboard access was blocked on this page");
    try {
      return navigator.clipboard.writeText(text).then(done, fail);
    } catch (e) {
      fail();
      return Promise.resolve();
    }
  }
  function uniqueSelector(el) {
    if (!el || el.nodeType !== 1) return "";
    const esc = (v) => window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/[^\w-]/g, "\\$&");
    const root = el.getRootNode ? el.getRootNode() : document;
    const scope = root && root.querySelectorAll ? root : document;
    const isUnique = (sel) => {
      try {
        const found = scope.querySelectorAll(sel);
        return found.length === 1 && found[0] === el;
      } catch (e) {
        return false;
      }
    };
    const classesOf = (node2) => Array.from(node2.classList || []).filter((c) => typeof c === "string" && c.trim() && !c.startsWith("super-webdev-") && c !== "exported-element").map((c) => `.${esc(c)}`);
    if (el.id && isUnique(`#${esc(el.id)}`)) return `#${esc(el.id)}`;
    const tag = el.localName;
    const cls = classesOf(el);
    for (let i = 1; i <= Math.min(cls.length, 3); i++) {
      const sel = `${tag}${cls.slice(0, i).join("")}`;
      if (isUnique(sel)) return sel;
    }
    if (isUnique(tag)) return tag;
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      if (node !== el && node.id && isUnique(`#${esc(node.id)}`)) {
        parts.unshift(`#${esc(node.id)}`);
        break;
      }
      let step = node.localName;
      const c = classesOf(node);
      if (c.length) step += c[0];
      const parent = node.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((s) => s.localName === node.localName);
        if (same.length > 1) step += `:nth-of-type(${same.indexOf(node) + 1})`;
      }
      parts.unshift(step);
      const sel = parts.join(" > ");
      if (isUnique(sel)) return sel;
      node = parent;
    }
    return parts.join(" > ");
  }
  var colorCanvasCtx;
  var init_utils = __esm({
    "src/utils.js"() {
      colorCanvasCtx = null;
    }
  });

  // src/settings-store.js
  function initSettings() {
    if (initialised) return;
    initialised = true;
    try {
      chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS), (res) => {
        if (chrome.runtime.lastError || !res) return;
        for (const key of Object.keys(DEFAULT_SETTINGS)) {
          if (res[key] !== void 0) current[key] = res[key];
        }
      });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        for (const [key, change] of Object.entries(changes)) {
          if (!(key in DEFAULT_SETTINGS)) continue;
          current[key] = change.newValue === void 0 ? DEFAULT_SETTINGS[key] : change.newValue;
        }
      });
    } catch (e) {
    }
  }
  function getSetting(key) {
    return key in current ? current[key] : void 0;
  }
  var DEFAULT_SETTINGS, current, initialised;
  var init_settings_store = __esm({
    "src/settings-store.js"() {
      DEFAULT_SETTINGS = {
        // Off by default: the sidebar opens on demand (toolbar popup, keyboard
        // command, command palette) instead of appearing on every site.
        autoShowSidebar: false,
        sidebarPosition: "right",
        colorFormat: "rgb",
        colorAutoCopy: true,
        extractBgImages: true,
        extractMetaTags: true,
        screenshotFormat: "png",
        screenshotAutoDownload: true,
        exportInlineCSS: true,
        cssHighlightBoxModel: true,
        deleteConfirm: true
      };
      current = { ...DEFAULT_SETTINGS };
      initialised = false;
    }
  });

  // src/ui/highlight.js
  function boxLayer(name) {
    const key = name === "margin" ? "boxMarginEl" : "boxPaddingEl";
    if (state[key] && state[key].isConnected) return state[key];
    const el = document.createElement("div");
    el.className = `highlight-box-${name}`;
    el.style.cssText = "position:fixed; pointer-events:none; display:none; box-sizing:border-box; z-index:2147483646; border-style:solid; border-color:" + (name === "margin" ? "rgba(246, 178, 107, 0.45)" : "rgba(147, 196, 125, 0.45)") + ";";
    state.shadowRoot.appendChild(el);
    state[key] = el;
    return el;
  }
  function hideBoxModel() {
    if (state.boxMarginEl) state.boxMarginEl.style.display = "none";
    if (state.boxPaddingEl) state.boxPaddingEl.style.display = "none";
  }
  function showBoxModel(element) {
    if (!state.shadowRoot || !element || !element.getBoundingClientRect) return;
    if (state.activeTool !== "css-inspector" || !getSetting("cssHighlightBoxModel")) {
      hideBoxModel();
      return;
    }
    const cs = window.getComputedStyle(element);
    const r = element.getBoundingClientRect();
    const px = (v) => Math.max(0, parseFloat(v) || 0);
    const m = { t: px(cs.marginTop), r: px(cs.marginRight), b: px(cs.marginBottom), l: px(cs.marginLeft) };
    const bw = { t: px(cs.borderTopWidth), r: px(cs.borderRightWidth), b: px(cs.borderBottomWidth), l: px(cs.borderLeftWidth) };
    const p = { t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom), l: px(cs.paddingLeft) };
    const mEl = boxLayer("margin");
    Object.assign(mEl.style, {
      display: m.t || m.r || m.b || m.l ? "block" : "none",
      left: `${r.left - m.l}px`,
      top: `${r.top - m.t}px`,
      width: `${r.width + m.l + m.r}px`,
      height: `${r.height + m.t + m.b}px`,
      borderWidth: `${m.t}px ${m.r}px ${m.b}px ${m.l}px`
    });
    const pEl = boxLayer("padding");
    Object.assign(pEl.style, {
      display: p.t || p.r || p.b || p.l ? "block" : "none",
      left: `${r.left + bw.l}px`,
      top: `${r.top + bw.t}px`,
      width: `${Math.max(0, r.width - bw.l - bw.r)}px`,
      height: `${Math.max(0, r.height - bw.t - bw.b)}px`,
      borderWidth: `${p.t}px ${p.r}px ${p.b}px ${p.l}px`
    });
  }
  function showHighlight(rect, labelText, customColor = null) {
    if (!ensureHUD()) return;
    hideBoxModel();
    state.highlightOverlay.style.top = `${rect.top}px`;
    state.highlightOverlay.style.left = `${rect.left}px`;
    state.highlightOverlay.style.width = `${rect.width}px`;
    state.highlightOverlay.style.height = `${rect.height}px`;
    state.highlightOverlay.style.display = "block";
    if (customColor) {
      state.highlightOverlay.style.borderColor = customColor;
      if (/^#[0-9a-fA-F]{6}$/.test(customColor)) {
        state.highlightOverlay.style.backgroundColor = `${customColor}1a`;
      } else {
        state.highlightOverlay.style.backgroundColor = "rgba(184, 163, 252, 0.08)";
      }
      state.highlightLabel.style.backgroundColor = customColor;
    } else {
      const defaultBorder = state.activeTool === "css-inspector" ? "#4ade80" : "var(--accent-purple)";
      const defaultBg = state.activeTool === "css-inspector" ? "rgba(74, 222, 128, 0.05)" : "rgba(184, 163, 252, 0.08)";
      state.highlightOverlay.style.borderColor = defaultBorder;
      state.highlightOverlay.style.backgroundColor = defaultBg;
      state.highlightLabel.style.backgroundColor = "var(--accent-purple)";
    }
    if (state.activeTool === "css-inspector") {
      state.highlightOverlay.classList.add("show-guides");
      state.highlightLabel.style.display = "none";
    } else {
      state.highlightOverlay.classList.remove("show-guides");
      state.highlightLabel.textContent = labelText;
      state.highlightLabel.style.top = `${Math.max(rect.top - 20, 2)}px`;
      state.highlightLabel.style.left = `${rect.left}px`;
      state.highlightLabel.style.display = "block";
    }
  }
  function isHUDElement(el) {
    if (!el || !state.hostEl) return false;
    if (el === state.hostEl || state.hostEl.contains(el)) return true;
    return false;
  }
  function hideHighlight() {
    if (state.highlightOverlay) {
      state.highlightOverlay.style.display = "none";
      state.highlightOverlay.classList.remove("show-guides");
    }
    if (state.highlightLabel) {
      state.highlightLabel.style.display = "none";
    }
    if (state.inspectorTooltip) {
      state.inspectorTooltip.style.display = "none";
    }
    hideBoxModel();
  }
  function updateInspectorTooltip(element, clientX, clientY) {
    if (!state.inspectorTooltip) return;
    const computed = window.getComputedStyle(element);
    const parentSel = element.parentElement ? formatElementSelector(element.parentElement) : "";
    const activeSel = formatElementSelector(element);
    const childSel = element.firstElementChild ? formatElementSelector(element.firstElementChild) : "";
    let hierarchyHTML = "";
    if (parentSel) {
      hierarchyHTML += `<div style="margin-bottom: 2px;">${escapeHTML(parentSel)}</div>`;
      hierarchyHTML += `<div class="tooltip-hierarchy-active">\u2514 ${escapeHTML(activeSel)}</div>`;
    } else {
      hierarchyHTML += `<div class="tooltip-hierarchy-active">${escapeHTML(activeSel)}</div>`;
    }
    if (childSel) {
      hierarchyHTML += `<div style="margin-top: 2px; color: rgba(255,255,255,0.3);">\u2514 ${escapeHTML(childSel)}</div>`;
    }
    const tagName = escapeHTML(element.tagName.toLowerCase());
    const rect = element.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    const dimsHTML = `
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="display:inline-block; vertical-align:middle; margin-right:5px; opacity:0.75;">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <rect x="8" y="8" width="8" height="8" rx="1" fill="currentColor" opacity="0.3" />
      </svg>
      <span>${width} \xD7 ${height}</span>
    `;
    const firstFont = getFirstFontFamily(computed.fontFamily);
    const fontSize = computed.fontSize;
    const fontWeight = computed.fontWeight;
    const fontHTML = `
      <span style="font-family: serif; font-weight: 800; font-size: 11px; margin-right: 6px; color: rgba(255, 255, 255, 0.45); display: inline-block;">A</span>
      <span>${escapeHTML(firstFont)} ${escapeHTML(fontSize)} \xB7 ${escapeHTML(fontWeight)}</span>
    `;
    const propsToShow = [];
    const isZeroOrNone = (val) => !val || val === "0px" || val === "none" || val === "0px 0px" || val === "0px 0px 0px 0px" || val === "normal";
    propsToShow.push({ name: "color", value: computed.color });
    const bgCol = computed.backgroundColor;
    if (bgCol && bgCol !== "rgba(0, 0, 0, 0)" && bgCol !== "transparent") {
      propsToShow.push({ name: "background-color", value: bgCol });
    }
    const disp = computed.display;
    if (disp && disp !== "block" && disp !== "inline") {
      propsToShow.push({ name: "display", value: disp });
      if (disp.includes("flex") || disp.includes("grid")) {
        const fd = computed.flexDirection;
        if (fd && fd !== "row") propsToShow.push({ name: "flex-direction", value: fd });
        const ai = computed.alignItems;
        if (ai && ai !== "normal" && ai !== "stretch") propsToShow.push({ name: "align-items", value: ai });
        const jc = computed.justifyContent;
        if (jc && jc !== "normal" && jc !== "start" && jc !== "flex-start") propsToShow.push({ name: "justify-content", value: jc });
        const gap = computed.gap;
        if (gap && !isZeroOrNone(gap)) propsToShow.push({ name: "gap", value: gap });
      }
    }
    const pos = computed.position;
    if (pos && pos !== "static") {
      propsToShow.push({ name: "position", value: pos });
      const zIndex = computed.zIndex;
      if (zIndex && zIndex !== "auto") propsToShow.push({ name: "z-index", value: zIndex });
    }
    const margin = computed.margin;
    if (margin && !isZeroOrNone(margin)) propsToShow.push({ name: "margin", value: margin });
    const padding = computed.padding;
    if (padding && !isZeroOrNone(padding)) propsToShow.push({ name: "padding", value: padding });
    const borderStyle = computed.borderStyle;
    const borderWidth = computed.borderWidth;
    const borderColor = computed.borderColor;
    if (borderStyle && borderStyle !== "none" && borderWidth && borderWidth !== "0px") {
      propsToShow.push({ name: "border", value: `${borderWidth} ${borderStyle} ${borderColor}` });
    }
    const borderRadius = computed.borderRadius;
    if (borderRadius && !isZeroOrNone(borderRadius)) propsToShow.push({ name: "border-radius", value: borderRadius });
    const ff = computed.fontFamily;
    if (ff) {
      const ffTrunc = ff.length > 25 ? ff.substring(0, 25) + "..." : ff;
      propsToShow.push({ name: "font-family", value: ffTrunc });
    }
    const lh = computed.lineHeight;
    if (lh && lh !== "normal") propsToShow.push({ name: "line-height", value: lh });
    const bs = computed.boxSizing;
    if (bs) propsToShow.push({ name: "box-sizing", value: bs });
    const wfs = computed.webkitFontSmoothing || computed.getPropertyValue("-webkit-font-smoothing");
    if (wfs && wfs !== "auto") propsToShow.push({ name: "-webkit-font-smoothing", value: wfs });
    propsToShow.sort((a, b) => a.name.localeCompare(b.name));
    let cssHTML = "";
    propsToShow.forEach((prop) => {
      const colorVal = extractColor(prop.name, prop.value);
      const swatch = colorVal ? `<span class="css-p-swatch" data-swatch="${escapeHTML(colorVal)}"></span>` : "";
      cssHTML += `
        <div class="css-p-row">
          <span class="css-p-name">${escapeHTML(prop.name)}</span>: <span class="css-p-value">${swatch}${escapeHTML(prop.value)}</span>;
        </div>
      `;
    });
    state.inspectorTooltip.innerHTML = `
      <div class="tooltip-hierarchy">${hierarchyHTML}</div>
      <div class="tooltip-meta">
        <div class="tooltip-tag">${tagName}</div>
        <div class="tooltip-meta-row">${dimsHTML}</div>
        <div class="tooltip-meta-row">${fontHTML}</div>
      </div>
      <div class="tooltip-css-block">${cssHTML}</div>
      <div class="tooltip-footer">${state.selectedElementForCss ? "Click to lock another \xB7 \u2191\u2193 parent/child \xB7 Esc to unlock" : "Click to lock \xB7 Esc to exit"}</div>
    `;
    state.inspectorTooltip.querySelectorAll("[data-swatch]").forEach((sw) => {
      sw.style.backgroundColor = sw.getAttribute("data-swatch");
    });
    showBoxModel(element);
    state.inspectorTooltip.style.display = "block";
    const tooltipWidth = 290;
    const tooltipHeight = state.inspectorTooltip.offsetHeight || 280;
    const marginOffset = 15;
    let x = clientX + marginOffset;
    let y = clientY + marginOffset;
    if (x + tooltipWidth > window.innerWidth) {
      x = clientX - tooltipWidth - marginOffset;
    }
    if (y + tooltipHeight > window.innerHeight) {
      y = clientY - tooltipHeight - marginOffset;
    }
    x = Math.max(5, x);
    y = Math.max(5, y);
    state.inspectorTooltip.style.left = `${x}px`;
    state.inspectorTooltip.style.top = `${y}px`;
  }
  var init_highlight = __esm({
    "src/ui/highlight.js"() {
      init_state();
      init_hud();
      init_utils();
      init_settings_store();
    }
  });

  // src/ui/multi-outline.js
  function layer() {
    if (!state.shadowRoot) return null;
    let el = state.shadowRoot.getElementById(LAYER_ID);
    if (!el) {
      el = document.createElement("div");
      el.id = LAYER_ID;
      el.style.cssText = "position:fixed; inset:0; pointer-events:none; z-index:2147483640;";
      state.shadowRoot.appendChild(el);
    }
    return el;
  }
  function showOutlines(items, { color = "#f472b6", numbered = false } = {}) {
    const root = layer();
    if (!root) return;
    root.textContent = "";
    const vw = window.innerWidth, vh = window.innerHeight;
    items.forEach((item, i) => {
      const el = item.el || item;
      if (!el || !el.isConnected || !el.getBoundingClientRect) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) return;
      const c = item.color || color;
      const box = document.createElement("div");
      box.className = "sdp-outline-box";
      box.style.cssText = "position:fixed; box-sizing:border-box; pointer-events:none; border:2px solid; border-radius:2px;";
      box.style.left = `${r.left}px`;
      box.style.top = `${r.top}px`;
      box.style.width = `${Math.max(r.width, 2)}px`;
      box.style.height = `${Math.max(r.height, 2)}px`;
      box.style.borderColor = c;
      if (numbered) {
        const badge = document.createElement("div");
        badge.className = "sdp-outline-badge";
        badge.textContent = item.label != null ? String(item.label) : String(i + 1);
        badge.style.cssText = "position:absolute; top:-10px; left:-10px; min-width:18px; height:18px; padding:0 4px; border-radius:9px; font:700 10px/18px system-ui, sans-serif; color:#fff; text-align:center; box-shadow:0 1px 4px rgba(0,0,0,0.4);";
        badge.style.backgroundColor = c;
        box.appendChild(badge);
      }
      root.appendChild(box);
    });
  }
  function hideOutlines() {
    const el = state.shadowRoot && state.shadowRoot.getElementById(LAYER_ID);
    if (el) el.remove();
  }
  var LAYER_ID;
  var init_multi_outline = __esm({
    "src/ui/multi-outline.js"() {
      init_state();
      LAYER_ID = "sdp-multi-outline-layer";
    }
  });

  // src/ui/drawer.js
  function onDrawerCloseClick() {
    if (state.activeTool) {
      deactivateCurrentTool();
    } else {
      closeDrawer();
    }
  }
  function resetDrawerHeader() {
    if (!state.drawerEl) return;
    const titleSlot = state.shadowRoot.getElementById("drawer-title-slot");
    if (titleSlot) return;
    const header = state.drawerEl.querySelector(".drawer-header");
    if (header) {
      header.innerHTML = `
      <div>
        <h3 class="drawer-title" id="drawer-title-slot">Tool Details</h3>
        <div class="drawer-subtitle" id="drawer-sub-slot">Select a tool to display diagnostics</div>
      </div>
      <button class="drawer-close" id="drawer-close-btn" aria-label="Close panel" title="Close (Esc)">&times;</button>
    `;
      header.querySelector("#drawer-close-btn").onclick = onDrawerCloseClick;
    }
  }
  function openDrawer(title, subtitle, contentHTML, onRender = null) {
    if (!ensureHUD()) return;
    resetDrawerHeader();
    state.shadowRoot.getElementById("drawer-title-slot").textContent = title;
    state.shadowRoot.getElementById("drawer-sub-slot").textContent = subtitle;
    const slot = state.shadowRoot.getElementById("drawer-content-slot");
    slot.innerHTML = contentHTML;
    state.drawerEl.classList.add("visible");
    state.drawerEl.setAttribute("aria-label", title);
    if (onRender) onRender(slot);
  }
  function closeDrawer() {
    if (state.drawerEl) {
      state.drawerEl.classList.remove("visible");
    }
  }
  var init_drawer = __esm({
    "src/ui/drawer.js"() {
      init_state();
      init_hud();
      init_tool_manager();
    }
  });

  // src/ui/toast.js
  function showToast(msg, kind = "ok") {
    if (!state.hostEl || !state.shadowRoot || !state.toastEl) return;
    const txt = state.shadowRoot.getElementById("toast-text-slot");
    if (!txt) return;
    txt.textContent = msg;
    state.toastEl.dataset.kind = kind === "off" || kind === "error" ? kind : "ok";
    state.toastEl.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = null;
      if (state.toastEl) state.toastEl.classList.remove("visible");
    }, 2500);
  }
  function clearToastTimer() {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  var toastTimer;
  var init_toast = __esm({
    "src/ui/toast.js"() {
      init_state();
      toastTimer = null;
    }
  });

  // src/features/css-inspector.js
  function inspectorGuideHTML() {
    return `
    <div class="audit-card" id="inspector-hint-card">
      <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display: flex; align-items: center; gap: 6px;">
        <span>\u{1F50D}</span> Element Selector Active
      </div>
      <p class="audit-card-desc" style="margin: 0;">
        Hover over any element on the page to see its outline. Click to lock it and edit its styles here.
      </p>
    </div>
    <div id="inspector-element-details" style="display: none;"></div>
  `;
  }
  function setHintVisible(visible) {
    if (!state.shadowRoot) return;
    const hint = state.shadowRoot.getElementById("inspector-hint-card");
    if (hint) hint.style.display = visible ? "" : "none";
  }
  function setupCSSInspector() {
    const guideHTML = inspectorGuideHTML();
    openDrawer("CSS Inspector", "Computed values & Live CSS overrides", guideHTML);
    const drawerHeader = state.drawerEl.querySelector(".drawer-header");
    drawerHeader.innerHTML = `
      <div style="display: flex; align-items: center; gap: 8px;">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
        <h3 class="drawer-title" style="margin:0; font-size:15px; background:none; -webkit-text-fill-color:var(--text-primary); color:var(--text-primary);">CSS Inspector</h3>
        <div style="width:6px; height:6px; background:#4ade80; border-radius:50%; box-shadow:0 0 8px #4ade80;"></div>
      </div>
      <div style="display:flex; align-items:center; gap:12px;">
        <button class="drawer-close" id="drawer-close-btn" aria-label="Close CSS Inspector" title="Close (Esc)">&times;</button>
      </div>
    `;
    drawerHeader.querySelector("#drawer-close-btn").onclick = deactivateCurrentTool;
    trackListener(document, "mouseover", (e) => {
      if (isHUDElement(e.target) || e.target === document.body || e.target === document.documentElement) return;
      const rect = e.target.getBoundingClientRect();
      showHighlight(rect, "");
      updateInspectorTooltip(e.target, e.clientX, e.clientY);
    }, true);
    trackListener(document, "mousemove", (e) => {
      if (isHUDElement(e.target) || e.target === document.body || e.target === document.documentElement) {
        if (state.inspectorTooltip) {
          state.inspectorTooltip.style.display = "none";
        }
        return;
      }
      const rect = e.target.getBoundingClientRect();
      showHighlight(rect, "");
      updateInspectorTooltip(e.target, e.clientX, e.clientY);
    }, true);
    trackListener(document, "mouseout", (e) => {
      if (isHUDElement(e.target)) return;
      if (state.selectedElementForCss) {
        const rect = state.selectedElementForCss.getBoundingClientRect();
        showHighlight(rect, "");
      } else {
        hideHighlight();
      }
      if (state.inspectorTooltip) {
        state.inspectorTooltip.style.display = "none";
      }
    }, true);
    trackListener(document, "click", (e) => {
      if (isHUDElement(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      state.selectedElementForCss = e.target;
      const existingSlot = state.shadowRoot.getElementById("inspector-element-details");
      if (!existingSlot) {
        const guideHTML2 = inspectorGuideHTML();
        openDrawer("CSS Inspector", "Computed values & Live CSS overrides", guideHTML2);
      } else {
        if (state.drawerEl && !state.drawerEl.classList.contains("visible")) {
          state.drawerEl.classList.add("visible");
        }
      }
      renderCSSDetailsInDrawer();
      const rect = e.target.getBoundingClientRect();
      showHighlight(rect, "");
      updateInspectorTooltip(e.target, e.clientX, e.clientY);
    }, true);
    trackListener(document, "keydown", (e) => {
      if (state.activeTool !== "css-inspector") return;
      if (isTypingTarget(e)) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openCommandPalette();
        return;
      }
      if (!state.selectedElementForCss) return;
      let target = state.selectedElementForCss;
      let nextEl = null;
      if (e.key === "ArrowUp") {
        nextEl = target.parentElement;
        if (nextEl && nextEl !== document.body && nextEl !== document.documentElement && !isHUDElement(nextEl)) {
          e.preventDefault();
          state.selectedElementForCss = nextEl;
          renderCSSDetailsInDrawer();
          const rect = nextEl.getBoundingClientRect();
          showHighlight(rect, "");
          if (state.inspectorTooltip) {
            state.inspectorTooltip.style.display = "none";
          }
        }
      } else if (e.key === "ArrowDown") {
        nextEl = target.firstElementChild;
        if (nextEl && !isHUDElement(nextEl)) {
          e.preventDefault();
          state.selectedElementForCss = nextEl;
          renderCSSDetailsInDrawer();
          const rect = nextEl.getBoundingClientRect();
          showHighlight(rect, "");
          if (state.inspectorTooltip) {
            state.inspectorTooltip.style.display = "none";
          }
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        markKeyHandled(e);
        state.selectedElementForCss = null;
        hideHighlight();
        const detailsSlot = state.shadowRoot.getElementById("inspector-element-details");
        if (detailsSlot) detailsSlot.style.display = "none";
        setHintVisible(true);
        if (state.inspectorTooltip) state.inspectorTooltip.style.display = "none";
      }
    });
  }
  function parseValAndUnit(valStr) {
    if (!valStr) return { value: 0, unit: "px" };
    const match = String(valStr).trim().match(/^([\d.]+)([a-zA-Z%]*)$/);
    if (match) {
      return { value: parseFloat(match[1]), unit: match[2] || "px" };
    }
    const valOnly = parseFloat(valStr);
    return { value: isNaN(valOnly) ? 0 : valOnly, unit: "px" };
  }
  function renderCSSDetailsInDrawer() {
    const el = state.selectedElementForCss;
    if (!el || !state.drawerEl) return;
    let detailsSlot = state.shadowRoot.getElementById("inspector-element-details");
    if (!detailsSlot) {
      const guideHTML = inspectorGuideHTML();
      openDrawer("CSS Inspector", "Computed values & Live CSS overrides", guideHTML);
      detailsSlot = state.shadowRoot.getElementById("inspector-element-details");
      if (!detailsSlot) return;
    }
    if (state.drawerEl && !state.drawerEl.classList.contains("visible")) {
      state.drawerEl.classList.add("visible");
    }
    detailsSlot.style.display = "block";
    setHintVisible(false);
    state.activeInspectorTab = state.activeInspectorTab || "all";
    if (!state.disabledStyles) state.disabledStyles = /* @__PURE__ */ new WeakMap();
    if (!state.disabledStyleValues) state.disabledStyleValues = /* @__PURE__ */ new WeakMap();
    if (!state.originalStyles) state.originalStyles = /* @__PURE__ */ new WeakMap();
    if (!state.originalStyles.has(el)) {
      state.originalStyles.set(el, el.getAttribute("style") || "");
    }
    let disabledSet = state.disabledStyles.get(el);
    if (!disabledSet) {
      disabledSet = /* @__PURE__ */ new Set();
      state.disabledStyles.set(el, disabledSet);
    }
    let valuesMap = state.disabledStyleValues.get(el);
    if (!valuesMap) {
      valuesMap = {};
      state.disabledStyleValues.set(el, valuesMap);
    }
    const computed = window.getComputedStyle(el);
    const tagName = el.tagName.toLowerCase();
    const idAttr = el.id ? `#${el.id}` : "";
    let classesAttr = "";
    if (el.classList && el.classList.length > 0) {
      const cls = Array.from(el.classList).filter((c) => typeof c === "string" && c.trim() && !c.startsWith("super-webdev-")).join(".");
      if (cls) classesAttr = `.${cls}`;
    }
    const rect = el.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    detailsSlot.innerHTML = `
      <div class="inspector-drawer-container">
        <!-- Header -->
        <div class="inspector-meta-header" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <div style="display:flex; align-items:center; gap:8px;">
            <div class="inspector-meta-tag" style="color:var(--accent-purple); font-weight:600; font-family:monospace; font-size:12px;">${escapeHTML(tagName)}</div>
            <div style="color:var(--accent-yellow); font-family:monospace; font-size:11px;">${escapeHTML(idAttr)}</div>
          </div>
          <div class="inspector-meta-right" style="display:flex; align-items:center; gap:10px; color:var(--text-secondary); font-size:11px; font-family:monospace;">
            <span>${width} \xD7 ${height}</span>
            <button class="inspector-meta-btn" id="inspector-copy-sel-btn" title="Copy selector" aria-label="Copy selector" style="background:none; border:none; color:inherit; cursor:pointer;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
            </button>
            <button class="inspector-meta-btn" id="inspector-reset-el-btn" title="Reset styles" aria-label="Reset styles" style="background:none; border:none; color:inherit; cursor:pointer;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"></path><line x1="12" y1="2" x2="12" y2="12"></line></svg>
            </button>
          </div>
        </div>
        
        <!-- Selector input bar -->
        <input type="text" class="inspector-selector-bar" value="${escapeHTML(uniqueSelector(el) || (classesAttr ? tagName + classesAttr : tagName))}" title="Unique CSS selector for this element" readonly aria-label="Element selector" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:12px; padding:6px 12px; font-family:monospace; font-size:11px; color:#fff; width:100%; margin-bottom:16px;" />

        <!-- 9 Tabs filter -->
        <div class="inspector-filter-tabs" style="display:flex; gap:6px; margin-bottom:16px; border-bottom:1px solid rgba(255,255,255,0.06); padding-bottom:12px;">
          <button class="inspector-filter-btn ${state.activeInspectorTab === "all" ? "active" : ""}" data-tab="all" title="All properties" style="padding:6px; border-radius:6px; border:none; background:${state.activeInspectorTab === "all" ? "var(--accent-purple)" : "rgba(255,255,255,0.05)"}; color:#fff; cursor:pointer;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>
          </button>
          <button class="inspector-filter-btn ${state.activeInspectorTab === "web-layout" ? "active" : ""}" data-tab="web-layout" title="Web Layout" style="padding:6px; border-radius:6px; border:none; background:${state.activeInspectorTab === "web-layout" ? "var(--accent-purple)" : "none"}; color:var(--text-secondary); cursor:pointer;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path></svg>
          </button>
          <button class="inspector-filter-btn ${state.activeInspectorTab === "typography" ? "active" : ""}" data-tab="typography" title="Typography" style="padding:6px; border-radius:6px; border:none; background:${state.activeInspectorTab === "typography" ? "var(--accent-purple)" : "none"}; color:var(--text-secondary); cursor:pointer;">
            <span style="font-family:serif; font-size:12px; font-weight:bold; line-height:14px;">Aa</span>
          </button>
          <button class="inspector-filter-btn ${state.activeInspectorTab === "color" ? "active" : ""}" data-tab="color" title="Colors" style="padding:6px; border-radius:6px; border:none; background:${state.activeInspectorTab === "color" ? "var(--accent-purple)" : "none"}; color:var(--text-secondary); cursor:pointer;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path></svg>
          </button>
          <button class="inspector-filter-btn ${state.activeInspectorTab === "effects" ? "active" : ""}" data-tab="effects" title="Effects" style="padding:6px; border-radius:6px; border:none; background:${state.activeInspectorTab === "effects" ? "var(--accent-purple)" : "none"}; color:var(--text-secondary); cursor:pointer;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4.18 4.18l15.64 15.64M4.18 19.82l15.64-15.64"></path></svg>
          </button>
          <button class="inspector-filter-btn ${state.activeInspectorTab === "background" ? "active" : ""}" data-tab="background" title="Background" style="padding:6px; border-radius:6px; border:none; background:${state.activeInspectorTab === "background" ? "var(--accent-purple)" : "none"}; color:var(--text-secondary); cursor:pointer;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
          </button>
          <button class="inspector-filter-btn ${state.activeInspectorTab === "grid" ? "active" : ""}" data-tab="grid" title="Grid" style="padding:6px; border-radius:6px; border:none; background:${state.activeInspectorTab === "grid" ? "var(--accent-purple)" : "none"}; color:var(--text-secondary); cursor:pointer;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>
          </button>
          <button class="inspector-filter-btn ${state.activeInspectorTab === "code" ? "active" : ""}" data-tab="code" title="Code Mode" style="padding:6px; border-radius:6px; border:none; background:${state.activeInspectorTab === "code" ? "var(--accent-purple)" : "none"}; color:var(--text-secondary); cursor:pointer;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>
          </button>
        </div>

        <!-- Properties list -->
        <div class="inspector-properties-list custom-scroll" id="inspector-props-list-slot"></div>

        <!-- Add Property row -->
        <button class="add-prop-btn" id="inspector-add-prop-btn">
          <span>+</span> Add property
        </button>

        <!-- CSS Code Pane -->
        <div class="inspector-css-pane" id="inspector-css-pane-slot">
          <div class="inspector-css-pane-header">
            <span class="inspector-css-pane-title">css</span>
            <div class="inspector-css-pane-actions">
              <button class="inspector-css-btn" id="inspector-css-reset-btn">Reset</button>
              <button class="inspector-css-btn" id="inspector-css-copy-btn">Copy</button>
            </div>
          </div>
          <div class="inspector-css-code-box custom-scroll" id="inspector-css-code-slot"></div>
        </div>

        <!-- Footer keys -->
        <div class="inspector-drawer-footer">
          <div><span class="inspector-footer-key">Esc</span> unlock, again to exit</div>
          <div><span class="inspector-footer-key">\u2318K</span> / <span class="inspector-footer-key">Ctrl+K</span> switch tool</div>
        </div>
      </div>
    `;
    detailsSlot.querySelector("#inspector-copy-sel-btn").onclick = () => {
      const sel = uniqueSelector(el) || (classesAttr ? tagName + classesAttr : tagName);
      navigator.clipboard.writeText(sel);
      showToast(`Copied selector ${sel.length > 40 ? sel.slice(0, 40) + "\u2026" : sel}`);
    };
    const resetStyles = () => {
      el.setAttribute("style", state.originalStyles.get(el));
      state.disabledStyles.set(el, /* @__PURE__ */ new Set());
      showToast("Element styles reset!");
      renderCSSDetailsInDrawer();
      const newRect = el.getBoundingClientRect();
      showHighlight(newRect, "");
    };
    detailsSlot.querySelector("#inspector-reset-el-btn").onclick = resetStyles;
    detailsSlot.querySelector("#inspector-css-reset-btn").onclick = resetStyles;
    detailsSlot.querySelector("#inspector-css-copy-btn").onclick = () => {
      const codeSlot = detailsSlot.querySelector("#inspector-css-code-slot");
      navigator.clipboard.writeText(codeSlot.innerText);
      showToast("CSS copied to clipboard!");
    };
    const tabBtns = detailsSlot.querySelectorAll(".inspector-filter-btn");
    tabBtns.forEach((btn) => {
      btn.onclick = () => {
        tabBtns.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.activeInspectorTab = btn.getAttribute("data-tab");
        renderPropertiesList();
      };
    });
    detailsSlot.querySelector("#inspector-add-prop-btn").onclick = () => {
      const listSlot = detailsSlot.querySelector("#inspector-props-list-slot");
      const existingAddRow = listSlot.querySelector(".add-prop-input-row");
      if (existingAddRow) {
        existingAddRow.scrollIntoView({ behavior: "smooth" });
        return;
      }
      const addRow = document.createElement("div");
      addRow.className = "inspector-prop-row add-prop-input-row";
      addRow.style.marginTop = "6px";
      addRow.innerHTML = `
        <div class="inspector-prop-left" style="flex:1;">
          <input type="text" placeholder="property-name" class="prop-add-name-input" style="background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.1); border-radius:4px; padding:4px 6px; font-family:monospace; font-size:10px; color:#fff; width:100%; outline:none;" />
        </div>
        <div class="inspector-prop-right" style="flex:1.2; justify-content:space-between; gap:6px;">
          <input type="text" placeholder="value" class="prop-add-val-input" style="background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.1); border-radius:4px; padding:4px 6px; font-family:monospace; font-size:10px; color:#fff; width:65px; outline:none;" />
          <button class="hud-btn primary" style="padding:4px 8px; font-size:9px; border-radius:4px; height:22px;">Add</button>
        </div>
      `;
      const submitBtn = addRow.querySelector("button");
      const nameInput = addRow.querySelector(".prop-add-name-input");
      const valInput = addRow.querySelector(".prop-add-val-input");
      const submitAdd = () => {
        const name = nameInput.value.trim().replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()).toLowerCase();
        const val = valInput.value.trim();
        if (name && val) {
          el.style.setProperty(name, val);
          if (!el.style.getPropertyValue(name)) {
            showToast(`Invalid declaration: ${name}: ${val}`);
            return;
          }
          showToast(`Added property: ${name}`);
          renderCSSDetailsInDrawer();
          const newRect = el.getBoundingClientRect();
          showHighlight(newRect, "");
        }
      };
      submitBtn.onclick = submitAdd;
      valInput.onkeydown = (e) => {
        if (e.key === "Enter") submitAdd();
      };
      nameInput.onkeydown = (e) => {
        if (e.key === "Enter") valInput.focus();
      };
      listSlot.appendChild(addRow);
      nameInput.focus();
      listSlot.scrollTop = listSlot.scrollHeight;
    };
    function renderPropertiesList() {
      const listSlot = detailsSlot.querySelector("#inspector-props-list-slot");
      const cssPane = detailsSlot.querySelector("#inspector-css-pane-slot");
      const addBtn = detailsSlot.querySelector("#inspector-add-prop-btn");
      const activeTab = state.activeInspectorTab;
      if (activeTab === "code") {
        listSlot.style.display = "none";
        addBtn.style.display = "none";
        cssPane.style.flex = "1";
        cssPane.style.height = "calc(100% - 90px)";
      } else {
        listSlot.style.display = "flex";
        addBtn.style.display = "flex";
        cssPane.style.flex = "none";
        cssPane.style.height = "160px";
      }
      const propNames = PROPERTIES_BY_TAB[activeTab] || PROPERTIES_BY_TAB.all;
      listSlot.innerHTML = "";
      propNames.forEach((propName) => {
        let propVal = el.style.getPropertyValue(propName) || computed.getPropertyValue(propName) || computed[propName] || "";
        const isDisabled = disabledSet.has(propName);
        if (isDisabled) {
          const cached = valuesMap[propName];
          propVal = cached ? cached.inline || cached.computed : propVal;
        }
        const row = document.createElement("div");
        row.className = "inspector-prop-row";
        if (isDisabled) row.style.opacity = "0.45";
        const eyeClass = isDisabled ? "prop-eye-toggle" : "prop-eye-toggle active";
        const eyeIcon = isDisabled ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.5;"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>` : `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.8;"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
        let controlHTML = "";
        let propType = "text";
        let options = [];
        let sliderMin = 0, sliderMax = 100, sliderUnit = "px";
        if (propName === "display") {
          propType = "select";
          options = ["block", "flex", "grid", "inline-block", "inline", "none"];
        } else if (propName === "-webkit-font-smoothing") {
          propType = "select";
          options = ["antialiased", "subpixel-antialiased", "none", "auto"];
        } else if (propName === "box-sizing") {
          propType = "select";
          options = ["border-box", "content-box"];
        } else if (propName === "font-weight") {
          propType = "select";
          options = ["100", "200", "300", "400", "500", "600", "700", "800", "900", "normal", "bold"];
        } else if (propName === "align-items") {
          propType = "select";
          options = ["stretch", "center", "flex-start", "flex-end", "baseline"];
        } else if (propName === "justify-content") {
          propType = "select";
          options = ["flex-start", "flex-end", "center", "space-between", "space-around", "space-evenly"];
        } else if (propName === "color" || propName === "background-color") {
          propType = "color";
        } else if (propName === "border-radius") {
          propType = "slider";
          sliderMin = 0;
          sliderMax = 50;
          sliderUnit = "px";
        } else if (propName === "line-height") {
          propType = "slider";
          sliderMin = 10;
          sliderMax = 80;
          sliderUnit = "px";
        } else if (propName === "font-size") {
          propType = "slider";
          sliderMin = 8;
          sliderMax = 72;
          sliderUnit = "px";
        }
        if (propType === "slider") {
          const parsed = parseValAndUnit(propVal);
          controlHTML = `
            <div class="prop-slider-wrap">
              <input type="range" class="prop-slider" min="${sliderMin}" max="${sliderMax}" value="${parsed.value}" ${isDisabled ? "disabled" : ""} aria-label="${propName}">
              <input type="text" class="prop-slider-num-box" value="${parsed.value}" ${isDisabled ? "disabled" : ""} aria-label="${propName} value">
              <span class="prop-slider-unit">${escapeHTML(parsed.unit)}</span>
            </div>
          `;
        } else if (propType === "color") {
          controlHTML = `
            <div class="prop-input-wrap">
              <span class="prop-color-picker-swatch"></span>
              <input type="text" value="${escapeHTML(propVal)}" ${isDisabled ? "disabled" : ""} style="padding-left:0;" aria-label="${propName}">
            </div>
          `;
        } else if (propType === "select") {
          controlHTML = `
            <div class="prop-input-wrap">
              <select ${isDisabled ? "disabled" : ""} aria-label="${propName}">
                ${(options.includes(propVal) ? options : [propVal, ...options]).map((opt) => `<option value="${escapeHTML(opt)}" ${propVal === opt ? "selected" : ""}>${escapeHTML(opt)}</option>`).join("")}
              </select>
            </div>
          `;
        } else {
          controlHTML = `
            <div class="prop-input-wrap">
              <input type="text" value="${escapeHTML(propVal)}" ${isDisabled ? "disabled" : ""} aria-label="${propName}">
            </div>
          `;
        }
        row.innerHTML = `
          <div class="inspector-prop-left">
            <button class="${eyeClass}" title="${isDisabled ? "Enable property" : "Disable property"}" aria-label="${isDisabled ? "Enable" : "Disable"} ${propName}">${eyeIcon}</button>
            <span class="prop-label-name" title="${propName}">${propName}</span>
          </div>
          <div class="inspector-prop-right">
            ${controlHTML}
          </div>
        `;
        const rowSwatch = row.querySelector(".prop-color-picker-swatch");
        if (rowSwatch) rowSwatch.style.backgroundColor = propVal || "transparent";
        const eyeBtn = row.querySelector(".prop-eye-toggle");
        eyeBtn.onclick = () => {
          if (isDisabled) {
            disabledSet.delete(propName);
            const cached = valuesMap[propName];
            if (cached && cached.inline) {
              el.style.setProperty(propName, cached.inline, "important");
            }
            delete valuesMap[propName];
          } else {
            disabledSet.add(propName);
            valuesMap[propName] = {
              inline: el.style.getPropertyValue(propName),
              computed: propVal
            };
            el.style.removeProperty(propName);
          }
          renderPropertiesList();
          const newRect = el.getBoundingClientRect();
          showHighlight(newRect, "");
        };
        const updateStyleValue = (newVal) => {
          if (isDisabled) return;
          el.style.setProperty(propName, newVal, "important");
          updateCodeBox();
          const newRect = el.getBoundingClientRect();
          showHighlight(newRect, "");
        };
        if (propType === "slider") {
          const slider = row.querySelector(".prop-slider");
          const numBox = row.querySelector(".prop-slider-num-box");
          const parsed = parseValAndUnit(propVal);
          const unit = parsed.unit || sliderUnit;
          slider.oninput = () => {
            numBox.value = slider.value;
            updateStyleValue(slider.value + unit);
          };
          numBox.oninput = () => {
            const n = parseFloat(numBox.value);
            if (isNaN(n)) return;
            slider.value = n;
            updateStyleValue(n + unit);
          };
        } else if (propType === "select") {
          const select = row.querySelector("select");
          select.onchange = () => {
            updateStyleValue(select.value);
          };
        } else if (propType === "color") {
          const textInput = row.querySelector("input");
          const swatch = row.querySelector(".prop-color-picker-swatch");
          textInput.oninput = () => {
            swatch.style.backgroundColor = textInput.value;
            updateStyleValue(textInput.value);
          };
        } else {
          const textInput = row.querySelector("input");
          textInput.oninput = () => {
            updateStyleValue(textInput.value);
          };
        }
        listSlot.appendChild(row);
      });
      updateCodeBox();
    }
    function updateCodeBox() {
      const codeSlot = detailsSlot.querySelector("#inspector-css-code-slot");
      if (!codeSlot) return;
      let classes = "";
      if (el.classList && el.classList.length > 0) {
        const cls = Array.from(el.classList).filter((c) => typeof c === "string" && c.trim() && !c.startsWith("super-webdev-")).join(".");
        if (cls) classes = `.${cls}`;
      }
      const selector = `${tagName}${classes}`;
      const propNames = [...PROPERTIES_BY_TAB.all];
      for (let i = 0; i < el.style.length; i++) {
        const name = el.style[i];
        if (!propNames.includes(name)) propNames.push(name);
      }
      const disabledSet2 = state.disabledStyles.get(el) || /* @__PURE__ */ new Set();
      const valuesMap2 = state.disabledStyleValues.get(el) || {};
      const frag = document.createDocumentFragment();
      const span = (text, css) => {
        const sp = document.createElement("span");
        if (css) sp.style.cssText = css;
        sp.textContent = text;
        return sp;
      };
      frag.append(span(selector, "color: #fca5a5;"), " {\n");
      propNames.forEach((propName) => {
        if (disabledSet2.has(propName)) {
          const cached = valuesMap2[propName];
          const cachedVal = cached && (cached.inline || cached.computed) || computed.getPropertyValue(propName) || "";
          frag.append("  ", span(`/* ${propName}: ${cachedVal}; */`, "color: rgba(255,255,255,0.25); font-style: italic;"), "\n");
        } else {
          const val = el.style.getPropertyValue(propName) || computed.getPropertyValue(propName);
          if (val) {
            frag.append("  ", span(propName, "color: #38bdf8;"), ": ");
            const colorVal = extractColor(propName, val);
            if (colorVal) {
              const sw = document.createElement("span");
              sw.className = "css-p-swatch";
              sw.style.backgroundColor = colorVal;
              frag.append(sw);
            }
            frag.append(span(val, "color: #f7f7fa;"), ";\n");
          }
        }
      });
      frag.append("}");
      codeSlot.textContent = "";
      codeSlot.appendChild(frag);
    }
    renderPropertiesList();
  }
  var PROPERTIES_BY_TAB;
  var init_css_inspector = __esm({
    "src/features/css-inspector.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
      PROPERTIES_BY_TAB = {
        all: ["display", "position", "top", "right", "bottom", "left", "width", "height", "margin", "padding", "color", "background-color", "border", "border-radius", "font-family", "font-size", "line-height", "font-weight", "text-align", "box-shadow", "opacity", "cursor", "z-index"],
        "web-layout": ["display", "position", "top", "right", "bottom", "left", "width", "height", "margin", "padding", "box-sizing", "overflow", "z-index"],
        typography: ["font-family", "font-size", "line-height", "font-weight", "text-align", "color", "letter-spacing", "text-transform", "white-space", "word-break"],
        color: ["color", "border-color", "outline-color", "text-decoration-color"],
        effects: ["box-shadow", "opacity", "mix-blend-mode", "filter", "backdrop-filter", "transform", "transition"],
        background: ["background-color", "background-image", "background-size", "background-position", "background-repeat"],
        grid: ["grid-template-columns", "grid-template-rows", "grid-gap", "align-items", "justify-content", "flex-direction", "flex-wrap"]
      };
    }
  });

  // src/features/live-text-editor.js
  function blockOf(node) {
    let el = node && node.nodeType === 1 ? node : node && node.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
      if (BLOCK_DISPLAYS.test(getComputedStyle(el).display)) return el;
      el = el.parentElement;
    }
    return el || document.body;
  }
  function snippet(el) {
    const t = (el.textContent || "").replace(/\s+/g, " ").trim();
    return t.length > 40 ? t.slice(0, 40) + "\u2026" : t;
  }
  function revertRecord(rec) {
    if (rec.type === "characterData") {
      rec.target.data = rec.oldValue == null ? "" : rec.oldValue;
      return;
    }
    if (rec.type !== "childList") return;
    for (const n of Array.from(rec.addedNodes)) {
      if (n.parentNode === rec.target) rec.target.removeChild(n);
    }
    const removed = Array.from(rec.removedNodes);
    let ref = rec.nextSibling && rec.nextSibling.parentNode === rec.target ? rec.nextSibling : null;
    if (!ref && rec.previousSibling && rec.previousSibling.parentNode === rec.target) {
      ref = rec.previousSibling.nextSibling;
    }
    for (const n of removed) rec.target.insertBefore(n, ref);
  }
  function setupLiveTextEditor() {
    const body = document.body;
    if (!body) {
      openDrawer(
        "Text Editor",
        "Modify webpage text content",
        `<div class="audit-card">This document has no &lt;body&gt; to edit.</div>`
      );
      return;
    }
    const edits = state.undoStacks.textEdits;
    let userInputPending = false;
    let breakGroup = true;
    const observer = new MutationObserver((records) => ingest(records));
    function ingest(records) {
      if (!userInputPending || !records.length) return;
      let changed = false;
      for (const rec of records) {
        if (isHUDElement(rec.target)) continue;
        const block = blockOf(rec.target);
        let entry = edits[edits.length - 1];
        if (breakGroup || !entry || entry.element !== block) {
          entry = { element: block, records: [] };
          edits.push(entry);
          breakGroup = false;
        }
        entry.records.push(rec);
        changed = true;
      }
      if (changed) drawTextEditorDrawer();
    }
    function withoutRecording(fn) {
      ingest(observer.takeRecords());
      fn();
      observer.takeRecords();
      breakGroup = true;
    }
    function undoEntry(entry) {
      for (let i = entry.records.length - 1; i >= 0; i--) {
        try {
          revertRecord(entry.records[i]);
        } catch (e) {
        }
      }
    }
    function drawTextEditorDrawer() {
      const logsHTML = edits.map((edit, i) => `
      <div class="drawer-history-item">
        <span class="drawer-history-name" title="${escapeHTML(snippet(edit.element))}">&lt;${escapeHTML(edit.element.tagName.toLowerCase())}&gt; modified</span>
        <button class="hud-btn te-single-restore" data-idx="${i}" style="padding:2px 6px; font-size:9px;">Undo</button>
      </div>
    `).join("");
      const contentHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
          <span>\u{1F4DD}</span> Live Text Editor Active
        </div>
        <p style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin: 0 0 10px 0;">
          Click on any heading, paragraph, or text on the page to change it live. Press Esc when you are done.
        </p>
        <button id="te-reset-all-btn" class="hud-btn danger" style="width:100%; justify-content:center;" ${edits.length === 0 ? "disabled" : ""}>Reset Webpage Text</button>
      </div>
      <div style="margin-top: 16px;">
        <span style="font-size: 11px; color: var(--text-secondary); display: block; margin-bottom: 8px;">Edits History (${edits.length}):</span>
        <div class="custom-scroll" style="display:flex; flex-direction:column; gap:6px; max-height:180px; overflow-y:auto;">
          ${logsHTML || `<div style="font-size:10px; color:var(--text-secondary); text-align:center; padding:10px;">No edits logged.</div>`}
        </div>
      </div>
    `;
      openDrawer("Text Editor", "Modify webpage text content", contentHTML, (slot) => {
        slot.querySelector("#te-reset-all-btn").onclick = () => {
          withoutRecording(() => {
            while (edits.length) undoEntry(edits.pop());
          });
          showToast("Webpage text reset completed!");
          drawTextEditorDrawer();
        };
        slot.querySelectorAll(".te-single-restore").forEach((btn) => {
          btn.onclick = () => {
            const idx = parseInt(btn.getAttribute("data-idx"), 10);
            if (!edits[idx]) return;
            withoutRecording(() => {
              const target = edits[idx].element;
              const related = (el) => el === target || target.contains(el) || el.contains(target);
              for (let i = edits.length - 1; i >= idx; i--) {
                if (i === idx || related(edits[i].element)) {
                  undoEntry(edits[i]);
                  edits.splice(i, 1);
                }
              }
            });
            showToast("Edit reverted");
            drawTextEditorDrawer();
          };
        });
      });
    }
    const hadEditableAttr = body.hasAttribute("contenteditable");
    const prevEditableAttr = body.getAttribute("contenteditable");
    body.contentEditable = "true";
    registerCleanup(() => {
      if (hadEditableAttr) body.setAttribute("contenteditable", prevEditableAttr);
      else body.removeAttribute("contenteditable");
    });
    drawTextEditorDrawer();
    observer.observe(body, { subtree: true, childList: true, characterData: true, characterDataOldValue: true });
    trackListener(document, "beforeinput", (e) => {
      if (isHUDElement(e.target)) return;
      ingest(observer.takeRecords());
      userInputPending = true;
    }, true);
    trackListener(document, "input", (e) => {
      if (isHUDElement(e.target)) return;
      ingest(observer.takeRecords());
      userInputPending = false;
    }, true);
    trackListener(document, "mousedown", (e) => {
      if (isHUDElement(e.target)) return;
      breakGroup = true;
    }, true);
    registerCleanup(() => {
      ingest(observer.takeRecords());
      observer.disconnect();
    });
  }
  var BLOCK_DISPLAYS;
  var init_live_text_editor = __esm({
    "src/features/live-text-editor.js"() {
      init_state();
      init_drawer();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
      BLOCK_DISPLAYS = /^(block|flex|grid|list-item|table|table-cell|table-row|flow-root|inline-block)$/;
    }
  });

  // src/features/fonts-changer.js
  function setupFontsChanger() {
    const body = document.body;
    const injectedLinks = [];
    if (body && state.originalBodyFont === void 0) {
      state.originalBodyFont = body.style.getPropertyValue("font-family");
    }
    registerCleanup(() => {
      if (body && state.originalBodyFont !== void 0) {
        if (state.originalBodyFont) body.style.setProperty("font-family", state.originalBodyFont);
        else body.style.removeProperty("font-family");
      }
      state.originalBodyFont = void 0;
      injectedLinks.forEach((l) => l.remove());
    });
    const fonts = [
      { name: "Roboto", sample: "Roboto Typography" },
      { name: "Inter", sample: "Inter Developer" },
      { name: "Montserrat", sample: "Montserrat Accent" },
      { name: "Playfair Display", sample: "Playfair Serif" },
      { name: "Poppins", sample: "Poppins Rounded" },
      { name: "Open Sans", sample: "Open Sans Standard" },
      { name: "Lora", sample: "Lora Modern Serif" },
      { name: "Source Code Pro", sample: "Source Code Monospace" }
    ];
    const cardsHTML = fonts.map((f) => `
      <div class="font-card" data-font="${f.name}" style="font-family: '${f.name}', sans-serif;">
        <div class="font-card-name">${f.name}</div>
        <div class="font-card-preview">${f.sample}</div>
      </div>
    `).join("");
    const contentHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px;">\u{1F524} Font Family Changer</div>
        <p style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin: 0 0 10px 0;">
          Select a typography style below to apply it to the page body in real-time. Fonts load from Google Fonts; the page's own font comes back when you close this tool.
        </p>
      </div>
      <div class="fonts-grid custom-scroll" style="max-height: 320px; overflow-y: auto;">
        ${cardsHTML}
      </div>
    `;
    openDrawer("Font Changer", "Swap global page typography", contentHTML, (slot) => {
      slot.querySelectorAll(".font-card").forEach((card) => {
        card.onclick = () => {
          const fontName = card.getAttribute("data-font");
          const linkId = `gfont-${fontName.toLowerCase().replace(/\s+/g, "-")}`;
          if (!body) return;
          if (!document.getElementById(linkId)) {
            const pageLink = document.createElement("link");
            pageLink.id = linkId;
            pageLink.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fontName).replace(/%20/g, "+")}:wght@400;700&display=swap`;
            pageLink.rel = "stylesheet";
            (document.head || document.documentElement).appendChild(pageLink);
            injectedLinks.push(pageLink);
          }
          body.style.fontFamily = `'${fontName}', sans-serif`;
          showToast(`Font changed to ${fontName}`);
        };
      });
    });
  }
  var init_fonts_changer = __esm({
    "src/features/fonts-changer.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
    }
  });

  // src/features/list-fonts.js
  function splitFamilies(stack) {
    return String(stack || "").split(",").map((f) => f.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean);
  }
  function makeSystemChecker() {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const sample = "mmmmmmmmmmlli1WQ@#&gGy";
    const bases = ["monospace", "serif", "sans-serif"];
    const baseWidth = {};
    if (ctx) {
      for (const b of bases) {
        ctx.font = `72px ${b}`;
        baseWidth[b] = ctx.measureText(sample).width;
      }
    }
    const cache = /* @__PURE__ */ new Map();
    return (family) => {
      const key = family.toLowerCase();
      if (cache.has(key)) return cache.get(key);
      let ok = false;
      if (ctx) {
        const quoted = `"${family.replace(/["\\]/g, "")}"`;
        for (const b of bases) {
          ctx.font = `72px ${quoted}, ${b}`;
          if (ctx.measureText(sample).width !== baseWidth[b]) {
            ok = true;
            break;
          }
        }
      }
      cache.set(key, ok);
      return ok;
    };
  }
  function fontFaceIndex() {
    const map = /* @__PURE__ */ new Map();
    try {
      for (const f of document.fonts) {
        const fam = f.family.replace(/^['"]|['"]$/g, "").toLowerCase();
        if (!map.has(fam)) map.set(fam, []);
        map.get(fam).push(f);
      }
    } catch (e) {
    }
    return map;
  }
  function googleFontsHrefs() {
    return Array.from(document.querySelectorAll("link[href*='fonts.googleapis.com']")).map((l) => {
      try {
        return decodeURIComponent(l.href).replace(/\+/g, " ").toLowerCase();
      } catch (e) {
        return l.href.toLowerCase();
      }
    });
  }
  function makeResolver() {
    const faces = fontFaceIndex();
    const gHrefs = googleFontsHrefs();
    const isSystem = makeSystemChecker();
    const cache = /* @__PURE__ */ new Map();
    return (stack, weight = "400") => {
      const key = `${stack}|${weight}`;
      if (cache.has(key)) return cache.get(key);
      const families = splitFamilies(stack);
      let out = null;
      for (const fam of families) {
        const lower = fam.toLowerCase();
        if (GENERIC_FAMILIES.has(lower)) {
          out = { family: fam, source: "generic", label: "Generic family (browser default)" };
          break;
        }
        const ff = faces.get(lower);
        if (ff && ff.length) {
          const loaded = ff.some((f) => f.status === "loaded");
          let checked = false;
          try {
            checked = document.fonts.check(`${weight} 16px "${fam.replace(/"/g, "")}"`);
          } catch (e) {
          }
          if (loaded && checked) {
            const google = gHrefs.some((h) => h.includes(`family=${lower}`));
            out = { family: fam, source: google ? "google" : "webfont", label: google ? "Google Fonts" : "Self-hosted @font-face" };
            break;
          }
          continue;
        }
        if (isSystem(fam)) {
          out = { family: fam, source: "system", label: "Installed system font" };
          break;
        }
      }
      if (!out) out = { family: "browser default", source: "fallback", label: "Browser default fallback" };
      out.declared = families[0] || "";
      out.isFallback = out.family.toLowerCase() !== out.declared.toLowerCase();
      cache.set(key, out);
      return out;
    };
  }
  function isIconFont(stack, el) {
    const first = splitFamilies(stack)[0] || "";
    if (ICON_FONT_RE.test(first)) return true;
    const txt = el.textContent || "";
    return txt.length < 6 && PUA_RE.test(txt);
  }
  function collectTextElements(limit = 2e4) {
    const out = [];
    const root = document.body || document.documentElement;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) => {
        if (isHUDElement(n)) return NodeFilter.FILTER_REJECT;
        const t = n.tagName;
        if (t === "SCRIPT" || t === "STYLE" || t === "NOSCRIPT" || t === "TEMPLATE") return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const consider = (el) => {
      if (!hasOwnText(el)) return;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      out.push({ el, cs });
    };
    consider(root);
    while (walker.nextNode() && out.length < limit) consider(walker.currentNode);
    return out;
  }
  function fontShorthand(cs) {
    const style = cs.fontStyle !== "normal" ? `${cs.fontStyle} ` : "";
    return `font: ${style}${cs.fontWeight} ${cs.fontSize}/${cs.lineHeight} ${cs.fontFamily};`;
  }
  function setupListFonts() {
    const resolve = makeResolver();
    const textEls = collectTextElements();
    const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const stacks = /* @__PURE__ */ new Map();
    const icons = /* @__PURE__ */ new Map();
    for (const { el, cs } of textEls) {
      const stack = cs.fontFamily || "";
      const target = isIconFont(stack, el) ? icons : stacks;
      let s = target.get(stack);
      if (!s) {
        s = { stack, count: 0, weights: /* @__PURE__ */ new Set(), styles: /* @__PURE__ */ new Set(), els: [] };
        target.set(stack, s);
      }
      s.count++;
      s.weights.add(cs.fontWeight);
      s.styles.add(cs.fontStyle);
      if (s.els.length < 20) s.els.push(el);
    }
    const fontList = Array.from(stacks.values()).map((s) => ({ ...s, info: resolve(s.stack, Array.from(s.weights)[0] || "400") })).sort((a, b) => b.count - a.count);
    const iconList = Array.from(icons.values()).sort((a, b) => b.count - a.count);
    const scaleMap = /* @__PURE__ */ new Map();
    for (const { el, cs } of textEls) {
      if (isIconFont(cs.fontFamily, el)) continue;
      const fam = resolve(cs.fontFamily, cs.fontWeight).family;
      const key = `${cs.fontSize}|${cs.lineHeight}|${cs.fontWeight}|${fam}`;
      let s = scaleMap.get(key);
      if (!s) {
        s = { size: parseFloat(cs.fontSize) || 0, lineHeight: cs.lineHeight, weight: cs.fontWeight, family: fam, stack: cs.fontFamily, count: 0, els: [] };
        scaleMap.set(key, s);
      }
      s.count++;
      if (s.els.length < 20) s.els.push(el);
    }
    const scale = Array.from(scaleMap.values()).sort((a, b) => b.size - a.size || b.count - a.count);
    let tab = "overview";
    let pinned = null;
    let tip = null;
    const sourceBadge = (info) => {
      const cls = info.source === "fallback" ? "fail" : info.source === "generic" ? "warn" : "pass";
      return `<span class="sdp-badge ${cls}">${escapeHTML(info.label)}</span>`;
    };
    const overviewHTML = () => `
    <div class="fonts-grid" style="grid-template-columns:1fr;">
      ${fontList.map((f, i) => `
        <div class="font-card" data-idx="${i}" style="cursor:default;">
          <div class="font-card-name">${escapeHTML(f.info.declared)}</div>
          <div class="font-card-preview" style="white-space:normal;">Used on ${f.count} element(s) \xB7 weights ${escapeHTML(Array.from(f.weights).sort().join(", "))}${f.styles.has("italic") ? " \xB7 italic" : ""}</div>
          <div class="font-card-preview" style="white-space:normal; margin:4px 0;">${f.info.isFallback ? `Not available, actually rendered with fallback: <b>${escapeHTML(f.info.family)}</b> ` : `Rendered as declared \xB7 `}${sourceBadge(f.info)}</div>
          <div class="font-sample" style="font-size:16px; line-height:1.3; color:var(--text-primary); margin:6px 0;">The quick brown fox jumps over 0123456789</div>
          <div class="font-card-preview sdp-mono" style="opacity:0.55; font-size:9px;" title="${escapeHTML(f.stack)}">${escapeHTML(f.stack.length > 70 ? f.stack.slice(0, 70) + "\u2026" : f.stack)}</div>
        </div>`).join("") || '<div class="sdp-muted" style="text-align:center; padding:20px;">No fonts detected.</div>'}
    </div>
    ${iconList.length ? `
      <div class="audit-card" style="margin-top:12px;">
        <div class="audit-card-title">Icon fonts (${iconList.length})</div>
        ${iconList.map((f) => `<div class="sdp-muted">${escapeHTML(splitFamilies(f.stack)[0] || f.stack)} \xB7 ${f.count} element(s)</div>`).join("")}
      </div>` : ""}
  `;
    const scaleHTML = () => `
    <div class="sdp-muted" style="margin-bottom:8px;">${scale.length} text styles, largest first. Root font size ${fmtPx(rootSize)}px. Click a row to outline where it is used.</div>
    <div id="lf-scale-list">
      ${scale.map((s, i) => `
        <div class="sdp-list-row lf-scale-row" data-idx="${i}" tabindex="0" role="button" style="flex-direction:column; align-items:stretch; border-bottom:1px solid rgba(255,255,255,0.05);">
          <div class="lf-scale-sample" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--text-primary);">Aa Quick brown fox</div>
          <div class="sdp-row sdp-mono" style="font-size:10px; color:var(--text-secondary); justify-content:space-between;">
            <span>${fmtPx(s.size)}px \xB7 ${+(s.size / rootSize).toFixed(3)}rem \xB7 ${escapeHTML(s.weight)} \xB7 lh ${escapeHTML(s.lineHeight)}</span>
            <span>${escapeHTML(s.family)} \xB7 \xD7${s.count}</span>
          </div>
        </div>`).join("") || '<div class="sdp-muted">No text found.</div>'}
    </div>`;
    const pinnedHTML = () => {
      if (!pinned) return '<div class="sdp-muted">Hover text on the page to identify its font. Click to pin the details here.</div>';
      const d = pinned;
      return `
      <div class="audit-card" id="lf-pinned">
        <div class="audit-card-title">${escapeHTML(d.selector)}</div>
        <div class="font-sample" style="font-size:20px; margin-bottom:8px;">Aa Quick brown fox</div>
        <div class="sdp-mono" style="font-size:11px; line-height:1.7;">
          <div>family: <b>${escapeHTML(d.info.family)}</b> ${sourceBadge(d.info)}</div>
          <div>declared: ${escapeHTML(d.stack)}</div>
          <div>size: ${escapeHTML(d.size)} \xB7 weight: ${escapeHTML(d.weight)} \xB7 style: ${escapeHTML(d.style)}</div>
          <div>line-height: ${escapeHTML(d.lineHeight)} \xB7 letter-spacing: ${escapeHTML(d.letterSpacing)}</div>
          <div class="sdp-row">color: <span class="sdp-mini-swatch" id="lf-pinned-swatch" style="width:12px; height:12px; cursor:default;"></span> ${escapeHTML(d.hex)}</div>
        </div>
        <button type="button" class="hud-btn primary" id="lf-copy-css" style="margin-top:8px;">Copy CSS</button>
      </div>`;
    };
    const shell = () => `
    <div class="sdp-seg" role="tablist" aria-label="Typography views">
      <button type="button" role="tab" id="lf-tab-overview" data-tab="overview" aria-selected="${tab === "overview"}">Fonts</button>
      <button type="button" role="tab" id="lf-tab-scale" data-tab="scale" aria-selected="${tab === "scale"}">Type scale</button>
      <button type="button" role="tab" id="lf-tab-identify" data-tab="identify" aria-selected="${tab === "identify"}">Identify</button>
    </div>
    <div id="lf-panel" role="tabpanel">${tab === "overview" ? overviewHTML() : tab === "scale" ? scaleHTML() : pinnedHTML()}</div>
  `;
    const ensureTip = () => {
      if (tip && tip.isConnected) return tip;
      tip = document.createElement("div");
      tip.id = "lf-identify-tip";
      tip.setAttribute("role", "tooltip");
      tip.style.cssText = "position:fixed; z-index:2147483645; pointer-events:none; display:none; max-width:260px; padding:8px 10px; border-radius:8px; background:rgba(18,18,24,0.96); color:#f7f7fa; font:11px/1.5 ui-monospace, Menlo, monospace; box-shadow:0 8px 24px rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.12);";
      state.shadowRoot.appendChild(tip);
      return tip;
    };
    const hideTip = () => {
      if (tip) tip.style.display = "none";
    };
    const describe = (el) => {
      const cs = getComputedStyle(el);
      const c = parseColor(cs.color);
      return {
        el,
        selector: formatElementSelector(el),
        stack: cs.fontFamily,
        info: resolve(cs.fontFamily, cs.fontWeight),
        size: cs.fontSize,
        weight: cs.fontWeight,
        style: cs.fontStyle,
        lineHeight: cs.lineHeight,
        letterSpacing: cs.letterSpacing,
        hex: c ? toHex(c) : cs.color,
        css: `${fontShorthand(cs)}
letter-spacing: ${cs.letterSpacing};
color: ${c ? toHex(c) : cs.color};`
      };
    };
    const render = () => {
      openDrawer("List Fonts", "Typography inspector", shell(), (slot) => {
        slot.querySelectorAll(".sdp-seg button").forEach((b) => {
          b.onclick = () => {
            tab = b.dataset.tab;
            hideOutlines();
            hideTip();
            render();
          };
        });
        slot.querySelectorAll(".font-card[data-idx]").forEach((card) => {
          const f = fontList[parseInt(card.getAttribute("data-idx"), 10)];
          if (!f) return;
          card.querySelector(".font-card-name").style.fontFamily = f.stack;
          card.querySelector(".font-sample").style.fontFamily = f.stack;
          card.onmouseenter = () => showOutlines(f.els, { color: "#b8a3fc" });
          card.onmouseleave = hideOutlines;
        });
        slot.querySelectorAll(".lf-scale-row").forEach((row) => {
          const s = scale[parseInt(row.dataset.idx, 10)];
          const sample = row.querySelector(".lf-scale-sample");
          sample.style.fontFamily = s.stack;
          sample.style.fontWeight = s.weight;
          sample.style.fontSize = `${Math.min(s.size, 40)}px`;
          sample.style.lineHeight = "1.25";
          const go = () => {
            const first = s.els.find((e) => e.isConnected);
            if (!first) return;
            first.scrollIntoView({ block: "center", behavior: "instant" });
            requestAnimationFrame(() => showOutlines(s.els, { color: "#b8a3fc", numbered: true }));
          };
          row.onclick = go;
          row.onkeydown = (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              go();
            }
          };
        });
        if (pinned) {
          const sw = slot.querySelector("#lf-pinned-swatch");
          if (sw) sw.style.background = pinned.hex;
          const sample = slot.querySelector("#lf-pinned .font-sample");
          if (sample) {
            sample.style.fontFamily = pinned.stack;
            sample.style.fontWeight = pinned.weight;
            sample.style.fontStyle = pinned.style;
          }
          const copy = slot.querySelector("#lf-copy-css");
          if (copy) copy.onclick = () => copyText(pinned.css, showToast, "Copied font CSS");
        }
      });
    };
    trackListener(document, "mousemove", (e) => {
      if (tab !== "identify" || state.activeTool !== "list-fonts") return;
      const el = e.target;
      if (!el || el.nodeType !== 1 || isHUDElement(el) || !(el.textContent || "").trim()) {
        hideTip();
        return;
      }
      const d = describe(el);
      const t = ensureTip();
      t.textContent = "";
      const line = (txt, bold) => {
        const div = document.createElement("div");
        div.textContent = txt;
        if (bold) div.style.fontWeight = "700";
        t.appendChild(div);
      };
      line(d.info.family + (d.info.isFallback ? ` (fallback for ${d.info.declared})` : ""), true);
      line(`${d.size} \xB7 ${d.weight}${d.style !== "normal" ? " " + d.style : ""} \xB7 lh ${d.lineHeight}`);
      line(`letter-spacing ${d.letterSpacing}`);
      const colorRow = document.createElement("div");
      colorRow.style.cssText = "display:flex; align-items:center; gap:6px;";
      const sw = document.createElement("span");
      sw.style.cssText = "width:10px; height:10px; border-radius:2px; border:1px solid rgba(255,255,255,0.3); display:inline-block;";
      sw.style.background = d.hex;
      colorRow.append(sw, document.createTextNode(d.hex));
      t.appendChild(colorRow);
      t.style.display = "block";
      const w = t.offsetWidth || 220, h = t.offsetHeight || 80;
      let x = e.clientX + 14, y = e.clientY + 14;
      if (x + w > window.innerWidth) x = e.clientX - w - 14;
      if (y + h > window.innerHeight) y = e.clientY - h - 14;
      t.style.left = `${Math.max(4, x)}px`;
      t.style.top = `${Math.max(4, y)}px`;
    }, true);
    trackListener(document, "click", (e) => {
      if (tab !== "identify" || isHUDElement(e.target) || e.target.nodeType !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      pinned = describe(e.target);
      render();
      showToast(`Pinned font details for ${pinned.selector}`);
    }, true);
    registerCleanup(() => {
      hideOutlines();
      if (tip) tip.remove();
      tip = null;
    });
    render();
  }
  var GENERIC_FAMILIES, ICON_FONT_RE, PUA_RE;
  var init_list_fonts = __esm({
    "src/features/list-fonts.js"() {
      init_state();
      init_drawer();
      init_toast();
      init_highlight();
      init_multi_outline();
      init_tool_manager();
      init_utils();
      GENERIC_FAMILIES = /* @__PURE__ */ new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "math", "emoji", "fangsong", "-apple-system", "blinkmacsystemfont"]);
      ICON_FONT_RE = /awesome|material\s*(icons|symbols)|icomoon|glyphicons|ionicons|bootstrap-icons|dashicons|feather|remixicon|tabler-icons|boxicons|lineicons|fontello|\bicons?\b/i;
      PUA_RE = /[\uE000-\uF8FF]/;
    }
  });

  // src/features/contrast-card.js
  function contrastOf(fgStr, bgStr) {
    const fg = parseAnyColor(fgStr), bg0 = parseAnyColor(bgStr);
    if (!fg || !bg0) return null;
    const bg = bg0.a < 1 ? blendOver(bg0, { r: 255, g: 255, b: 255, a: 1 }) : bg0;
    const f = fg.a < 1 ? blendOver(fg, bg) : fg;
    return { ratio: contrastRatio(f, bg), fg: f, bg };
  }
  function suggestForeground(fgStr, bgStr, target = 4.5) {
    const res = contrastOf(fgStr, bgStr);
    if (!res) return null;
    if (res.ratio >= target) return toHex(res.fg);
    const { h, s, l } = rgbToHsl(res.fg.r, res.fg.g, res.fg.b);
    for (let d = 1; d <= 100; d++) {
      for (const cand of [l - d, l + d]) {
        if (cand < 0 || cand > 100) continue;
        const rgb = hslToRgb(h, s, cand);
        if (contrastRatio(rgb, res.bg) >= target) return toHex({ ...rgb, a: 1 });
      }
    }
    return null;
  }
  function contrastCardHTML(prefix, fg = "#111827", bg = "#FFFFFF") {
    const p = escapeHTML(prefix);
    return `
    <div class="audit-card" id="${p}-contrast-card">
      <div class="audit-card-title">\u{1F313} Contrast checker (WCAG 2.1)</div>
      <div class="sdp-muted" style="margin-bottom:8px;">Click a slot, then a swatch or the eyedropper to fill it. You can also type any CSS colour.</div>
      <div class="sdp-row" style="flex-wrap:nowrap; align-items:stretch;">
        <div class="contrast-slot" data-slot="fg" tabindex="0" role="button" aria-label="Text colour slot">
          <span class="sdp-muted">Text</span>
          <div class="sdp-row" style="flex-wrap:nowrap;">
            <span class="sdp-mini-swatch" data-role="sw"></span>
            <input class="sdp-input" id="${p}-contrast-fg" value="${escapeHTML(fg)}" aria-label="Text colour" style="flex:1; width:100%;">
          </div>
        </div>
        <div class="contrast-slot" data-slot="bg" tabindex="0" role="button" aria-label="Background colour slot">
          <span class="sdp-muted">Background</span>
          <div class="sdp-row" style="flex-wrap:nowrap;">
            <span class="sdp-mini-swatch" data-role="sw"></span>
            <input class="sdp-input" id="${p}-contrast-bg" value="${escapeHTML(bg)}" aria-label="Background colour" style="flex:1; width:100%;">
          </div>
        </div>
      </div>
      <div class="sdp-row" style="margin-top:10px; flex-wrap:nowrap;">
        <div id="${p}-contrast-sample" style="flex-shrink:0; width:64px; height:48px; border-radius:8px; display:flex; align-items:center; justify-content:center; font:700 22px/1 system-ui, sans-serif; border:1px solid rgba(255,255,255,0.12);">Aa</div>
        <div style="flex:1; min-width:0;">
          <div id="${p}-contrast-ratio" class="sdp-mono" style="font-size:18px; font-weight:700;">\u2013</div>
          <div id="${p}-contrast-badges" class="sdp-row" style="margin-top:4px; gap:4px;"></div>
        </div>
      </div>
      <div id="${p}-contrast-suggest" class="sdp-muted" style="margin-top:8px;"></div>
    </div>
  `;
  }
  function wireContrastCard(slotRoot, prefix, { onPickRequest } = {}) {
    const card = slotRoot.querySelector(`#${CSS.escape(prefix)}-contrast-card`);
    if (!card) return { fill() {
    }, armed: () => null, disarm() {
    } };
    const fgIn = card.querySelector(`#${CSS.escape(prefix)}-contrast-fg`);
    const bgIn = card.querySelector(`#${CSS.escape(prefix)}-contrast-bg`);
    const ratioEl = card.querySelector(`#${CSS.escape(prefix)}-contrast-ratio`);
    const badges = card.querySelector(`#${CSS.escape(prefix)}-contrast-badges`);
    const sample = card.querySelector(`#${CSS.escape(prefix)}-contrast-sample`);
    const suggest = card.querySelector(`#${CSS.escape(prefix)}-contrast-suggest`);
    let armedSlot = null;
    const update = () => {
      card.querySelectorAll(".contrast-slot").forEach((s) => {
        const input = s.dataset.slot === "fg" ? fgIn : bgIn;
        const c = parseAnyColor(input.value);
        s.querySelector("[data-role=sw]").style.background = c ? input.value : "transparent";
        input.setAttribute("aria-invalid", c ? "false" : "true");
        s.classList.toggle("armed", armedSlot === s.dataset.slot);
      });
      const res = contrastOf(fgIn.value, bgIn.value);
      badges.textContent = "";
      suggest.textContent = "";
      if (!res) {
        ratioEl.textContent = "Enter two valid colours";
        return;
      }
      sample.style.color = toHex(res.fg);
      sample.style.background = toHex(res.bg);
      const ratio = Math.floor(res.ratio * 100) / 100;
      ratioEl.textContent = `${ratio.toFixed(2)}:1`;
      for (const lvl of CONTRAST_LEVELS) {
        const ok = ratio >= lvl.min;
        const b = document.createElement("span");
        b.className = `sdp-badge ${ok ? "pass" : "fail"}`;
        b.dataset.level = lvl.id;
        b.textContent = `${ok ? "\u2713" : "\u2717"} ${lvl.label}`;
        b.title = `Needs ${lvl.min}:1`;
        badges.appendChild(b);
      }
      if (ratio < 4.5) {
        const hex = suggestForeground(fgIn.value, bgIn.value, 4.5);
        if (hex) {
          suggest.append("Nearest text colour that passes AA: ");
          const btn = document.createElement("button");
          btn.className = "hud-btn";
          btn.id = `${prefix}-contrast-apply`;
          btn.style.cssText = "display:inline-flex; padding:2px 8px; font-size:10px;";
          btn.textContent = hex;
          const sw = document.createElement("span");
          sw.className = "sdp-mini-swatch";
          sw.style.cssText = "width:12px; height:12px; border-radius:3px; cursor:inherit;";
          sw.style.background = hex;
          btn.prepend(sw);
          btn.onclick = () => {
            fgIn.value = hex;
            update();
          };
          suggest.appendChild(btn);
        }
      }
    };
    const fill = (slot, color) => {
      const input = slot === "bg" ? bgIn : fgIn;
      input.value = color;
      armedSlot = null;
      update();
    };
    card.querySelectorAll(".contrast-slot").forEach((s) => {
      const arm = (e) => {
        if (e && e.target && e.target.tagName === "INPUT") {
          armedSlot = s.dataset.slot;
          update();
          return;
        }
        armedSlot = armedSlot === s.dataset.slot ? null : s.dataset.slot;
        update();
        if (armedSlot && onPickRequest) onPickRequest(armedSlot);
        else if (armedSlot) showToast(`Click a swatch to set the ${armedSlot === "fg" ? "text" : "background"} colour`);
      };
      s.addEventListener("click", arm);
      s.addEventListener("keydown", (e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === s) {
          e.preventDefault();
          arm();
        }
      });
    });
    fgIn.addEventListener("input", update);
    bgIn.addEventListener("input", update);
    update();
    return {
      fill,
      armed: () => armedSlot,
      disarm: () => {
        armedSlot = null;
        update();
      }
    };
  }
  var CONTRAST_LEVELS;
  var init_contrast_card = __esm({
    "src/features/contrast-card.js"() {
      init_toast();
      init_utils();
      CONTRAST_LEVELS = [
        { id: "aa", label: "AA normal", min: 4.5 },
        { id: "aa-large", label: "AA large", min: 3 },
        { id: "aaa", label: "AAA normal", min: 7 },
        { id: "aaa-large", label: "AAA large", min: 4.5 },
        { id: "ui", label: "UI components", min: 3 }
      ];
    }
  });

  // src/features/color-picker.js
  function loadHistory() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(HISTORY_KEY, (res) => {
          const list = res && Array.isArray(res[HISTORY_KEY]) ? res[HISTORY_KEY] : [];
          resolve(list.filter((h) => typeof h === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)).slice(0, HISTORY_MAX));
        });
      } catch (e) {
        resolve([]);
      }
    });
  }
  function saveHistory(list) {
    try {
      chrome.storage.local.set({ [HISTORY_KEY]: list.slice(0, HISTORY_MAX) });
    } catch (e) {
    }
  }
  function setupColorPicker() {
    const supported = typeof window.EyeDropper === "function";
    let history = [];
    let picked = null;
    let contrast = null;
    let abort = null;
    registerCleanup(() => {
      if (abort) abort.abort();
      state.eyeDropperOpen = false;
    });
    const valueRow = (label, value) => `
    <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(0,0,0,0.25); padding:6px 10px; border-radius:6px; font-family:monospace; font-size:11px;">
      <span>${label}: <b style="color:var(--accent-emerald);">${escapeHTML(value)}</b></span>
      <button class="hud-btn cp-val-copy" data-val="${escapeHTML(value)}" style="padding:2px 6px; font-size:9px;">Copy</button>
    </div>`;
    const resultHTML = (hex) => {
      if (!hex) return "";
      const rgb = hexToRgb(hex);
      const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
      return `
      <div class="audit-card" style="display:flex; flex-direction:column; gap:10px; align-items:center;">
        <div id="cp-picked-swatch" style="width:60px; height:60px; border-radius:50%; border:2px solid rgba(255,255,255,0.15); box-shadow:0 4px 10px rgba(0,0,0,0.3);"></div>
        <div style="width:100%; display:flex; flex-direction:column; gap:6px;">
          ${valueRow("HEX", hex.toUpperCase())}
          ${valueRow("RGB", `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`)}
          ${valueRow("HSL", `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`)}
        </div>
      </div>`;
    };
    const historyHTML = () => `
    <div class="audit-card" id="cp-history-card">
      <div class="audit-card-title" style="justify-content:space-between;">
        <span>\u{1F558} History (${history.length})</span>
        <button type="button" class="hud-btn" id="cp-history-clear" style="padding:2px 8px; font-size:10px;" ${history.length ? "" : "disabled"}>Clear</button>
      </div>
      <div class="sdp-row" id="cp-history-strip" style="gap:5px;">
        ${history.length ? history.map((h) => `<button type="button" class="sdp-mini-swatch cp-history-swatch" data-hex="${escapeHTML(h)}" title="Copy ${escapeHTML(h)}" aria-label="Copy ${escapeHTML(h)}"></button>`).join("") : `<span class="sdp-muted">Colours you pick appear here.</span>`}
      </div>
    </div>`;
    const render = () => {
      const prevFg = state.shadowRoot && state.shadowRoot.getElementById("cp-contrast-fg");
      const prevBg = state.shadowRoot && state.shadowRoot.getElementById("cp-contrast-bg");
      const fgVal = prevFg ? prevFg.value : picked || "#111827";
      const bgVal = prevBg ? prevBg.value : "#FFFFFF";
      const contentHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
          <span>\u{1F3A8}</span> EyeDropper
        </div>
        <p class="sdp-muted" style="margin: 0 0 10px 0;">
          Pick any pixel on screen. The value is copied in your chosen format${getSetting("colorAutoCopy") ? "" : " when you click Copy"}.
        </p>
        <button id="cp-start-picker-btn" class="hud-btn primary" style="width:100%; justify-content:center;"
          ${supported ? "" : 'disabled title="The EyeDropper API is not available in this browser (Chrome/Edge 95+ only)"'}>\u{1F680} Pick a colour</button>
        ${supported ? "" : '<div class="sdp-muted" style="margin-top:6px;">EyeDropper is not supported in this browser. You can still type colours into the contrast checker.</div>'}
      </div>
      <div id="cp-picked-results">${resultHTML(picked)}</div>
      ${historyHTML()}
      ${contrastCardHTML("cp", fgVal, bgVal)}
    `;
      openDrawer("Color Picker", "Pick, remember and check contrast", contentHTML, (slot) => {
        const sw = slot.querySelector("#cp-picked-swatch");
        if (sw && picked) sw.style.background = picked;
        contrast = wireContrastCard(slot, "cp");
        const btn = slot.querySelector("#cp-start-picker-btn");
        btn.onclick = () => {
          if (!supported) {
            showToast("EyeDropper not supported in this browser!");
            return;
          }
          const target = contrast.armed();
          const eyeDropper = new window.EyeDropper();
          abort = new AbortController();
          state.eyeDropperOpen = true;
          eyeDropper.open({ signal: abort.signal }).then((res) => {
            state.eyeDropperOpen = false;
            if (state.activeTool !== "color-picker") return;
            onPicked(res.sRGBHex, target);
          }).catch(() => {
            state.eyeDropperOpen = false;
          });
        };
        slot.querySelectorAll(".cp-val-copy").forEach((b) => {
          b.onclick = () => copyText(b.getAttribute("data-val"), showToast, "Copied value to clipboard!");
        });
        slot.querySelectorAll(".cp-history-swatch").forEach((b) => {
          const hex = b.getAttribute("data-hex");
          b.style.background = hex;
          b.onclick = () => {
            if (contrast.armed()) {
              contrast.fill(contrast.armed(), hex);
              return;
            }
            const value = formatColor(hex, getSetting("colorFormat"));
            copyText(value, showToast, `Copied ${value}`);
          };
        });
        const clear = slot.querySelector("#cp-history-clear");
        if (clear) clear.onclick = () => {
          history = [];
          saveHistory(history);
          render();
          showToast("Colour history cleared");
        };
      });
    };
    const onPicked = (rawHex, targetSlot) => {
      const c = parseAnyColor(rawHex);
      if (!c) return;
      const hex = toHex({ ...c, a: 1 });
      picked = hex;
      history = [hex, ...history.filter((h) => h.toUpperCase() !== hex)].slice(0, HISTORY_MAX);
      saveHistory(history);
      render();
      if (targetSlot && contrast) contrast.fill(targetSlot, hex);
      if (getSetting("colorAutoCopy")) {
        const value = formatColor(hex, getSetting("colorFormat"));
        copyText(value, showToast, `Copied picked color: ${value}`);
      } else {
        showToast(`Picked color: ${hex}`);
      }
    };
    render();
    loadHistory().then((list) => {
      if (state.activeTool !== "color-picker") return;
      history = list;
      render();
    });
  }
  var HISTORY_KEY, HISTORY_MAX;
  var init_color_picker = __esm({
    "src/features/color-picker.js"() {
      init_state();
      init_drawer();
      init_toast();
      init_tool_manager();
      init_utils();
      init_settings_store();
      init_contrast_card();
      HISTORY_KEY = "colorHistory";
      HISTORY_MAX = 24;
    }
  });

  // src/features/color-palette.js
  function collectFrom(el, cs, bucket) {
    const isSvg = el instanceof SVGElement;
    if (hasOwnText(el) || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") {
      bucket.add("text", parseColor(cs.color), el);
    }
    bucket.add("background", parseColor(cs.backgroundColor), el);
    if (cs.backgroundImage && cs.backgroundImage !== "none" && /gradient/.test(cs.backgroundImage)) {
      for (const c of colorTokens(cs.backgroundImage)) bucket.add("background", c, el);
    }
    for (const side of ["Top", "Right", "Bottom", "Left"]) {
      if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== "none") {
        bucket.add("border", parseColor(cs[`border${side}Color`]), el);
      }
    }
    if (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) bucket.add("other", parseColor(cs.outlineColor), el);
    if (isSvg) {
      if (cs.fill && cs.fill !== "none") bucket.add("other", parseColor(cs.fill), el);
      if (cs.stroke && cs.stroke !== "none") bucket.add("other", parseColor(cs.stroke), el);
    }
    if (cs.textDecorationLine && cs.textDecorationLine !== "none" && hasOwnText(el)) {
      bucket.add("other", parseColor(cs.textDecorationColor), el);
    }
    if (cs.boxShadow && cs.boxShadow !== "none") {
      for (const c of colorTokens(cs.boxShadow)) bucket.add("other", c, el);
    }
  }
  function scanPageColors(onProgress, signal) {
    const bucket = new ColorBucket();
    const root = document.body || document.documentElement;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (n) => isHUDElement(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    let visited = 0;
    let pending = [root];
    const hiddenRoots = /* @__PURE__ */ new WeakSet();
    return runInIdleChunks((deadline) => {
      const t0 = performance.now();
      while (performance.now() - t0 < 12 || deadline && deadline.didTimeout && performance.now() - t0 < 30) {
        const el = pending.length ? pending.pop() : walker.nextNode() ? walker.currentNode : null;
        if (!el) return true;
        visited++;
        const parent = el.parentElement;
        if (parent && hiddenRoots.has(parent)) {
          hiddenRoots.add(el);
          continue;
        }
        const cs = getComputedStyle(el);
        if (cs.display === "none") {
          hiddenRoots.add(el);
          continue;
        }
        if (cs.display !== "contents") {
          const r = el.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
        }
        if (cs.visibility === "hidden") continue;
        collectFrom(el, cs, bucket);
      }
      if (onProgress) onProgress(visited);
      return false;
    }, { signal }).then(() => bucket);
  }
  function setupColorPalette() {
    const abort = new AbortController();
    registerCleanup(() => {
      abort.abort();
      hideOutlines();
    });
    let groupByHue = false;
    let fmt = getSetting("colorFormat") || "rgb";
    let bucket = null;
    let contrast = null;
    const shell = `
    <div class="audit-card">
      <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px;">\u{1F3A8} Page palette</div>
      <p class="sdp-muted" style="margin: 0 0 8px 0;">
        Every colour used on this page, merged and counted. Click a swatch to copy it; hover to outline where it is used.
      </p>
      <div class="sdp-row">
        <label class="sdp-muted" for="cpal-format">Format</label>
        <select id="cpal-format" class="sdp-select">
          <option value="hex">HEX</option><option value="rgb">RGB</option><option value="hsl">HSL</option>
        </select>
        <label class="sdp-muted" style="display:flex; align-items:center; gap:4px; cursor:pointer;">
          <input type="checkbox" id="cpal-hue"> Group by hue
        </label>
      </div>
      <div id="cpal-progress" class="sdp-muted" style="margin-top:6px;" aria-live="polite">Scanning page colours\u2026</div>
    </div>
    <div id="cpal-groups"></div>
    <div class="audit-card" id="cpal-export-card">
      <div class="audit-card-title">Export</div>
      <div class="sdp-row">
        <button type="button" class="hud-btn" id="cpal-export-css">CSS variables</button>
        <button type="button" class="hud-btn" id="cpal-export-json">JSON</button>
        <button type="button" class="hud-btn" id="cpal-export-tw">Tailwind</button>
      </div>
    </div>
    ${contrastCardHTML("cpal")}
  `;
    const allEntries = () => {
      if (!bucket) return [];
      const merged = [];
      for (const g of GROUPS) {
        for (const e of bucket.byGroup[g.id]) {
          const m = merged.find((x) => near(x.c, e.c));
          if (m) m.count += e.count;
          else merged.push({ c: e.c, count: e.count });
        }
      }
      return merged.sort((a, b) => b.count - a.count);
    };
    const swatchHTML = (e, key) => {
      const rgb = formatColor(toHex(e.c), "rgb");
      const primary = formatColor(rgb, fmt);
      const secondary = formatColor(rgb, fmt === "hex" ? "rgb" : "hex");
      return `
      <div class="swatch-card" data-key="${escapeHTML(key)}" data-color="${escapeHTML(rgb)}" data-copy="${escapeHTML(primary)}" role="button" tabindex="0" title="Copy ${escapeHTML(primary)}">
        <div class="swatch-color"></div>
        <div class="swatch-text">${escapeHTML(primary)}</div>
        <div class="swatch-text" style="opacity:0.6;">${escapeHTML(secondary)}</div>
        <div style="font-size: 8px; color: var(--text-secondary);">${e.count} times</div>
      </div>`;
    };
    const entryIndex = /* @__PURE__ */ new Map();
    const render = (slot) => {
      const host = slot.querySelector("#cpal-groups");
      if (!host || !bucket) return;
      entryIndex.clear();
      let html = "";
      if (groupByHue) {
        const list = allEntries().map((e) => ({ ...e, hsl: rgbToHsl(e.c.r, e.c.g, e.c.b) }));
        list.sort((a, b) => {
          const ga = a.hsl.s < 10 ? -1 : a.hsl.h, gb = b.hsl.s < 10 ? -1 : b.hsl.h;
          return ga - gb || a.hsl.l - b.hsl.l;
        });
        const els = /* @__PURE__ */ new Map();
        for (const g of GROUPS) for (const e of bucket.byGroup[g.id]) {
          const k = toHex(e.c);
          els.set(k, (els.get(k) || []).concat(e.els).slice(0, MAX_REFS));
        }
        html = `<div style="margin-bottom:12px;"><span class="sdp-muted" style="display:block; margin-bottom:6px; font-weight:700; text-transform:uppercase;">All colours by hue (${list.length})</span>
        <div class="color-swatches-grid">${list.map((e, i) => {
          const key = `hue-${i}`;
          entryIndex.set(key, els.get(toHex(e.c)) || []);
          return swatchHTML(e, key);
        }).join("")}</div></div>`;
      } else {
        for (const g of GROUPS) {
          const list = bucket.byGroup[g.id].slice().sort((a, b) => b.count - a.count);
          html += `
          <div style="margin-bottom:12px;" data-group="${g.id}">
            <span style="font-size: 10px; text-transform: uppercase; color: var(--text-secondary); display: block; margin-bottom: 6px; font-weight: 700;">${escapeHTML(g.label)} colors (${list.length})</span>
            <div class="color-swatches-grid">
              ${list.length ? list.map((e, i) => {
            const key = `${g.id}-${i}`;
            entryIndex.set(key, e.els);
            return swatchHTML(e, key);
          }).join("") : `<div class="sdp-muted" style="padding:6px;">None found.</div>`}
            </div>
          </div>`;
        }
      }
      host.innerHTML = html;
      host.querySelectorAll(".swatch-card").forEach((swatch) => {
        swatch.querySelector(".swatch-color").style.backgroundColor = swatch.getAttribute("data-color");
        const copy = () => {
          const colorVal = swatch.getAttribute("data-copy");
          if (contrast && contrast.armed()) {
            contrast.fill(contrast.armed(), toHex(parseColor(swatch.getAttribute("data-color"))));
          }
          navigator.clipboard.writeText(colorVal).then(
            () => showToast(`Copied color: ${colorVal}`),
            () => showToast(`Clipboard blocked on this page: ${colorVal}`)
          );
        };
        swatch.onclick = copy;
        swatch.onkeydown = (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            copy();
          }
        };
        const show = () => showOutlines(entryIndex.get(swatch.dataset.key) || [], { color: "#f472b6" });
        swatch.onmouseenter = show;
        swatch.onfocus = show;
        swatch.onmouseleave = hideOutlines;
        swatch.onblur = hideOutlines;
      });
    };
    const exportList = () => allEntries().map((e) => toHex(e.c));
    openDrawer("Color Palette", "Every colour used on the page", shell, (slot) => {
      const sel = slot.querySelector("#cpal-format");
      sel.value = fmt;
      sel.onchange = () => {
        fmt = sel.value;
        try {
          chrome.storage.local.set({ colorFormat: fmt });
        } catch (e) {
        }
        render(slot);
      };
      slot.querySelector("#cpal-hue").onchange = (e) => {
        groupByHue = e.target.checked;
        render(slot);
      };
      slot.querySelector("#cpal-export-css").onclick = () => {
        const css = `:root {
${exportList().map((h, i) => `  --color-${i + 1}: ${h};`).join("\n")}
}`;
        copyText(css, showToast, "Copied palette as CSS custom properties");
      };
      slot.querySelector("#cpal-export-json").onclick = () => {
        const out = {};
        for (const g of GROUPS) out[g.id] = (bucket ? bucket.byGroup[g.id] : []).slice().sort((a, b) => b.count - a.count).map((e) => ({ hex: toHex(e.c), count: e.count }));
        copyText(JSON.stringify(out, null, 2), showToast, "Copied palette as JSON");
      };
      slot.querySelector("#cpal-export-tw").onclick = () => {
        const lines = exportList().map((h, i) => `      'brand-${i + 1}': '${h}',`);
        const tw = `// tailwind.config.js
module.exports = {
  theme: {
    extend: {
      colors: {
${lines.join("\n")}
      },
    },
  },
};`;
        copyText(tw, showToast, "Copied palette as a Tailwind colors object");
      };
      contrast = wireContrastCard(slot, "cpal");
      const progress = slot.querySelector("#cpal-progress");
      scanPageColors((n) => {
        if (progress.isConnected) progress.textContent = `Scanning page colours\u2026 ${n} elements`;
      }, abort.signal).then((b) => {
        if (abort.signal.aborted || state.activeTool !== "color-palette") return;
        bucket = b;
        const total = allEntries().length;
        progress.textContent = `${total} unique colours found.`;
        render(slot);
      });
    });
  }
  var GROUPS, MAX_REFS, near, ColorBucket;
  var init_color_palette = __esm({
    "src/features/color-palette.js"() {
      init_state();
      init_drawer();
      init_toast();
      init_highlight();
      init_multi_outline();
      init_tool_manager();
      init_utils();
      init_settings_store();
      init_contrast_card();
      GROUPS = [
        { id: "text", label: "Text" },
        { id: "background", label: "Background" },
        { id: "border", label: "Border" },
        { id: "other", label: "Other (outline, SVG, shadow, decoration)" }
      ];
      MAX_REFS = 20;
      near = (a, b) => Math.abs(a.r - b.r) < 3 && Math.abs(a.g - b.g) < 3 && Math.abs(a.b - b.b) < 3 && Math.abs((a.a ?? 1) - (b.a ?? 1)) < 0.02;
      ColorBucket = class {
        constructor() {
          this.byGroup = { text: [], background: [], border: [], other: [] };
        }
        add(group, c, el) {
          if (!c || c.a === 0) return;
          const list = this.byGroup[group];
          let entry = list.find((e) => near(e.c, c));
          if (!entry) {
            entry = { c: { r: c.r, g: c.g, b: c.b, a: c.a ?? 1 }, count: 0, els: [] };
            list.push(entry);
          }
          entry.count++;
          if (el && entry.els.length < MAX_REFS && !entry.els.includes(el)) entry.els.push(el);
        }
      };
    }
  });

  // src/features/extract-images.js
  function setupExtractImages() {
    const imagesMap = /* @__PURE__ */ new Map();
    let seq = 0;
    const addImage = (raw, type, alt = "") => {
      const src = safeImageUrl(raw);
      if (!src) return;
      if (!imagesMap.has(src)) {
        imagesMap.set(src, {
          id: `img-${++seq}`,
          src,
          type,
          alt: alt || "",
          width: 0,
          height: 0,
          sizeClass: "Unknown"
        });
      }
    };
    const srcsetUrls = (srcset) => String(srcset || "").split(/,\s+(?=\S)/).map((c) => c.trim().split(/\s+/)[0]).filter(Boolean);
    if (getSetting("extractMetaTags")) {
      document.querySelectorAll("link[rel*='icon']").forEach((el) => {
        addImage(el.getAttribute("href"), "Favicon");
      });
      document.querySelectorAll("meta[property='og:image'], meta[property='og:image:url'], meta[name='twitter:image'], meta[property='twitter:image']").forEach((el) => {
        addImage(el.getAttribute("content"), "OG");
      });
    }
    document.querySelectorAll("img").forEach((img) => {
      addImage(img.currentSrc || img.getAttribute("src"), "Image", img.alt);
      if (img.getAttribute("src")) addImage(img.getAttribute("src"), "Image", img.alt);
      srcsetUrls(img.getAttribute("srcset")).forEach((u) => addImage(u, "Image", img.alt));
    });
    document.querySelectorAll("picture source[srcset]").forEach((srcEl) => {
      srcsetUrls(srcEl.getAttribute("srcset")).forEach((u) => addImage(u, "Image"));
    });
    if (getSetting("extractBgImages")) {
      document.querySelectorAll("*").forEach((el) => {
        if (el.id === "super-webdev-hud-host") return;
        const bg = window.getComputedStyle(el).backgroundImage;
        if (bg && bg !== "none") {
          const re2 = /url\(\s*(["']?)(.*?)\1\s*\)/g;
          let m;
          while (m = re2.exec(bg)) addImage(m[2], "Background");
        }
      });
    }
    document.querySelectorAll("svg").forEach((svg) => {
      if (svg.parentElement && svg.parentElement.closest("svg")) return;
      try {
        const svgString = new XMLSerializer().serializeToString(svg);
        const encoded = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgString)));
        addImage(encoded, "SVG", "Inline SVG");
      } catch (e) {
      }
    });
    let imagesList = Array.from(imagesMap.values());
    let activeTypeFilter = "All";
    let activeSizeFilter = "All";
    let searchQuery = "";
    const matchesFilters = (img) => {
      if (activeTypeFilter !== "All" && img.type !== activeTypeFilter) return false;
      if (activeSizeFilter !== "All" && img.width > 0) {
        if (activeSizeFilter === "Small" && img.width > 200) return false;
        if (activeSizeFilter === "Medium" && (img.width <= 200 || img.width > 800)) return false;
        if (activeSizeFilter === "Large" && img.width <= 800) return false;
      }
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return img.src.toLowerCase().includes(q) || img.alt.toLowerCase().includes(q);
      }
      return true;
    };
    let reconcileTimer = null;
    const scheduleSizeReconcile = (slot) => {
      if (reconcileTimer) clearTimeout(reconcileTimer);
      reconcileTimer = setTimeout(() => {
        reconcileTimer = null;
        renderGrid(slot);
      }, 250);
    };
    const renderGrid = (slot) => {
      const filtered = imagesList.filter(matchesFilters);
      const listHTML = filtered.map((img) => `
        <div class="img-card">
          <div class="img-card-preview">
            <img src="${escapeHTML(img.src)}" alt="${escapeHTML(img.alt)}" />
            <span class="img-card-type">${escapeHTML(img.type)}</span>
          </div>
          <div class="img-card-body">
            <div class="img-card-meta">
              <span class="img-card-name" title="${escapeHTML(img.src)}">${escapeHTML(fileNameFor(img, 0))}</span>
              <span class="img-res">-</span>
            </div>
            <div class="img-card-actions">
              <button type="button" class="img-icon-btn extract-img-copy-btn" data-url="${escapeHTML(img.src)}" aria-label="Copy image URL" title="Copy URL"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg></button>
              <button type="button" class="img-icon-btn extract-img-open-btn" data-url="${escapeHTML(img.src)}" aria-label="Open image in new tab" title="Open in new tab"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg></button>
              <button type="button" class="img-dl-btn extract-img-dl-btn" data-url="${escapeHTML(img.src)}" aria-label="Download image" title="Download"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg><span>Save</span></button>
            </div>
          </div>
        </div>
      `).join("");
      slot.querySelector("#images-grid-slot").innerHTML = listHTML || '<div class="img-empty">No images match these filters.</div>';
      slot.querySelector("#img-count-slot").textContent = filtered.length;
      slot.querySelectorAll(".img-card img").forEach((imgEl) => {
        const updateRes = () => {
          imgEl.setAttribute("data-loaded", "true");
          const resLabel = imgEl.parentElement.nextElementSibling.querySelector(".img-res");
          if (resLabel) {
            resLabel.textContent = `${imgEl.naturalWidth}x${imgEl.naturalHeight}`;
          }
          const entry = imagesList.find((im) => im.src === imgEl.getAttribute("src"));
          if (entry) {
            const firstMeasure = entry.width === 0;
            entry.width = imgEl.naturalWidth;
            entry.height = imgEl.naturalHeight;
            if (firstMeasure && activeSizeFilter !== "All") {
              scheduleSizeReconcile(slot);
            }
          }
        };
        if (imgEl.complete) {
          updateRes();
        } else {
          imgEl.onload = updateRes;
        }
      });
      slot.querySelectorAll(".extract-img-copy-btn").forEach((btn) => {
        btn.onclick = () => {
          navigator.clipboard.writeText(btn.getAttribute("data-url"));
          showToast("Copied image URL!");
        };
      });
      slot.querySelectorAll(".extract-img-open-btn").forEach((btn) => {
        btn.onclick = () => {
          const url = btn.getAttribute("data-url");
          if (url.startsWith("data:")) {
            showToast("Inline images can't be opened in a tab; use Download");
            return;
          }
          window.open(url, "_blank", "noopener,noreferrer");
        };
      });
      slot.querySelectorAll(".extract-img-dl-btn").forEach((btn, idx) => {
        btn.onclick = () => {
          const url = btn.getAttribute("data-url");
          const entry = imagesList.find((im) => im.src === url);
          requestDownload(url, fileNameFor(entry || { src: url, type: "Image" }, idx + 1));
          showToast("Download started...");
        };
      });
    };
    const TYPE_ORDER = ["Image", "Background", "SVG", "Favicon", "OG"];
    const presentTypes = TYPE_ORDER.filter((t) => imagesList.some((im) => im.type === t));
    const typeChips = ["All", ...presentTypes].map((t) => `
      <button type="button" class="img-chip type-filter-chip ${activeTypeFilter === t ? "active" : ""}" data-type="${t}" aria-pressed="${activeTypeFilter === t}">${t}</button>
    `).join("");
    const sizeChips = ["All", "Small", "Medium", "Large"].map((s) => `
      <button type="button" class="img-chip img-chip-size size-filter-chip ${activeSizeFilter === s ? "active" : ""}" data-size="${s}" aria-pressed="${activeSizeFilter === s}">${s}</button>
    `).join("");
    const styles = `
      <style>
        .img-tool, .img-tool * { box-sizing: border-box; }
        .img-search { position: relative; margin-bottom: 10px; }
        .img-search svg { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); pointer-events: none; }
        .img-search input { width: 100%; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 8px 10px 8px 30px; color: var(--text-primary); font-size: 12px; outline: none; }
        .img-search input:focus { border-color: var(--accent-purple); }
        .img-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
        .img-chip { background: rgba(255,255,255,0.06); color: var(--text-primary); border: 1px solid transparent; border-radius: 12px; padding: 3px 10px; font-size: 11px; cursor: pointer; }
        .img-chip.active { background: var(--accent-purple); color: #fff; }
        .img-chip-size { background: none; color: var(--text-secondary); border-color: rgba(255,255,255,0.12); }
        .img-chip-size.active { background: rgba(255,255,255,0.16); color: var(--text-primary); }
        .img-toolbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin: 4px 0 12px; padding-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,0.06); }
        .img-count { font-size: 12px; color: var(--text-primary); font-weight: 600; }
        .img-count span { color: var(--accent-purple); }
        .img-toolbar-actions { display: flex; gap: 6px; }
        .img-small-btn { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 6px; padding: 4px 8px; color: var(--text-primary); font-size: 10px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
        #images-grid-slot { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
        .img-card { min-width: 0; background: #15151b; border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; }
        .img-card-preview { position: relative; height: 104px; display: flex; justify-content: center; align-items: center; padding: 8px;
          background-color: #3a3a44;
          background-image: linear-gradient(45deg, #4a4a55 25%, transparent 25%), linear-gradient(-45deg, #4a4a55 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #4a4a55 75%), linear-gradient(-45deg, transparent 75%, #4a4a55 75%);
          background-size: 14px 14px; background-position: 0 0, 0 7px, 7px -7px, -7px 0; }
        .img-tool[data-bg="light"] .img-card-preview { background-color: #ffffff; background-image: linear-gradient(45deg, #e4e4e7 25%, transparent 25%), linear-gradient(-45deg, #e4e4e7 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e4e4e7 75%), linear-gradient(-45deg, transparent 75%, #e4e4e7 75%); }
        .img-tool[data-bg="dark"] .img-card-preview { background-color: #0b0b10; background-image: none; }
        .img-card-preview img { max-width: 100%; max-height: 100%; object-fit: contain; }
        .img-card-type { position: absolute; top: 6px; left: 6px; background: var(--accent-purple); color: #fff; font-size: 9px; font-weight: 600; padding: 2px 6px; border-radius: 4px; text-transform: uppercase; }
        .img-card-body { padding: 8px; display: flex; flex-direction: column; gap: 6px; border-top: 1px solid rgba(255,255,255,0.05); background: #0a0a0f; min-width: 0; }
        .img-card-meta { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; }
        .img-card-name { color: var(--text-secondary); min-width: 0; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .img-res { color: #fff; font-weight: 600; flex-shrink: 0; }
        .img-card-actions { display: flex; gap: 4px; min-width: 0; }
        .img-icon-btn { flex: 0 0 26px; height: 26px; background: rgba(255,255,255,0.06); border: none; border-radius: 6px; cursor: pointer; color: var(--text-secondary); display: inline-flex; align-items: center; justify-content: center; padding: 0; }
        .img-icon-btn:hover { color: var(--text-primary); background: rgba(255,255,255,0.12); }
        .img-dl-btn { flex: 1 1 auto; min-width: 0; height: 26px; background: var(--accent-purple); border: none; border-radius: 6px; cursor: pointer; color: #fff; display: inline-flex; align-items: center; justify-content: center; gap: 4px; font-weight: 600; font-size: 10px; padding: 0 6px; overflow: hidden; }
        .img-empty { font-size: 12px; color: var(--text-secondary); text-align: center; padding: 20px; grid-column: 1 / -1; }
      </style>`;
    const contentHTML = `${styles}
      <div class="img-tool" data-bg="checker">
        <div class="img-search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-secondary)" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          <input type="text" id="img-search-input" placeholder="Search by URL or alt text" aria-label="Search images" />
        </div>
        <div class="img-chips" id="type-filters-slot" role="group" aria-label="Filter by type">${typeChips}</div>
        <div class="img-chips" id="size-filters-slot" role="group" aria-label="Filter by width">${sizeChips}</div>

        <div class="img-toolbar">
          <div class="img-count">Found <span id="img-count-slot">${imagesList.length}</span> images</div>
          <div class="img-toolbar-actions">
            <button type="button" id="img-bg-toggle" class="img-small-btn" title="Change the preview background (helps with dark or white icons)">Background: checker</button>
            <button type="button" id="extract-dl-all-btn" class="img-small-btn">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
              Download all
            </button>
          </div>
        </div>

        <div id="images-grid-slot"></div>
      </div>
    `;
    openDrawer("Extract Images", "Media asset download center", contentHTML, (slot) => {
      renderGrid(slot);
      slot.querySelector("#img-search-input").addEventListener("input", (e) => {
        searchQuery = e.target.value;
        renderGrid(slot);
      });
      slot.querySelectorAll(".type-filter-chip").forEach((chip) => {
        chip.onclick = () => {
          slot.querySelectorAll(".type-filter-chip").forEach((c) => {
            c.classList.remove("active");
            c.setAttribute("aria-pressed", "false");
          });
          chip.classList.add("active");
          chip.setAttribute("aria-pressed", "true");
          activeTypeFilter = chip.getAttribute("data-type");
          renderGrid(slot);
        };
      });
      slot.querySelectorAll(".size-filter-chip").forEach((chip) => {
        chip.onclick = () => {
          slot.querySelectorAll(".size-filter-chip").forEach((c) => {
            c.classList.remove("active");
            c.setAttribute("aria-pressed", "false");
          });
          chip.classList.add("active");
          chip.setAttribute("aria-pressed", "true");
          activeSizeFilter = chip.getAttribute("data-size");
          renderGrid(slot);
        };
      });
      const tool = slot.querySelector(".img-tool");
      const bgBtn = slot.querySelector("#img-bg-toggle");
      const BG_MODES = ["checker", "light", "dark"];
      bgBtn.onclick = () => {
        const next = BG_MODES[(BG_MODES.indexOf(tool.dataset.bg) + 1) % BG_MODES.length];
        tool.dataset.bg = next;
        bgBtn.textContent = `Background: ${next}`;
      };
      const dlAllBtn = slot.querySelector("#extract-dl-all-btn");
      dlAllBtn.onclick = () => {
        showToast("Downloading filtered images...");
        const filtered = imagesList.filter(matchesFilters);
        filtered.forEach((img, idx) => {
          setTimeout(() => requestDownload(img.src, fileNameFor(img, idx + 1)), idx * 150);
        });
      };
    });
  }
  function fileNameFor(img, n) {
    const src = img.src || "";
    const dataMatch = /^data:image\/([a-z0-9.+-]+)/i.exec(src);
    if (dataMatch) {
      const ext = MIME_EXT[dataMatch[1].toLowerCase()] || "png";
      return `${(img.type || "image").toLowerCase()}-${n || 1}.${ext}`;
    }
    try {
      const u = new URL(src);
      const base = decodeURIComponent(u.pathname.split("/").pop() || "").replace(/[^\w.\-]+/g, "_").slice(-80);
      if (KNOWN_EXT.test(base)) return base;
      return `${base || "image"}${n ? "-" + n : ""}.png`;
    } catch (e) {
      return `image-${n || 1}.png`;
    }
  }
  function requestDownload(url, filename) {
    chrome.runtime.sendMessage({ action: "downloadFile", url, filename }, (res) => {
      if (chrome.runtime.lastError || res && res.error) {
        showToast(`Download failed: ${res && res.error || chrome.runtime.lastError.message}`);
      }
    });
  }
  var MIME_EXT, KNOWN_EXT;
  var init_extract_images = __esm({
    "src/features/extract-images.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
      init_settings_store();
      MIME_EXT = { "svg+xml": "svg", "jpeg": "jpg", "jpg": "jpg", "png": "png", "gif": "gif", "webp": "webp", "avif": "avif", "x-icon": "ico", "vnd.microsoft.icon": "ico", "bmp": "bmp" };
      KNOWN_EXT = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i;
    }
  });

  // src/features/move-element.js
  function setupMoveElement() {
    function drawMoveDrawer() {
      const logsHTML = state.undoStacks.movedElements.map((move, i) => `
        <div class="drawer-history-item">
          <span class="drawer-history-name">&lt;${move.element.tagName.toLowerCase()}&gt; translated</span>
          <button class="hud-btn move-single-restore" data-idx="${i}" style="padding:2px 6px; font-size:9px;">Reset</button>
        </div>
      `).join("");
      const contentHTML = `
        <div class="audit-card">
          <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
            <span>\u{1F5B1}\uFE0F</span> Reposition layout modules
          </div>
          <p style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
            1. Hover and <b>click</b> an element to select it.
            <br>2. <b>Drag it</b> around the screen, or use the <b>arrow keys</b> (Shift for 10px steps).
            <br>3. Click or press Esc to release it; Esc again closes the tool.
          </p>
        </div>
        <div style="margin-top:16px;">
          <span style="font-size: 11px; color: var(--text-secondary); display: block; margin-bottom: 8px;">Moved components (${state.undoStacks.movedElements.length}):</span>
          <div class="custom-scroll" style="display:flex; flex-direction:column; gap:6px; max-height:180px; overflow-y:auto;">
            ${logsHTML || `<div style="font-size:10px; color:var(--text-secondary); text-align:center; padding:10px;">No components moved.</div>`}
          </div>
        </div>
      `;
      openDrawer("Move Element", "Drag & Drop layouts positioner", contentHTML, (slot) => {
        slot.querySelectorAll(".move-single-restore").forEach((btn) => {
          btn.onclick = () => {
            const idx = parseInt(btn.getAttribute("data-idx"));
            const record = state.undoStacks.movedElements[idx];
            if (record) {
              record.element.style.transform = record.oldTransform;
              if (state.moveOriginalTransforms) state.moveOriginalTransforms.delete(record.element);
              state.undoStacks.movedElements.splice(idx, 1);
              showToast("Restored translation position");
              drawMoveDrawer();
            }
          };
        });
      });
    }
    drawMoveDrawer();
    trackListener(document, "mouseover", (e) => {
      if (isHUDElement(e.target) || e.target === document.body || e.target === document.documentElement) return;
      if (state.selectedElementForMove) return;
      const rect = e.target.getBoundingClientRect();
      showHighlight(rect, `${e.target.tagName.toLowerCase()} (Click to select)`);
    }, true);
    trackListener(document, "mouseout", (e) => {
      if (isHUDElement(e.target) || state.selectedElementForMove) return;
      hideHighlight();
    }, true);
    trackListener(document, "click", (e) => {
      if (isHUDElement(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (justDragged) {
        justDragged = false;
        return;
      }
      if (e.target === document.body || e.target === document.documentElement) return;
      if (state.selectedElementForMove) {
        recordMove(state.selectedElementForMove);
        state.selectedElementForMove = null;
        hideHighlight();
        showToast("Element released");
      } else {
        selectForMove(e.target);
        const rect = e.target.getBoundingClientRect();
        showHighlight(rect, `${e.target.tagName.toLowerCase()} (Ready to move. Drag or Arrows)`, "var(--accent-purple)");
      }
    }, true);
    function getTranslate(el) {
      const t = window.getComputedStyle(el).transform;
      if (!t || t === "none") return { x: 0, y: 0 };
      try {
        const m = new DOMMatrix(t);
        return { x: m.m41, y: m.m42 };
      } catch (err) {
        return { x: 0, y: 0 };
      }
    }
    function selectForMove(el) {
      state.selectedElementForMove = el;
      if (!state.moveOriginalTransforms) state.moveOriginalTransforms = /* @__PURE__ */ new WeakMap();
      if (!state.moveOriginalTransforms.has(el)) {
        state.moveOriginalTransforms.set(el, el.style.transform || "");
      }
    }
    function recordMove(el) {
      if (!el || !state.moveOriginalTransforms) return;
      const original = state.moveOriginalTransforms.get(el) || "";
      const existing = state.undoStacks.movedElements.find((m) => m.element === el);
      if (!existing) {
        state.undoStacks.movedElements.push({ element: el, oldTransform: original });
        drawMoveDrawer();
      }
    }
    trackListener(document, "keydown", (e) => {
      if (!state.selectedElementForMove || isTypingTarget(e)) return;
      const el = state.selectedElementForMove;
      const { x: curX, y: curY } = getTranslate(el);
      let tx = curX, ty = curY;
      const step = e.shiftKey ? 10 : 1;
      let handled = false;
      switch (e.key) {
        case "ArrowUp":
          ty -= step;
          handled = true;
          break;
        case "ArrowDown":
          ty += step;
          handled = true;
          break;
        case "ArrowLeft":
          tx -= step;
          handled = true;
          break;
        case "ArrowRight":
          tx += step;
          handled = true;
          break;
        case "Escape":
          markKeyHandled(e);
          recordMove(el);
          state.selectedElementForMove = null;
          hideHighlight();
          showToast("Move ended");
          break;
      }
      if (handled) {
        e.preventDefault();
        el.style.transform = `translate(${tx}px, ${ty}px)`;
        const rect = el.getBoundingClientRect();
        showHighlight(rect, `${el.tagName.toLowerCase()} (Ready to move. Drag or Arrows)`, "var(--accent-purple)");
      }
    }, true);
    let isDragging = false;
    let justDragged = false;
    let dragStartX = 0, dragStartY = 0;
    let initialTx = 0, initialTy = 0;
    trackListener(document, "mousedown", (e) => {
      if (!state.selectedElementForMove || isHUDElement(e.target)) return;
      if (e.target !== state.selectedElementForMove && !state.selectedElementForMove.contains(e.target)) return;
      isDragging = true;
      justDragged = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      const { x, y } = getTranslate(state.selectedElementForMove);
      initialTx = x;
      initialTy = y;
      e.preventDefault();
    }, true);
    trackListener(document, "mousemove", (e) => {
      if (!isDragging || !state.selectedElementForMove) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) justDragged = true;
      state.selectedElementForMove.style.transform = `translate(${initialTx + dx}px, ${initialTy + dy}px)`;
      const rect = state.selectedElementForMove.getBoundingClientRect();
      showHighlight(rect, `${state.selectedElementForMove.tagName.toLowerCase()} (Dragging...)`, "var(--accent-purple)");
    }, true);
    trackListener(document, "mouseup", () => {
      if (isDragging) {
        isDragging = false;
        if (justDragged) {
          recordMove(state.selectedElementForMove);
          setTimeout(() => {
            justDragged = false;
          }, 0);
        }
      }
    }, true);
  }
  var init_move_element = __esm({
    "src/features/move-element.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
    }
  });

  // src/features/delete-element.js
  function setupDeleteElement() {
    function drawDeleteDrawer() {
      const logsHTML = state.undoStacks.deletedElements.map((del, i) => `
        <div class="drawer-history-item">
          <span class="drawer-history-name">&lt;${del.element.tagName.toLowerCase()}&gt; hidden</span>
          <button class="hud-btn del-single-restore" data-idx="${i}" style="padding:2px 6px; font-size:9px;">Restore</button>
        </div>
      `).join("");
      const contentHTML = `
        <div class="audit-card">
          <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
            <span>\u{1F5D1}\uFE0F</span> Element Eraser Active
          </div>
          <p style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
            Click on any webpage element to hide it (<code>display: none</code>). Ctrl+Z / \u2318Z restores the last one; Esc exits.
          </p>
        </div>
        <div style="margin-top:16px;">
          <span style="font-size: 11px; color: var(--text-secondary); display: block; margin-bottom: 8px;">Hidden components (${state.undoStacks.deletedElements.length}):</span>
          <div class="custom-scroll" style="display:flex; flex-direction:column; gap:6px; max-height:180px; overflow-y:auto;">
            ${logsHTML || `<div style="font-size:10px; color:var(--text-secondary); text-align:center; padding:10px;">No elements hidden.</div>`}
          </div>
        </div>
      `;
      openDrawer("Delete Element", "Hide element components", contentHTML, (slot) => {
        slot.querySelectorAll(".del-single-restore").forEach((btn) => {
          btn.onclick = () => {
            const idx = parseInt(btn.getAttribute("data-idx"));
            const record = state.undoStacks.deletedElements[idx];
            if (record) {
              restore(record);
              state.undoStacks.deletedElements.splice(idx, 1);
              showToast("Restored hidden element layout");
              drawDeleteDrawer();
            }
          };
        });
      });
    }
    drawDeleteDrawer();
    const isPageRoot = (el) => !el || el === document.body || el === document.documentElement;
    const isLargeContainer = (el) => {
      if (/^(main|header|footer|nav|aside|form|table|article)$/i.test(el.tagName) && el.parentElement === document.body) return true;
      const r = el.getBoundingClientRect();
      const area = r.width * r.height;
      return el.getElementsByTagName("*").length >= 40 || area >= window.innerWidth * window.innerHeight * 0.5;
    };
    let armed = null;
    const disarm = () => {
      armed = null;
    };
    const hideElement = (el) => {
      state.undoStacks.deletedElements.push({
        element: el,
        oldDisplay: el.style.getPropertyValue("display"),
        oldPriority: el.style.getPropertyPriority("display")
      });
      el.style.setProperty("display", "none", "important");
      hideHighlight();
      showToast("Element hidden (Ctrl+Z to undo)");
      drawDeleteDrawer();
    };
    trackListener(document, "mouseover", (e) => {
      if (isHUDElement(e.target) || isPageRoot(e.target)) return;
      const rect = e.target.getBoundingClientRect();
      const label = armed === e.target ? `Click again to delete ${e.target.tagName.toLowerCase()} (large container)` : `Delete: ${e.target.tagName.toLowerCase()} (Click to erase)`;
      showHighlight(rect, label, "var(--accent-rose)");
    }, true);
    trackListener(document, "mouseout", (e) => {
      if (isHUDElement(e.target)) return;
      hideHighlight();
    }, true);
    trackListener(document, "click", (e) => {
      if (isHUDElement(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      const el = e.target;
      if (isPageRoot(el)) return;
      if (getSetting("deleteConfirm") && isLargeContainer(el) && armed !== el) {
        armed = el;
        showHighlight(el.getBoundingClientRect(), `Click again to delete ${el.tagName.toLowerCase()} (large container)`, "var(--accent-rose)");
        showToast("Large container: click it again to delete");
        return;
      }
      disarm();
      hideElement(el);
    }, true);
    trackListener(document, "keydown", (e) => {
      if (isTypingTarget(e)) return;
      if (e.key === "Escape" && armed) {
        markKeyHandled(e);
        disarm();
        hideHighlight();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        const record = state.undoStacks.deletedElements.pop();
        if (!record) return;
        e.preventDefault();
        restore(record);
        showToast("Restored last hidden element");
        drawDeleteDrawer();
      }
    }, true);
  }
  function restore(record) {
    if (record.oldDisplay) {
      record.element.style.setProperty("display", record.oldDisplay, record.oldPriority || "");
    } else {
      record.element.style.removeProperty("display");
    }
  }
  var init_delete_element = __esm({
    "src/features/delete-element.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
      init_settings_store();
    }
  });

  // src/features/export-element.js
  function setupExportElement() {
    const guideHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
          <span>\u{1F4E4}</span> Code Exporter Active
        </div>
        <p style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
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
      if (!e.isTrusted || isHUDElement(e.target)) return;
      if (e.target === document.documentElement) return;
      e.preventDefault();
      e.stopPropagation();
      renderExportDetailsInDrawer(e.target);
    }, true);
  }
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
  function buildExport(element) {
    const tag = element.tagName.toLowerCase();
    const inline = !!getSetting("exportInlineCSS");
    const clone = element.cloneNode(true);
    clone.querySelectorAll("script").forEach((n) => n.remove());
    [clone, ...clone.querySelectorAll("*")].forEach((n) => {
      for (const attr of Array.from(n.attributes)) {
        if (/^on/i.test(attr.name)) n.removeAttribute(attr.name);
      }
    });
    let cssText = `/* Exported style rules for <${tag}> */
.exported-element {
`;
    for (const [p, v] of declarations(element, null, true)) cssText += `  ${p}: ${v};
`;
    cssText += `}
`;
    if (inline) {
      const origAll = Array.from(element.querySelectorAll("*")).filter((n) => n.tagName.toLowerCase() !== "script");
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
  function renderExportDetailsInDrawer(element) {
    const detailsSlot = state.shadowRoot.getElementById("export-element-details");
    if (!detailsSlot) return;
    detailsSlot.style.display = "block";
    const { tag, html: htmlClean, css: cssText } = buildExport(element);
    detailsSlot.innerHTML = `
      <div style="font-size:11px; color:var(--text-secondary); margin-bottom:12px; border-top: 1px solid rgba(255,255,255,0.06); padding-top:12px;">Export &lt;${escapeHTML(tag)}&gt; snippet:</div>
      <div style="display:flex; flex-direction:column; gap:12px;">
        <button id="export-dl-btn" class="hud-btn primary" style="justify-content:center; padding:10px;">\u{1F4BE} Download HTML/CSS</button>
        <button id="export-copy-btn" class="hud-btn" style="justify-content:center; padding:10px;">\u{1F4CB} Copy HTML</button>
        <button id="export-cp-btn" class="hud-btn" style="justify-content:center; padding:10px; background:#000; border-color:#222;">\u{1F680} Open in CodePen</button>
      </div>
      <div style="margin-top:16px;">
        <span style="font-size:11px; color:var(--text-secondary); display:block; margin-bottom:6px;">Clean HTML:</span>
        <textarea aria-label="Exported HTML" style="width:100%; height:100px; font-size:10px; font-family:monospace; background:rgba(0,0,0,0.2); border:1px solid rgba(255,255,255,0.06); border-radius:6px; color:#c8c8d0; padding:6px; resize:none;" readonly></textarea>
      </div>
    `;
    detailsSlot.querySelector("textarea").value = htmlClean;
    detailsSlot.querySelector("#export-dl-btn").onclick = () => {
      const fullHTML = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Exported ${tag}</title>
  <style>
    body { background: #ffffff; display:flex; justify-content:center; align-items:center; min-height:100vh; margin:0; }
    ${cssText}
  </style>
</head>
<body>
  ${htmlClean}
</body>
</html>`;
      const blob = new Blob([fullHTML], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `exported-${tag}.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1e4);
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
      showToast("Opening CodePen\u2026");
    };
  }
  var ROOT_PROPS, INHERITED_PROPS, BOX_PROPS;
  var init_export_element = __esm({
    "src/features/export-element.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
      init_settings_store();
      ROOT_PROPS = [
        "background-color",
        "background-image",
        "color",
        "font-family",
        "font-size",
        "font-weight",
        "line-height",
        "text-align",
        "padding",
        "margin",
        "border",
        "border-radius",
        "box-shadow",
        "width",
        "height",
        "display",
        "flex-direction",
        "flex-wrap",
        "justify-content",
        "align-items",
        "gap",
        "grid-template-columns",
        "grid-template-rows"
      ];
      INHERITED_PROPS = ["color", "font-family", "font-size", "font-weight", "line-height", "text-align", "letter-spacing", "text-transform"];
      BOX_PROPS = {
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
    }
  });

  // src/features/page-ruler.js
  function measurable(el) {
    if (!el || el.nodeType !== 1 || isHUDElement(el)) return null;
    while (el && el.ownerSVGElement) el = el.ownerSVGElement;
    if (!el || el === document.documentElement) return null;
    return el;
  }
  function measureBetween(a, b) {
    const lines = [];
    const parts = [];
    const contains = (o, i) => i.left >= o.left && i.right <= o.right && i.top >= o.top && i.bottom <= o.bottom;
    if (contains(a, b) || contains(b, a)) {
      const outer = contains(a, b) ? a : b;
      const inner = outer === a ? b : a;
      const cx = inner.left + inner.width / 2, cy = inner.top + inner.height / 2;
      const ins = {
        top: inner.top - outer.top,
        right: outer.right - inner.right,
        bottom: outer.bottom - inner.bottom,
        left: inner.left - outer.left
      };
      lines.push({ x1: cx, y1: outer.top, x2: cx, y2: inner.top, v: ins.top });
      lines.push({ x1: inner.right, y1: cy, x2: outer.right, y2: cy, v: ins.right });
      lines.push({ x1: cx, y1: inner.bottom, x2: cx, y2: outer.bottom, v: ins.bottom });
      lines.push({ x1: outer.left, y1: cy, x2: inner.left, y2: cy, v: ins.left });
      for (const side of ["top", "right", "bottom", "left"]) parts.push(`${fmtPx(ins[side])}px ${side}`);
      return { lines, summary: `inset ${parts.join(", ")}` };
    }
    const yMid = (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2;
    const xMid = (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2;
    const hOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const vOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    const ay = a.top + a.height / 2, bx = b.left + b.width / 2;
    if (hOverlap < 0) {
      const [l, r] = a.right <= b.left ? [a, b] : [b, a];
      const y = vOverlap > 0 ? yMid : ay;
      lines.push({ x1: l.right, y1: y, x2: r.left, y2: y, v: r.left - l.right });
      parts.push(`${fmtPx(r.left - l.right)}px gap horizontally`);
    }
    if (vOverlap < 0) {
      const [t, btm] = a.bottom <= b.top ? [a, b] : [b, a];
      const x = hOverlap > 0 ? xMid : bx;
      lines.push({ x1: x, y1: t.bottom, x2: x, y2: btm.top, v: btm.top - t.bottom });
      parts.push(`${fmtPx(btm.top - t.bottom)}px gap vertically`);
    }
    if (hOverlap >= 0 && vOverlap >= 0) {
      const y = yMid, x = xMid;
      lines.push({ x1: Math.max(a.left, b.left), y1: y, x2: Math.min(a.right, b.right), y2: y, v: -hOverlap });
      lines.push({ x1: x, y1: Math.max(a.top, b.top), x2: x, y2: Math.min(a.bottom, b.bottom), v: -vOverlap });
      parts.push(`${fmtPx(-hOverlap)}px horizontally`, `${fmtPx(-vOverlap)}px vertically (overlap)`);
    }
    return { lines, summary: parts.join(", ") };
  }
  function setupPageRuler() {
    const canvas = state.rulerCanvas;
    let mode = "element";
    let hoverEl = null;
    let anchorEl = null;
    let altHeld = false;
    let lastX = -100, lastY = -100;
    let drag = null;
    let pinned = null;
    let snapRect = null;
    let guides = [];
    let guideDrag = null;
    let readout = "Hover an element to see its size and spacing.";
    let raf = 0;
    const html = `
    <div class="audit-card">
      <div class="sdp-seg" role="group" aria-label="Measure mode">
        <button type="button" id="ruler-mode-element" data-mode="element" title="Element box model (E)">Element</button>
        <button type="button" id="ruler-mode-distance" data-mode="distance" title="Distance between two elements (D)">Distance</button>
        <button type="button" id="ruler-mode-free" data-mode="free" title="Free-draw ruler (F)">Free draw</button>
      </div>
      <div class="sdp-muted" id="ruler-help"></div>
    </div>
    <div class="audit-card">
      <div class="audit-card-title">Last measurement</div>
      <div id="ruler-readout" class="sdp-mono" style="font-size:12px; color:var(--accent-emerald); word-break:break-word;" aria-live="polite"></div>
      <div class="sdp-row" style="margin-top:10px;">
        <button type="button" class="hud-btn" id="ruler-copy-btn">Copy</button>
        <button type="button" class="hud-btn" id="ruler-clear-anchor">Clear anchor</button>
        <button type="button" class="hud-btn" id="ruler-clear-guides">Clear guides</button>
      </div>
    </div>
    <div class="audit-card">
      <div class="sdp-muted">
        <b>Shortcuts</b><br>
        E / D / F switch mode \xB7 Alt (Element mode) shows distance to the anchor \xB7 drag anywhere to measure freely \xB7
        arrows nudge the drawn box (Shift = 10px) \xB7 Shift-drag a box edge to resize \xB7 Shift+G drops guides at the cursor (drag them to move) \xB7
        Esc clears the anchor or box, a second Esc closes the tool. Page links are disabled while measuring.
      </div>
    </div>
  `;
    const HELP = {
      element: "Hover to see the border box (blue), padding (green) and margin (orange). Click locks an anchor; hold Alt to see distances to it.",
      distance: "Click an element to lock it as the anchor, then hover another element to see the gap between them.",
      free: "Drag to draw a measurement box. Edges snap to element edges within 4px."
    };
    let slotRef = null;
    const syncDrawer = () => {
      if (!slotRef) return;
      slotRef.querySelectorAll(".sdp-seg button").forEach((b) => {
        const on = b.dataset.mode === mode;
        b.classList.toggle("active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
      const help = slotRef.querySelector("#ruler-help");
      if (help) help.textContent = HELP[mode];
      const ro = slotRef.querySelector("#ruler-readout");
      if (ro && ro.textContent !== readout) ro.textContent = readout;
    };
    const setMode = (m) => {
      mode = m;
      if (m === "free") anchorEl = null;
      syncDrawer();
      schedule();
    };
    openDrawer("Page Ruler", "Smart measure: boxes, distances and guides", html, (slot) => {
      slotRef = slot;
      slot.querySelectorAll(".sdp-seg button").forEach((b) => {
        b.onclick = () => setMode(b.dataset.mode);
      });
      slot.querySelector("#ruler-copy-btn").onclick = () => copyText(readout, showToast, `Copied: ${readout}`);
      slot.querySelector("#ruler-clear-anchor").onclick = () => {
        anchorEl = null;
        pinned = null;
        schedule();
      };
      slot.querySelector("#ruler-clear-guides").onclick = () => {
        guides = [];
        schedule();
        showToast("Guides cleared");
      };
      syncDrawer();
    });
    if (!canvas) return;
    canvas.style.display = "block";
    const ctx = canvas.getContext("2d");
    let dpr = 1;
    const resizeCanvas = () => {
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      schedule();
    };
    const label = (text, x, y, bg = "#121218", fg = "#f7f7fa", border = null) => {
      ctx.setLineDash([]);
      ctx.font = "bold 10px ui-monospace, Menlo, monospace";
      const w = ctx.measureText(text).width + 10;
      const h = 16;
      let lx = Math.round(x - w / 2), ly = Math.round(y - h / 2);
      lx = Math.max(2, Math.min(lx, window.innerWidth - w - 2));
      ly = Math.max(2, Math.min(ly, window.innerHeight - h - 2));
      ctx.fillStyle = bg;
      ctx.fillRect(lx, ly, w, h);
      if (border) {
        ctx.strokeStyle = border;
        ctx.lineWidth = 1;
        ctx.strokeRect(lx + 0.5, ly + 0.5, w - 1, h - 1);
      }
      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, lx + w / 2, ly + h / 2 + 0.5);
    };
    const bandLabel = (text, x, y, size) => {
      if (size < 12) return;
      ctx.font = "bold 9px ui-monospace, Menlo, monospace";
      ctx.fillStyle = "#111";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y);
    };
    const drawBoxModel = (el, outline) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const px = (v) => Math.max(0, parseFloat(v) || 0);
      const m = { t: px(cs.marginTop), r: px(cs.marginRight), b: px(cs.marginBottom), l: px(cs.marginLeft) };
      const bw = { t: px(cs.borderTopWidth), r: px(cs.borderRightWidth), b: px(cs.borderBottomWidth), l: px(cs.borderLeftWidth) };
      const p = { t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom), l: px(cs.paddingLeft) };
      ctx.fillStyle = COLORS.margin;
      ctx.fillRect(r.left - m.l, r.top - m.t, r.width + m.l + m.r, m.t);
      ctx.fillRect(r.left - m.l, r.bottom, r.width + m.l + m.r, m.b);
      ctx.fillRect(r.left - m.l, r.top, m.l, r.height);
      ctx.fillRect(r.right, r.top, m.r, r.height);
      const il = r.left + bw.l, it = r.top + bw.t;
      const iw = Math.max(0, r.width - bw.l - bw.r), ih = Math.max(0, r.height - bw.t - bw.b);
      ctx.fillStyle = COLORS.padding;
      ctx.fillRect(il, it, iw, p.t);
      ctx.fillRect(il, it + ih - p.b, iw, p.b);
      ctx.fillRect(il, it + p.t, p.l, Math.max(0, ih - p.t - p.b));
      ctx.fillRect(il + iw - p.r, it + p.t, p.r, Math.max(0, ih - p.t - p.b));
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      bandLabel(fmtPx(m.t), cx, r.top - m.t / 2, m.t);
      bandLabel(fmtPx(m.b), cx, r.bottom + m.b / 2, m.b);
      bandLabel(fmtPx(m.l), r.left - m.l / 2, cy, m.l);
      bandLabel(fmtPx(m.r), r.right + m.r / 2, cy, m.r);
      bandLabel(fmtPx(p.t), cx, it + p.t / 2, p.t);
      bandLabel(fmtPx(p.b), cx, it + ih - p.b / 2, p.b);
      bandLabel(fmtPx(p.l), il + p.l / 2, cy, p.l);
      bandLabel(fmtPx(p.r), il + iw - p.r / 2, cy, p.r);
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = outline;
      ctx.strokeRect(r.left + 0.5, r.top + 0.5, Math.max(0, r.width - 1), Math.max(0, r.height - 1));
      const dims = `${fmtPx(r.width)} \xD7 ${fmtPx(r.height)}`;
      const below = r.bottom + m.b + 12;
      label(dims, cx, below < window.innerHeight - 10 ? below : r.top - m.t - 12, outline === COLORS.anchor ? "#9d174d" : "#1d4ed8");
      return { r, m, p, dims };
    };
    const drawRedlines = (lines) => {
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      for (const ln of lines) {
        ctx.beginPath();
        ctx.moveTo(ln.x1, ln.y1);
        ctx.lineTo(ln.x2, ln.y2);
        ctx.stroke();
        const horiz = Math.abs(ln.y1 - ln.y2) < Math.abs(ln.x1 - ln.x2);
        ctx.beginPath();
        if (horiz) {
          ctx.moveTo(ln.x1, ln.y1 - 4);
          ctx.lineTo(ln.x1, ln.y1 + 4);
          ctx.moveTo(ln.x2, ln.y2 - 4);
          ctx.lineTo(ln.x2, ln.y2 + 4);
        } else {
          ctx.moveTo(ln.x1 - 4, ln.y1);
          ctx.lineTo(ln.x1 + 4, ln.y1);
          ctx.moveTo(ln.x2 - 4, ln.y2);
          ctx.lineTo(ln.x2 + 4, ln.y2);
        }
        ctx.stroke();
        label(`${fmtPx(ln.v)}`, (ln.x1 + ln.x2) / 2, (ln.y1 + ln.y2) / 2, COLORS.red, "#fff");
      }
    };
    const drawFreeBox = (b) => {
      const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1);
      const w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
      ctx.setLineDash([]);
      ctx.strokeStyle = COLORS.box;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = COLORS.boxFill;
      ctx.fillRect(x, y, w, h);
      label(`${fmtPx(w)} \xD7 ${fmtPx(h)}`, x + w / 2, y + h / 2, "#121218", "#6ee7a8", "rgba(110, 231, 168, 0.4)");
      return `${fmtPx(w)} \xD7 ${fmtPx(h)}px box at ${fmtPx(x)}, ${fmtPx(y)}`;
    };
    const drawGuides = () => {
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
      for (const g of guides) {
        ctx.strokeStyle = COLORS.guide;
        ctx.beginPath();
        if (g.axis === "h") {
          ctx.moveTo(0, g.pos + 0.5);
          ctx.lineTo(window.innerWidth, g.pos + 0.5);
        } else {
          ctx.moveTo(g.pos + 0.5, 0);
          ctx.lineTo(g.pos + 0.5, window.innerHeight);
        }
        ctx.stroke();
        if (g.axis === "h") label(`y ${fmtPx(g.pos)}`, 34, g.pos - 10, "#155e75");
        else label(`x ${fmtPx(g.pos)}`, g.pos + 30, 12, "#155e75");
      }
    };
    const draw = () => {
      raf = 0;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      ctx.strokeStyle = COLORS.cross;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, lastY);
      ctx.lineTo(window.innerWidth, lastY);
      ctx.moveTo(lastX, 0);
      ctx.lineTo(lastX, window.innerHeight);
      ctx.stroke();
      drawGuides();
      let text = null;
      if (drag) {
        if (snapRect) {
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = COLORS.snap;
          ctx.strokeRect(snapRect.left, snapRect.top, snapRect.width, snapRect.height);
        }
        text = drawFreeBox(drag);
      } else {
        const anchorOk = anchorEl && anchorEl.isConnected;
        if (!anchorOk) anchorEl = null;
        if (mode !== "free") {
          if (anchorEl) drawBoxModel(anchorEl, COLORS.anchor);
          const target = hoverEl && hoverEl.isConnected && hoverEl !== anchorEl ? hoverEl : null;
          if (target) {
            const info = drawBoxModel(target, COLORS.el);
            const showDistance = anchorEl && (mode === "distance" || altHeld);
            if (showDistance) {
              const res = measureBetween(anchorEl.getBoundingClientRect(), info.r);
              drawRedlines(res.lines);
              text = `${formatElementSelector(anchorEl)} \u2192 ${formatElementSelector(target)}: ${res.summary}`;
            } else {
              text = `${formatElementSelector(target)}: ${info.dims}px \xB7 padding ${fmtPx(info.p.t)} ${fmtPx(info.p.r)} ${fmtPx(info.p.b)} ${fmtPx(info.p.l)} \xB7 margin ${fmtPx(info.m.t)} ${fmtPx(info.m.r)} ${fmtPx(info.m.b)} ${fmtPx(info.m.l)}`;
            }
          }
        }
        if (pinned) {
          const t = drawFreeBox(pinned);
          if (!text || mode === "free") text = t;
        }
        if (!drag && mode === "free" && !pinned) {
          label(`X: ${fmtPx(lastX)} Y: ${fmtPx(lastY)}`, lastX + 62, lastY - 15, "rgba(0,0,0,0.75)", "#f7f7fa", "rgba(184, 163, 252, 0.5)");
        }
      }
      if (text) {
        readout = text;
        if (slotRef) {
          const ro = slotRef.querySelector("#ruler-readout");
          if (ro && ro.textContent !== readout) ro.textContent = readout;
        }
      }
    };
    function schedule(now = false) {
      if (now) {
        if (raf) cancelAnimationFrame(raf);
        draw();
        return;
      }
      if (!raf) raf = requestAnimationFrame(draw);
    }
    const snapPoint = (x, y) => {
      snapRect = null;
      let el = null;
      try {
        el = measurable(document.elementFromPoint(x, y));
      } catch (e) {
      }
      if (!el) return { x, y };
      const r = el.getBoundingClientRect();
      let sx = x, sy = y, snapped = false;
      for (const ex of [r.left, r.right]) if (Math.abs(x - ex) <= SNAP_PX) {
        sx = ex;
        snapped = true;
      }
      for (const ey of [r.top, r.bottom]) if (Math.abs(y - ey) <= SNAP_PX) {
        sy = ey;
        snapped = true;
      }
      for (const g of guides) {
        if (g.axis === "v" && Math.abs(x - g.pos) <= SNAP_PX) {
          sx = g.pos;
        }
        if (g.axis === "h" && Math.abs(y - g.pos) <= SNAP_PX) {
          sy = g.pos;
        }
      }
      if (snapped) snapRect = r;
      return { x: sx, y: sy };
    };
    const guideAt = (x, y) => guides.find((g) => g.axis === "h" ? Math.abs(y - g.pos) <= 3 : Math.abs(x - g.pos) <= 3);
    const edgesNear = (b, x, y) => {
      const l = Math.min(b.x0, b.x1), r = Math.max(b.x0, b.x1), t = Math.min(b.y0, b.y1), bt = Math.max(b.y0, b.y1);
      const inY = y >= t - HANDLE_PX && y <= bt + HANDLE_PX, inX = x >= l - HANDLE_PX && x <= r + HANDLE_PX;
      const e = {
        l: inY && Math.abs(x - l) <= HANDLE_PX,
        r: inY && Math.abs(x - r) <= HANDLE_PX,
        t: inX && Math.abs(y - t) <= HANDLE_PX,
        b: inX && Math.abs(y - bt) <= HANDLE_PX
      };
      return e.l || e.r || e.t || e.b ? e : null;
    };
    resizeCanvas();
    trackListener(window, "resize", resizeCanvas);
    trackListener(document, "scroll", () => schedule(), true);
    trackListener(document, "mousemove", (e) => {
      lastX = e.clientX;
      lastY = e.clientY;
      altHeld = e.altKey;
      if (guideDrag) {
        guideDrag.pos = guideDrag.axis === "h" ? lastY : lastX;
        schedule();
        return;
      }
      if (drag) {
        if (drag.resize) {
          const dx = lastX - drag.startX, dy = lastY - drag.startY;
          const o = drag.orig;
          const l = Math.min(o.x0, o.x1), r = Math.max(o.x0, o.x1), t = Math.min(o.y0, o.y1), b = Math.max(o.y0, o.y1);
          drag.x0 = drag.resize.l ? l + dx : l;
          drag.x1 = drag.resize.r ? r + dx : r;
          drag.y0 = drag.resize.t ? t + dy : t;
          drag.y1 = drag.resize.b ? b + dy : b;
        } else {
          const p = snapPoint(lastX, lastY);
          drag.x1 = p.x;
          drag.y1 = p.y;
        }
        schedule(true);
        return;
      }
      if (!isHUDElement(e.target)) {
        const el = measurable(e.target);
        if (el) hoverEl = el;
      }
      schedule(true);
    }, true);
    trackListener(document, "mousedown", (e) => {
      if (isHUDElement(e.target) || e.button !== 0) return;
      e.preventDefault();
      const g = guideAt(e.clientX, e.clientY);
      if (g) {
        guideDrag = g;
        return;
      }
      if (e.shiftKey && pinned) {
        const edges = edgesNear(pinned, e.clientX, e.clientY);
        if (edges) {
          drag = { ...pinned, resize: edges, orig: { ...pinned }, startX: e.clientX, startY: e.clientY, moved: true };
          pinned = null;
          return;
        }
      }
      const p = snapPoint(e.clientX, e.clientY);
      drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, startX: e.clientX, startY: e.clientY, target: measurable(e.target) };
    }, true);
    trackListener(document, "mouseup", (e) => {
      if (guideDrag) {
        guideDrag = null;
        schedule();
        return;
      }
      if (!drag) return;
      const d = drag;
      drag = null;
      snapRect = null;
      const moved = d.resize || Math.abs(e.clientX - d.startX) > 2 || Math.abs(e.clientY - d.startY) > 2;
      if (moved) {
        pinned = { x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 };
      } else if (mode !== "free" && d.target) {
        anchorEl = anchorEl === d.target ? null : d.target;
        pinned = null;
        if (anchorEl) readout = `Anchor: ${formatElementSelector(anchorEl)}. Hover another element${mode === "element" ? " and hold Alt" : ""} to measure the distance.`;
        syncDrawer();
      } else if (mode === "free") {
        pinned = null;
      }
      schedule(true);
    }, true);
    trackListener(document, "click", (e) => {
      if (isHUDElement(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    const onKey = (e) => {
      if (e.key === "Alt") {
        altHeld = e.type === "keydown";
        schedule();
        return;
      }
      if (e.type !== "keydown" || isTypingTarget(e)) return;
      if (e.key === "Escape") {
        if (anchorEl || pinned || drag) {
          markKeyHandled(e);
          drag = null;
          anchorEl = null;
          pinned = null;
          schedule();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey) return;
      if (e.shiftKey && (e.key === "G" || e.key === "g")) {
        e.preventDefault();
        guides.push({ axis: "h", pos: lastY }, { axis: "v", pos: lastX });
        showToast("Guides dropped. Drag to move; Clear guides in the panel.");
        schedule();
        return;
      }
      if (pinned && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        pinned = { x0: pinned.x0 + dx, y0: pinned.y0 + dy, x1: pinned.x1 + dx, y1: pinned.y1 + dy };
        schedule();
        return;
      }
      if (e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === "e") setMode("element");
      else if (k === "d") setMode("distance");
      else if (k === "f") setMode("free");
    };
    trackListener(document, "keydown", onKey);
    trackListener(document, "keyup", onKey);
    registerCleanup(() => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      } catch (e) {
      }
      slotRef = null;
      hoverEl = anchorEl = null;
    });
    schedule(true);
  }
  var COLORS, SNAP_PX, HANDLE_PX;
  var init_page_ruler = __esm({
    "src/features/page-ruler.js"() {
      init_state();
      init_drawer();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
      COLORS = {
        cross: "rgba(184, 163, 252, 0.4)",
        box: "rgba(110, 231, 168, 0.85)",
        boxFill: "rgba(110, 231, 168, 0.08)",
        el: "rgba(96, 165, 250, 0.95)",
        padding: "rgba(110, 231, 168, 0.28)",
        margin: "rgba(251, 146, 60, 0.28)",
        anchor: "rgba(244, 114, 182, 0.95)",
        red: "#f43f5e",
        guide: "rgba(34, 211, 238, 0.9)",
        snap: "rgba(250, 204, 21, 0.95)"
      };
      SNAP_PX = 4;
      HANDLE_PX = 6;
    }
  });

  // src/features/page-outliner.js
  function setupPageOutliner() {
    function drawOutlinerDrawer() {
      const contentHTML = `
        <div class="audit-card">
          <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
            <span>\u{1F532}</span> Layout Outlines Active
          </div>
          <p style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin: 0 0 12px 0;">
            Webpage DOM nodes are marked with dashed outline boundaries to analyze padding/margins layouts alignment.
          </p>
          <div style="display:flex; flex-direction:column; gap:6px;">
            <span style="font-size: 11px; color: var(--text-secondary);">Outline Border Color:</span>
            <select id="outliner-color-select" class="css-editor-textarea" style="height:32px; font-size:11px; font-family:inherit; padding: 4px;">
              <option value="rgba(184, 163, 252, 0.65)">Purple Accent (Default)</option>
              <option value="rgba(110, 231, 168, 0.65)">Emerald Green</option>
              <option value="rgba(244, 114, 182, 0.65)">Rose Pink</option>
              <option value="rgba(99, 102, 241, 0.65)">Indigo Accent</option>
              <option value="random">Randomized Color Swatches</option>
            </select>
          </div>
        </div>
      `;
      openDrawer("Page Outliner", "Inspect alignment shapes", contentHTML, (slot) => {
        const select = slot.querySelector("#outliner-color-select");
        select.value = state.outlinerColor;
        select.onchange = (e) => {
          state.outlinerColor = e.target.value;
          applyOutlinerBorders();
        };
      });
    }
    function applyOutlinerBorders() {
      if (state.customStyleElement && state.customStyleElement.parentNode) {
        state.customStyleElement.parentNode.removeChild(state.customStyleElement);
      }
      state.customStyleElement = document.createElement("style");
      const randomColor = () => `hsla(${Math.floor(Math.random() * 360)}, 85%, 60%, 0.8)`;
      if (state.outlinerColor === "random") {
        let randomCSS = `* { outline: 1px dashed ${randomColor()} !important; }
`;
        const tags = [
          "div",
          "section",
          "article",
          "aside",
          "header",
          "footer",
          "main",
          "nav",
          "form",
          "ul",
          "ol",
          "li",
          "table",
          "tr",
          "td",
          "th",
          "h1",
          "h2",
          "h3",
          "h4",
          "h5",
          "h6",
          "p",
          "span",
          "a",
          "button",
          "label",
          "input",
          "select",
          "textarea",
          "img",
          "svg",
          "picture",
          "figure",
          "code",
          "pre",
          "strong",
          "em"
        ];
        tags.forEach((t) => {
          randomCSS += `${t} { outline: 1px dashed ${randomColor()} !important; }
`;
        });
        state.customStyleElement.textContent = randomCSS;
      } else {
        state.customStyleElement.textContent = `
          * {
            outline: 1px dashed ${state.outlinerColor} !important;
          }
        `;
      }
      state.customStyleElement.textContent += "\n#super-webdev-hud-host { outline: none !important; }\n";
      (document.head || document.documentElement).appendChild(state.customStyleElement);
    }
    drawOutlinerDrawer();
    applyOutlinerBorders();
  }
  var init_page_outliner = __esm({
    "src/features/page-outliner.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
    }
  });

  // src/features/image-replacer.js
  function setupImageReplacer() {
    const guideHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
          <span>\u{1F504}</span> Image Replacer Active
        </div>
        <p style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
          Hover and click on any image tag (or layout container styled with background-image) to change its content src.
        </p>
      </div>
      <div id="image-replacer-details" style="display: none; margin-top: 14px;"></div>
      <div id="image-replacer-history" style="margin-top: 14px;"></div>
    `;
    openDrawer("Image Swap", "Visual staging assets updater", guideHTML);
    renderSwapHistory();
    trackListener(document, "mouseover", (e) => {
      if (isHUDElement(e.target) || e.target === document.documentElement) return;
      let isImg = e.target.tagName.toLowerCase() === "img";
      let isBg = false;
      if (!isImg) {
        const bg = window.getComputedStyle(e.target).backgroundImage;
        if (bg && bg !== "none" && bg.startsWith("url(")) isBg = true;
      }
      if (isImg || isBg) {
        const rect = e.target.getBoundingClientRect();
        showHighlight(rect, `Replace: ${isImg ? "Image Tag" : "Background-Image"} (Click)`, "var(--accent-purple)");
      }
    }, true);
    trackListener(document, "mouseout", (e) => {
      if (isHUDElement(e.target)) return;
      hideHighlight();
    }, true);
    trackListener(document, "click", (e) => {
      if (!e.isTrusted || isHUDElement(e.target) || e.target === document.documentElement) return;
      let isImg = e.target.tagName.toLowerCase() === "img";
      let isBg = false;
      let bgUrl = "";
      if (!isImg) {
        const bg = window.getComputedStyle(e.target).backgroundImage;
        if (bg && bg !== "none" && bg.startsWith("url(")) {
          isBg = true;
          const match = bg.match(/url\(\s*(["']?)(.*?)\1\s*\)/);
          bgUrl = match ? match[2] : "";
        }
      }
      if (isImg || isBg) {
        e.preventDefault();
        e.stopPropagation();
        renderImageSwapDetailsInDrawer(e.target, isBg, isBg ? bgUrl : e.target.currentSrc || e.target.src);
      }
    }, true);
  }
  function renderImageSwapDetailsInDrawer(element, isBg, currentSource) {
    const detailsSlot = state.shadowRoot.getElementById("image-replacer-details");
    if (!detailsSlot) return;
    detailsSlot.style.display = "block";
    detailsSlot.innerHTML = `
      <div style="font-size:11px; color:var(--text-secondary); margin-bottom:12px; border-top: 1px solid rgba(255,255,255,0.06); padding-top:12px;">Stage replacement image path:</div>
      <div style="display:flex; flex-direction:column; gap:12px;">
        <button id="repl-file-btn" class="hud-btn primary" style="justify-content:center; padding:10px;">\u{1F4C1} Select Local Image</button>
        <input type="file" id="repl-file-input" accept="image/*" style="display:none;" aria-label="Replacement image file">
        <div style="font-size:11px; color:var(--text-secondary); margin-top:8px;">Or enter web URL:</div>
        <input type="text" id="repl-url-input" class="css-editor-textarea" style="height:38px;" placeholder="https://example.com/logo.png" aria-label="Replacement image URL">
        <button id="repl-url-btn" class="hud-btn" style="justify-content:center; padding:8px;">Apply URL</button>
      </div>
      <div style="margin-top:16px;">
        <span style="font-size:11px; color:var(--text-secondary); display:block; margin-bottom:6px;">Current Source:</span>
        <div style="font-size:10px; font-family:monospace; background:rgba(0,0,0,0.2); padding:6px; border-radius:4px; word-break:break-all; color:var(--text-secondary);">
          ${escapeHTML(currentSource)}
        </div>
      </div>
    `;
    const fileInput = detailsSlot.querySelector("#repl-file-input");
    const fileBtn = detailsSlot.querySelector("#repl-file-btn");
    const urlInput = detailsSlot.querySelector("#repl-url-input");
    const urlBtn = detailsSlot.querySelector("#repl-url-btn");
    fileBtn.onclick = () => fileInput.click();
    fileInput.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => applyImageReplacement(element, isBg, currentSource, ev.target.result);
      reader.readAsDataURL(file);
    };
    urlBtn.onclick = () => {
      const url = safeImageUrl(urlInput.value.trim());
      if (!url) {
        showToast("Enter an http(s) or data:image URL");
        return;
      }
      applyImageReplacement(element, isBg, currentSource, url);
    };
  }
  function applyImageReplacement(element, isBg, currentSource, newSource) {
    const record = { element, isBg, oldSource: currentSource, newSource };
    if (isBg) {
      record.oldInline = element.style.getPropertyValue("background-image");
      record.oldPriority = element.style.getPropertyPriority("background-image");
      element.style.setProperty("background-image", cssUrl(newSource), "important");
    } else {
      record.oldSrc = element.getAttribute("src");
      record.oldSrcset = element.getAttribute("srcset");
      record.oldSizes = element.getAttribute("sizes");
      record.sources = [];
      if (element.parentElement && element.parentElement.tagName.toLowerCase() === "picture") {
        element.parentElement.querySelectorAll("source").forEach((src) => {
          record.sources.push({ el: src, srcset: src.getAttribute("srcset") });
          src.removeAttribute("srcset");
        });
      }
      element.removeAttribute("srcset");
      element.removeAttribute("sizes");
      element.src = newSource;
    }
    state.undoStacks.swappedImages.push(record);
    showToast("Image replaced successfully!");
    renderSwapHistory();
  }
  function restoreSwap(record) {
    const el = record.element;
    if (record.isBg) {
      if (record.oldInline) el.style.setProperty("background-image", record.oldInline, record.oldPriority || "");
      else el.style.removeProperty("background-image");
      return;
    }
    const setOrRemove = (name, val) => val === null || val === void 0 ? el.removeAttribute(name) : el.setAttribute(name, val);
    setOrRemove("srcset", record.oldSrcset);
    setOrRemove("sizes", record.oldSizes);
    setOrRemove("src", record.oldSrc);
    for (const s of record.sources || []) if (s.srcset !== null) s.el.setAttribute("srcset", s.srcset);
  }
  function renderSwapHistory() {
    const slot = state.shadowRoot && state.shadowRoot.getElementById("image-replacer-history");
    if (!slot) return;
    const stack = state.undoStacks.swappedImages;
    if (!stack.length) {
      slot.innerHTML = "";
      return;
    }
    slot.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
      <span style="font-size: 11px; color: var(--text-secondary);">Swapped images (${stack.length}):</span>
      <button class="hud-btn" id="repl-restore-all-btn" style="padding:2px 8px; font-size:9px;">Restore all</button>
    </div>
    <div class="custom-scroll" style="display:flex; flex-direction:column; gap:6px; max-height:160px; overflow-y:auto;">
      ${stack.map((r, i) => `
        <div class="drawer-history-item">
          <span class="drawer-history-name" title="${escapeHTML(r.oldSource)}">&lt;${escapeHTML(r.element.tagName.toLowerCase())}&gt; ${r.isBg ? "background" : "image"}</span>
          <button class="hud-btn repl-single-restore" data-idx="${i}" style="padding:2px 6px; font-size:9px;">Restore</button>
        </div>
      `).join("")}
    </div>
  `;
    slot.querySelectorAll(".repl-single-restore").forEach((btn) => {
      btn.onclick = () => {
        const idx = parseInt(btn.getAttribute("data-idx"), 10);
        const target = stack[idx];
        if (!target) return;
        for (let i = stack.length - 1; i >= idx; i--) {
          if (stack[i].element === target.element) {
            restoreSwap(stack[i]);
            stack.splice(i, 1);
          }
        }
        showToast("Original image restored");
        renderSwapHistory();
      };
    });
    slot.querySelector("#repl-restore-all-btn").onclick = () => {
      while (stack.length) restoreSwap(stack.pop());
      showToast("All images restored");
      renderSwapHistory();
    };
  }
  var init_image_replacer = __esm({
    "src/features/image-replacer.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
    }
  });

  // src/features/take-screenshot.js
  function dataUrlToBlob(dataUrl) {
    const [head, body] = dataUrl.split(",");
    const mime = (/data:([^;]+)/.exec(head) || [])[1] || "image/png";
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("decode failed"));
      img.src = src;
    });
  }
  async function convertFormat(pngDataUrl, format, quality = 0.92) {
    if (format !== "jpeg" && format !== "webp") return pngDataUrl;
    try {
      const img = await loadImage(pngDataUrl);
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d");
      if (format === "jpeg") {
        g.fillStyle = "#fff";
        g.fillRect(0, 0, c.width, c.height);
      }
      g.drawImage(img, 0, 0);
      return c.toDataURL(`image/${format}`, quality);
    } catch (e) {
      return pngDataUrl;
    }
  }
  function extensionFor(dataUrl) {
    const m = /^data:image\/(png|jpeg|webp)/.exec(dataUrl);
    return m ? m[1] === "jpeg" ? "jpg" : m[1] : "png";
  }
  function screenshotFilename(dataUrl, suffix = "") {
    const d = /* @__PURE__ */ new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const host = (location.hostname || "page").replace(/[^a-z0-9.-]/gi, "_");
    return `${host}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${suffix}.${extensionFor(dataUrl)}`;
  }
  function downloadScreenshot(dataUrl, suffix = "") {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: "downloadFile", url: dataUrl, filename: screenshotFilename(dataUrl, suffix) }, (res) => {
        if (chrome.runtime.lastError || !res || res.error) {
          showToast("Download failed: " + (res && res.error || chrome.runtime.lastError && chrome.runtime.lastError.message || "unknown error"));
          resolve(false);
        } else {
          showToast("Screenshot saved to Downloads");
          resolve(true);
        }
      });
    });
  }
  async function copyScreenshot(dataUrl) {
    try {
      const png = dataUrl.startsWith("data:image/png") ? dataUrl : await convertFormat(dataUrl, "png");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": dataUrlToBlob(png) })]);
      showToast("Screenshot copied to clipboard");
    } catch (e) {
      showToast("Clipboard access was blocked on this page");
    }
  }
  function captureMessage() {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: "takeScreenshot" }, (res) => {
        resolve(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : res || { error: "no response" });
      });
    });
  }
  async function rawCapture() {
    const since = Date.now() - lastCaptureAt;
    if (since < CAPTURE_INTERVAL) await wait(CAPTURE_INTERVAL - since);
    await nextFrame();
    await nextFrame();
    lastCaptureAt = Date.now();
    let res = await captureMessage();
    if (res && res.error && /MAX_CAPTURE|quota|per second/i.test(res.error)) {
      await wait(CAPTURE_INTERVAL + 200);
      lastCaptureAt = Date.now();
      res = await captureMessage();
    }
    if (!res || !res.screenshotUrl) throw new Error(res && res.error || "Capture failed");
    return res.screenshotUrl;
  }
  function hideHud() {
    const host = state.hostEl;
    const prev = host ? host.style.display : "";
    if (host) host.style.display = "none";
    return () => {
      if (host) host.style.display = prev;
    };
  }
  async function captureViewport() {
    const restore2 = hideHud();
    try {
      return await rawCapture();
    } finally {
      restore2();
    }
  }
  function failToast(err) {
    const reason = String(err && err.message || err || "");
    showToast(/permission|activeTab|all_urls/i.test(reason) ? "Capture blocked: click the extension icon on this tab once, then try again." : /viewing|active/i.test(reason) ? "Switch to this tab to take a screenshot." : "Screenshot capture failed on this tab!");
  }
  async function cropCapture(dataUrl, rect) {
    const img = await loadImage(dataUrl);
    const k = img.naturalWidth / window.innerWidth;
    const sx = Math.max(0, Math.round(rect.left * k));
    const sy = Math.max(0, Math.round(rect.top * k));
    const sw = Math.min(img.naturalWidth - sx, Math.round(rect.width * k));
    const sh = Math.min(img.naturalHeight - sy, Math.round(rect.height * k));
    if (sw <= 0 || sh <= 0) throw new Error("Nothing to capture in that area");
    const c = document.createElement("canvas");
    c.width = sw;
    c.height = sh;
    c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return c.toDataURL("image/png");
  }
  function findFixedElements() {
    const out = [];
    const root = document.body || document.documentElement;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let n = 0;
    while (walker.nextNode() && n < 2e4) {
      n++;
      const el = walker.currentNode;
      if (isHUDElement(el)) continue;
      const pos = getComputedStyle(el).position;
      if (pos === "fixed" || pos === "sticky") out.push(el);
    }
    return out;
  }
  function setImportant(el, prop, value, saved) {
    saved.push({ el, prop, value: el.style.getPropertyValue(prop), priority: el.style.getPropertyPriority(prop) });
    el.style.setProperty(prop, value, "important");
  }
  function restoreStyles(saved) {
    for (let i = saved.length - 1; i >= 0; i--) {
      const s = saved[i];
      if (s.value) s.el.style.setProperty(s.prop, s.value, s.priority);
      else s.el.style.removeProperty(s.prop);
    }
  }
  function findScroller() {
    const se = document.scrollingElement || document.documentElement;
    if (se.scrollHeight > window.innerHeight + 1) return { el: se, isDoc: true };
    let best = null, bestArea = 0;
    const all = document.querySelectorAll("body *");
    for (let i = 0; i < all.length && i < 2e4; i++) {
      const el = all[i];
      if (el.scrollHeight <= el.clientHeight + 1 || el.clientHeight < 100) continue;
      const oy = getComputedStyle(el).overflowY;
      if (oy !== "auto" && oy !== "scroll" && oy !== "overlay") continue;
      const area = el.clientWidth * el.clientHeight;
      if (area > bestArea) {
        best = el;
        bestArea = area;
      }
    }
    return best ? { el: best, isDoc: false } : null;
  }
  async function captureScrolling(scroller, rangeTop, rangeBottom, onProgress, cropX = null) {
    const se = scroller.el;
    const isDoc = scroller.isDoc;
    const getTop = () => isDoc ? window.scrollY : se.scrollTop;
    const setTop = (y) => {
      if (isDoc) window.scrollTo(window.scrollX, y);
      else se.scrollTop = y;
    };
    const viewRect = () => {
      if (isDoc) return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      const r = se.getBoundingClientRect();
      return { left: r.left + se.clientLeft, top: r.top + se.clientTop, width: se.clientWidth, height: se.clientHeight };
    };
    const origX = window.scrollX, origY = window.scrollY, origInner = isDoc ? 0 : se.scrollTop;
    const saved = [];
    const restoreHud = hideHud();
    setImportant(document.documentElement, "scroll-behavior", "auto", saved);
    if (document.body) setImportant(document.body, "scroll-behavior", "auto", saved);
    if (!isDoc) setImportant(se, "scroll-behavior", "auto", saved);
    const fixed = findFixedElements();
    const frames = [];
    try {
      let y = rangeTop;
      let k = 1;
      for (let i = 0; i < MAX_FRAMES; i++) {
        const vr = viewRect();
        const totalH = Math.min(rangeBottom, isDoc ? (document.scrollingElement || document.documentElement).scrollHeight : se.scrollHeight);
        setTop(y);
        await nextFrame();
        const actual = getTop();
        const url = await rawCapture();
        const img = await loadImage(url);
        k = img.naturalWidth / window.innerWidth;
        frames.push({ img, scrollTop: actual, vr });
        if (i === 0) for (const el of fixed) setImportant(el, "visibility", "hidden", saved);
        if (onProgress) onProgress(Math.min(1, (actual + vr.height - rangeTop) / Math.max(1, totalH - rangeTop)), i + 1);
        if (actual + vr.height >= totalH - 1) break;
        const nextY = actual + vr.height;
        if (nextY <= actual) break;
        y = nextY;
        if (i === MAX_FRAMES - 1) showToast(`Stopped after ${MAX_FRAMES} frames (very long page)`);
      }
      const last = frames[frames.length - 1];
      const vr0 = frames[0].vr;
      const contentBottom = Math.min(rangeBottom, last.scrollTop + last.vr.height);
      const cssHeight = Math.max(1, contentBottom - rangeTop);
      const left = cropX ? cropX.left : vr0.left;
      const width = cropX ? cropX.width : vr0.width;
      const pxW = Math.max(1, Math.round(width * k));
      const pxH = Math.round(cssHeight * k);
      const parts = Math.max(1, Math.ceil(pxH / MAX_CANVAS_HEIGHT));
      const out = [];
      for (let p = 0; p < parts; p++) {
        const partTop = p * MAX_CANVAS_HEIGHT;
        const partH = Math.min(MAX_CANVAS_HEIGHT, pxH - partTop);
        const c = document.createElement("canvas");
        c.width = pxW;
        c.height = partH;
        const g = c.getContext("2d");
        for (const f of frames) {
          const destY = Math.round((f.scrollTop - rangeTop) * k) - partTop;
          const srcX = Math.round(left * k), srcY = Math.round(f.vr.top * k);
          const srcH = Math.round(f.vr.height * k);
          if (destY + srcH < 0 || destY > partH) continue;
          g.drawImage(f.img, srcX, srcY, pxW, srcH, 0, destY, pxW, srcH);
        }
        out.push(c.toDataURL("image/png"));
      }
      return out;
    } finally {
      restoreStyles(saved);
      setTop(isDoc ? origY : origInner);
      if (isDoc) window.scrollTo(origX, origY);
      else window.scrollTo(origX, origY);
      restoreHud();
    }
  }
  function setupTakeScreenshot() {
    let pickCleanup = null;
    const contentHTML = `
    <div class="audit-card">
      <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
        <span>\u{1F4F8}</span> Capture
      </div>
      <p class="sdp-muted" style="margin: 0 0 10px 0;">
        The toolbar is hidden from every image. Format and auto-download are set in Settings.
      </p>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
        <button id="ss-action-capture-btn" class="hud-btn primary" style="justify-content:center; padding:9px;" title="Capture what is visible now">Visible area</button>
        <button id="ss-full-btn" class="hud-btn" style="justify-content:center; padding:9px;" title="Scroll and stitch the whole page">Full page</button>
        <button id="ss-element-btn" class="hud-btn" style="justify-content:center; padding:9px;" title="Click an element to capture it">Element</button>
        <button id="ss-region-btn" class="hud-btn" style="justify-content:center; padding:9px;" title="Drag a rectangle to capture">Region</button>
      </div>
      <label class="sdp-muted" style="display:flex; align-items:center; gap:6px; margin-top:8px; cursor:pointer;">
        <input type="checkbox" id="ss-pad-toggle"> Add 16px padding around elements
      </label>
      <div id="ss-status" class="sdp-muted" style="margin-top:6px;" aria-live="polite"></div>
    </div>
    <div id="ss-preview-slot"></div>
  `;
    const setStatus = (msg) => {
      const el = state.shadowRoot && state.shadowRoot.getElementById("ss-status");
      if (el) el.textContent = msg || "";
    };
    const stillActive = () => state.activeTool === "take-screenshot";
    const finish = async (urls) => {
      if (!stillActive() || !urls || !urls.length) return;
      const fmt = getSetting("screenshotFormat");
      const converted = [];
      for (const u of urls) converted.push(await convertFormat(u, fmt));
      if (!stillActive()) return;
      openScreenshotPreviewModal(converted[0], converted);
      if (getSetting("screenshotAutoDownload")) {
        for (let i = 0; i < converted.length; i++) {
          await downloadScreenshot(converted[i], converted.length > 1 ? `-part${i + 1}` : "");
        }
      }
    };
    const run = async (fn) => {
      if (busy) return;
      busy = true;
      const btns = state.shadowRoot ? state.shadowRoot.querySelectorAll("#ss-action-capture-btn, #ss-full-btn, #ss-element-btn, #ss-region-btn") : [];
      btns.forEach((b) => {
        b.disabled = true;
      });
      try {
        await finish(await fn());
      } catch (e) {
        failToast(e);
      } finally {
        busy = false;
        btns.forEach((b) => {
          b.disabled = false;
        });
        setStatus("");
      }
    };
    const captureFullPage = () => run(async () => {
      const scroller = findScroller();
      if (!scroller) {
        showToast("This page does not scroll; capturing the visible area instead.");
        return [await captureViewport()];
      }
      setStatus("Capturing full page\u2026");
      const total = scroller.isDoc ? (document.scrollingElement || document.documentElement).scrollHeight : scroller.el.scrollHeight;
      const urls = await captureScrolling(scroller, 0, total, (frac, n) => setStatus(`Capturing full page\u2026 frame ${n} (${Math.round(frac * 100)}%)`));
      if (urls.length > 1) showToast(`Page is taller than ${MAX_CANVAS_HEIGHT}px: saved as ${urls.length} images`);
      return urls;
    });
    const captureElement = (el) => run(async () => {
      const pad = state.shadowRoot && state.shadowRoot.getElementById("ss-pad-toggle")?.checked ? 16 : 0;
      hideHighlight();
      const r0 = el.getBoundingClientRect();
      if (r0.height + pad * 2 <= window.innerHeight) {
        el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
        await nextFrame();
        const r = el.getBoundingClientRect();
        const url = await captureViewport();
        return [await cropCapture(url, {
          left: r.left - pad,
          top: r.top - pad,
          width: r.width + pad * 2,
          height: r.height + pad * 2
        })];
      }
      const docTop = r0.top + window.scrollY;
      setStatus("Capturing tall element\u2026");
      const scroller = { el: document.scrollingElement || document.documentElement, isDoc: true };
      return captureScrolling(
        scroller,
        Math.max(0, docTop - pad),
        docTop + r0.height + pad,
        null,
        { left: Math.max(0, r0.left - pad), width: Math.min(window.innerWidth, r0.width + pad * 2) }
      );
    });
    const stopPicking = () => {
      if (pickCleanup) {
        pickCleanup();
        pickCleanup = null;
      }
    };
    const startElementPick = () => {
      stopPicking();
      setStatus("Hover an element and click to capture it. Esc cancels.");
      let hovered = null;
      const onMove = (e) => {
        if (isHUDElement(e.target)) return;
        hovered = e.target;
        showHighlight(hovered.getBoundingClientRect(), `Capture: ${formatElementSelector(hovered)}`, "#22d3ee");
      };
      const onClick = (e) => {
        if (isHUDElement(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        const el = e.target;
        stopPicking();
        captureElement(el);
      };
      const onKey = (e) => {
        if (e.key === "Escape") {
          markKeyHandled(e);
          stopPicking();
          setStatus("");
        }
      };
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("keydown", onKey, true);
      pickCleanup = () => {
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("click", onClick, true);
        document.removeEventListener("keydown", onKey, true);
        hideHighlight();
      };
    };
    const startRegion = () => {
      stopPicking();
      if (!state.shadowRoot) return;
      const overlay = document.createElement("div");
      overlay.id = "ss-region-overlay";
      overlay.setAttribute("role", "application");
      overlay.setAttribute("aria-label", "Drag to select a region. Escape cancels.");
      overlay.style.cssText = "position:fixed; inset:0; z-index:2147483646; cursor:crosshair; background:rgba(0,0,0,0.25);";
      const box = document.createElement("div");
      box.style.cssText = "position:fixed; border:1.5px solid #22d3ee; background:rgba(34,211,238,0.08); display:none; pointer-events:none; box-shadow:0 0 0 9999px rgba(0,0,0,0.25);";
      const tag = document.createElement("div");
      tag.style.cssText = "position:absolute; right:0; bottom:-20px; font:700 10px ui-monospace, monospace; color:#fff; background:#0e7490; padding:1px 5px; border-radius:4px;";
      box.appendChild(tag);
      overlay.appendChild(box);
      state.shadowRoot.appendChild(overlay);
      setStatus("Drag a rectangle on the page. Esc cancels.");
      let start = null, rect = null;
      const onDown = (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        start = { x: e.clientX, y: e.clientY };
      };
      const onMove = (e) => {
        if (!start) return;
        const x = Math.min(start.x, e.clientX), y = Math.min(start.y, e.clientY);
        rect = { left: x, top: y, width: Math.abs(e.clientX - start.x), height: Math.abs(e.clientY - start.y) };
        Object.assign(box.style, { display: "block", left: `${x}px`, top: `${y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
        tag.textContent = `${Math.round(rect.width)} \xD7 ${Math.round(rect.height)}`;
      };
      const onUp = () => {
        if (!start) return;
        const r = rect;
        start = null;
        stopPicking();
        if (!r || r.width < 4 || r.height < 4) {
          setStatus("Region too small; try again.");
          return;
        }
        run(async () => [await cropCapture(await captureViewport(), r)]);
      };
      const onKey = (e) => {
        if (e.key === "Escape") {
          markKeyHandled(e);
          stopPicking();
          setStatus("");
        }
      };
      overlay.addEventListener("mousedown", onDown);
      overlay.addEventListener("mousemove", onMove);
      overlay.addEventListener("mouseup", onUp);
      document.addEventListener("keydown", onKey, true);
      pickCleanup = () => {
        document.removeEventListener("keydown", onKey, true);
        overlay.remove();
      };
    };
    openDrawer("Screenshot", "Visible, full page, element or region", contentHTML, (slot) => {
      slot.querySelector("#ss-action-capture-btn").onclick = () => {
        stopPicking();
        run(async () => [await captureViewport()]);
      };
      slot.querySelector("#ss-full-btn").onclick = () => {
        stopPicking();
        captureFullPage();
      };
      slot.querySelector("#ss-element-btn").onclick = startElementPick;
      slot.querySelector("#ss-region-btn").onclick = startRegion;
    });
    registerCleanup(() => stopPicking());
  }
  function openScreenshotPreviewModal(url, all = null) {
    const slot = state.shadowRoot && state.shadowRoot.getElementById("ss-preview-slot");
    if (!slot) return;
    slot.textContent = "";
    const parts = all && all.length ? all : [url];
    const wrap = document.createElement("div");
    wrap.className = "audit-card";
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Screenshot preview");
    const img = document.createElement("img");
    img.src = url;
    img.alt = "Screenshot preview";
    img.style.cssText = "display:block; width:100%; height:auto; max-height:360px; object-fit:contain; object-position:top; border-radius:6px; border:1px solid rgba(255,255,255,0.12); margin-bottom:8px; background:rgba(0,0,0,0.3);";
    const meta = document.createElement("div");
    meta.className = "sdp-muted";
    meta.id = "ss-preview-meta";
    meta.style.marginBottom = "8px";
    img.addEventListener("load", () => {
      meta.textContent = `${img.naturalWidth} \xD7 ${img.naturalHeight}px${parts.length > 1 ? ` \xB7 part 1 of ${parts.length}` : ""}`;
    });
    const bar = document.createElement("div");
    bar.style.cssText = "display:grid; grid-template-columns:1fr 1fr; gap:6px;";
    const mkBtn = (label, primary, onClick, id) => {
      const b = document.createElement("button");
      b.className = primary ? "hud-btn primary" : "hud-btn";
      b.style.cssText = "justify-content:center; padding:8px;";
      b.textContent = label;
      if (id) b.id = id;
      b.onclick = onClick;
      bar.appendChild(b);
      return b;
    };
    const toPng = (u) => u.startsWith("data:image/png") ? Promise.resolve(u) : convertFormat(u, "png");
    mkBtn("Download PNG", true, async () => {
      for (let i = 0; i < parts.length; i++) await downloadScreenshot(await toPng(parts[i]), parts.length > 1 ? `-part${i + 1}` : "");
    }, "ss-dl-png");
    mkBtn("Download JPEG", false, async () => {
      for (let i = 0; i < parts.length; i++) {
        const png = await toPng(parts[i]);
        await downloadScreenshot(await convertFormat(png, "jpeg", 0.9), parts.length > 1 ? `-part${i + 1}` : "");
      }
    }, "ss-dl-jpeg");
    mkBtn("Copy image", false, () => copyScreenshot(url), "ss-copy");
    mkBtn("Close Preview", false, () => {
      slot.textContent = "";
    }, "ss-close-preview");
    wrap.append(img, meta, bar);
    slot.appendChild(wrap);
  }
  var nextFrame, wait, CAPTURE_INTERVAL, MAX_CANVAS_HEIGHT, MAX_FRAMES, lastCaptureAt, busy;
  var init_take_screenshot = __esm({
    "src/features/take-screenshot.js"() {
      init_state();
      init_drawer();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_settings_store();
      init_utils();
      nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
      wait = (ms) => new Promise((r) => setTimeout(r, ms));
      CAPTURE_INTERVAL = 550;
      MAX_CANVAS_HEIGHT = 16384;
      MAX_FRAMES = 40;
      lastCaptureAt = 0;
      busy = false;
    }
  });

  // src/features/responsive-viewer.js
  function requestFrameAccess() {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (!settled) {
          settled = true;
          resolve(ok);
        }
      };
      setTimeout(() => finish(false), ACCESS_TIMEOUT_MS);
      try {
        chrome.runtime.sendMessage({ action: "rvAllowFraming" }, (res) => {
          void chrome.runtime.lastError;
          finish(!!(res && res.ok));
        });
      } catch (e) {
        finish(false);
      }
    });
  }
  function revokeFrameAccess() {
    try {
      chrome.runtime.sendMessage({ action: "rvRevokeFraming" }, () => {
        void chrome.runtime.lastError;
      });
    } catch (e) {
    }
  }
  function createController(overlay) {
    let activeDevices = [
      { ...DEVICE_CATALOG[1], uid: Date.now() + 1, rotate: false },
      { ...DEVICE_CATALOG[5], uid: Date.now() + 2, rotate: false },
      { ...DEVICE_CATALOG[6], uid: Date.now() + 3, rotate: false }
    ];
    let syncScroll = true;
    let isSyncing = false;
    let fit = 1;
    let open = false;
    let accessPromise = null;
    let renderToken = 0;
    let endDrag = null;
    const dims = (d) => ({ w: d.rotate ? d.height : d.width, h: d.rotate ? d.width : d.height });
    const scaleOf = (d) => d.scale * fit;
    const computeFit = () => {
      const slot = overlay.querySelector("#rv-frames-slot");
      const avail = (slot && slot.clientWidth ? slot.clientWidth : window.innerWidth) - FRAME_PAD * 2;
      const needed = activeDevices.reduce((sum, d) => sum + Math.max(dims(d).w * d.scale, MIN_HEADER_W), 0) + FRAME_GAP * Math.max(0, activeDevices.length - 1);
      fit = needed > 0 ? Math.max(MIN_FIT, Math.min(1, avail / needed)) : 1;
    };
    const renderHeader = () => {
      const pills = activeDevices.map((d) => {
        const { w, h } = dims(d);
        return `
      <div class="device-pill" style="display:flex; align-items:center; gap:6px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:12px; padding:4px 10px; font-size:11px; white-space:nowrap;">
        ${ICON_DEVICE}
        <span style="font-weight:600;">${escapeHTML(d.name)}</span>
        <span style="color:var(--text-secondary); font-family:monospace;">${w}\xD7${h}</span>
        <button class="rv-close-device-btn" data-uid="${d.uid}" aria-label="Remove ${escapeHTML(d.name)}" style="background:none; border:none; color:var(--text-secondary); cursor:pointer; padding:0; display:flex; align-items:center;">&times;</button>
      </div>`;
      }).join("");
      return `
      <div style="display:flex; align-items:center; gap:8px; flex:1; flex-wrap:wrap; min-width:0;">
        ${pills}
        <div style="position:relative; display:inline-block;">
          <button id="rv-add-device-btn" style="display:flex; align-items:center; gap:4px; background:var(--accent-purple, #b8a3fc); color:#121212; border:none; border-radius:12px; padding:4px 12px; font-size:11px; font-weight:600; cursor:pointer;">
            + Add <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
          </button>
          <div id="rv-add-dropdown" style="display:none; position:absolute; top:calc(100% + 4px); left:0; background:#1e1e24; border:1px solid rgba(255,255,255,0.1); border-radius:8px; padding:4px; box-shadow:0 4px 12px rgba(0,0,0,0.5); z-index:100; min-width:180px;">
            ${DEVICE_CATALOG.map((cat) => `
              <div class="rv-cat-item" data-id="${cat.id}" style="padding:6px 12px; font-size:11px; color:#fff; cursor:pointer; border-radius:4px; display:flex; justify-content:space-between; gap:12px;">
                <span>${escapeHTML(cat.name)}</span>
                <span style="color:rgba(255,255,255,0.3);">${cat.width}\xD7${cat.height}</span>
              </div>
            `).join("")}
          </div>
        </div>
        <div style="width:1px; height:16px; background:rgba(255,255,255,0.1); margin:0 4px;"></div>
        <button id="rv-sync-btn" style="display:flex; align-items:center; gap:6px; background:${syncScroll ? "rgba(74, 222, 128, 0.1)" : "rgba(255,255,255,0.05)"}; color:${syncScroll ? "#4ade80" : "var(--text-secondary)"}; border:1px solid ${syncScroll ? "#4ade8055" : "rgba(255,255,255,0.1)"}; border-radius:12px; padding:4px 12px; font-size:11px; font-weight:600; cursor:pointer; white-space:nowrap;">
          ${ICON_REFRESH}
          Sync Scroll ${syncScroll ? "ON" : "OFF"}
        </button>
      </div>
    `;
    };
    const dimInput = (d, axis, value) => `<input type="text" inputmode="numeric" maxlength="4" class="rv-dim-input" data-uid="${d.uid}" data-axis="${axis}" value="${value}" aria-label="${escapeHTML(d.name)} ${axis === "w" ? "width" : "height"}" style="width:4.6ch; background:none; border:none; padding:0; color:#e2e8f0; font-family:monospace; font-size:11px; text-align:center; outline:none;"/>`;
    const iconBtn = (cls, d, title, icon) => `<button class="${cls}" data-uid="${d.uid}" title="${title}" aria-label="${title} ${escapeHTML(d.name)}" style="background:none; border:none; color:var(--text-secondary); cursor:pointer; padding:2px; display:flex; align-items:center; font-size:14px; line-height:1;">${icon}</button>`;
    const renderFrames = () => activeDevices.map((d) => {
      const { w, h } = dims(d);
      const s = scaleOf(d);
      const fw = Math.round(w * s);
      const fh = Math.round(h * s);
      return `
      <div class="rv-frame-wrapper" data-uid="${d.uid}" style="display:flex; flex-direction:column; align-items:flex-start; flex-shrink:0; width:${Math.max(fw, MIN_HEADER_W)}px;">
        <div class="rv-frame-header" style="display:flex; flex-direction:column; gap:4px; width:100%; margin-bottom:8px; font-size:11px; color:var(--text-secondary);">
          <div style="display:flex; align-items:center; gap:6px; min-width:0;">
            ${ICON_DEVICE}
            <span class="rv-device-name" title="${escapeHTML(d.name)}" style="color:#fff; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; flex:1;">${escapeHTML(d.name)}</span>
            <div style="display:flex; gap:6px; flex-shrink:0;">
              ${iconBtn("rv-rotate-btn", d, "Rotate", ICON_ROTATE)}
              ${iconBtn("rv-refresh-btn", d, "Refresh", ICON_REFRESH)}
              ${iconBtn("rv-close-btn", d, "Close", "&times;")}
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:6px; white-space:nowrap;">
            <div style="display:flex; align-items:center; gap:2px; font-family:monospace; background:rgba(255,255,255,0.06); border-radius:4px; padding:2px 4px;">
              ${dimInput(d, "w", w)}
              <span style="color:rgba(255,255,255,0.3);">\xD7</span>
              ${dimInput(d, "h", h)}
            </div>
            <span class="rv-scale" style="font-family:monospace;">${Math.round(s * 100)}%</span>
          </div>
        </div>
        <div class="rv-iframe-container" style="width:${fw}px; height:${fh}px; border:1px solid rgba(255,255,255,0.1); border-radius:12px; overflow:hidden; position:relative; background:#fff; box-shadow:0 8px 32px rgba(0,0,0,0.3);">
          <iframe data-uid="${d.uid}" title="${escapeHTML(d.name)} preview" style="width:${w}px; height:${h}px; transform:scale(${s}); transform-origin:top left; border:none; position:absolute; top:0; left:0; pointer-events:auto;"></iframe>
          <div class="rv-resize-handle" data-uid="${d.uid}" title="Drag to resize" style="position:absolute; bottom:0; right:0; width:20px; height:20px; cursor:nwse-resize; z-index:10; background:linear-gradient(135deg, transparent 50%, rgba(255,255,255,0.2) 50%); border-bottom-right-radius:10px;"></div>
        </div>
      </div>
    `;
    }).join("");
    const applySize = (dev) => {
      const wrapper = overlay.querySelector(`.rv-frame-wrapper[data-uid="${dev.uid}"]`);
      if (!wrapper) return;
      const { w, h } = dims(dev);
      const s = scaleOf(dev);
      const container = wrapper.querySelector(".rv-iframe-container");
      const iframe = container.querySelector("iframe");
      wrapper.style.width = `${Math.max(Math.round(w * s), MIN_HEADER_W)}px`;
      container.style.width = `${Math.round(w * s)}px`;
      container.style.height = `${Math.round(h * s)}px`;
      iframe.style.width = `${w}px`;
      iframe.style.height = `${h}px`;
    };
    const setDims = (dev, w, h) => {
      if (dev.rotate) {
        dev.height = w;
        dev.width = h;
      } else {
        dev.width = w;
        dev.height = h;
      }
    };
    const showBlocked = (container) => {
      if (!container || container.querySelector(".rv-blocked-msg")) return;
      const msg = document.createElement("div");
      msg.className = "rv-blocked-msg";
      msg.style.cssText = "position:absolute; inset:0; display:flex; align-items:center; justify-content:center; text-align:center; padding:16px; background:#14161d; color:#cbd5e1; font-size:12px; line-height:1.5; z-index:5;";
      msg.textContent = BLOCKED_TEXT;
      container.appendChild(msg);
    };
    const onFrameLoad = (iframe) => {
      if (!iframe.getAttribute("src")) return;
      const container = iframe.parentElement;
      const prev = container && container.querySelector(".rv-blocked-msg");
      if (prev) prev.remove();
      let win = null;
      let doc = null;
      try {
        win = iframe.contentWindow;
        doc = iframe.contentDocument;
      } catch (err) {
        doc = null;
      }
      if (!doc || !win) {
        showBlocked(container);
        return;
      }
      try {
        win.addEventListener("scroll", () => {
          if (!syncScroll || isSyncing) return;
          isSyncing = true;
          const el = win.document.documentElement;
          const percentX = win.scrollX / (el.scrollWidth - el.clientWidth || 1);
          const percentY = win.scrollY / (el.scrollHeight - el.clientHeight || 1);
          overlay.querySelectorAll("iframe").forEach((other) => {
            if (other === iframe) return;
            try {
              const otherWin = other.contentWindow;
              const otherDoc = otherWin.document.documentElement;
              otherWin.scrollTo(
                percentX * (otherDoc.scrollWidth - otherDoc.clientWidth),
                percentY * (otherDoc.scrollHeight - otherDoc.clientHeight)
              );
            } catch (err) {
            }
          });
          requestAnimationFrame(() => {
            isSyncing = false;
          });
        });
      } catch (e) {
      }
    };
    const loadFrames = (token) => {
      accessPromise = requestFrameAccess();
      accessPromise.then(() => {
        if (!open || token !== renderToken) return;
        const src = window.location.href;
        overlay.querySelectorAll("#rv-frames-slot iframe").forEach((iframe) => {
          iframe.onload = () => onFrameLoad(iframe);
          if (!iframe.getAttribute("src")) iframe.src = src;
        });
      });
    };
    const stopDrag = () => {
      if (endDrag) endDrag(false);
    };
    const updateUI = () => {
      stopDrag();
      const token = ++renderToken;
      overlay.querySelector("#rv-header-slot").innerHTML = renderHeader();
      computeFit();
      overlay.querySelector("#rv-frames-row").innerHTML = renderFrames();
      bindHeader();
      bindFrames();
      loadFrames(token);
    };
    const removeDevice = (uid) => {
      activeDevices = activeDevices.filter((d) => String(d.uid) !== String(uid));
      updateUI();
    };
    const bindHeader = () => {
      overlay.querySelector("#rv-sync-btn").onclick = () => {
        syncScroll = !syncScroll;
        overlay.querySelector("#rv-header-slot").innerHTML = renderHeader();
        bindHeader();
      };
      const addBtn = overlay.querySelector("#rv-add-device-btn");
      const addDrop = overlay.querySelector("#rv-add-dropdown");
      addBtn.onclick = () => {
        addDrop.style.display = addDrop.style.display === "none" ? "block" : "none";
      };
      overlay.querySelectorAll(".rv-cat-item").forEach((item) => {
        item.onmouseenter = () => item.style.background = "rgba(255,255,255,0.1)";
        item.onmouseleave = () => item.style.background = "transparent";
        item.onclick = () => {
          const cat = DEVICE_CATALOG.find((c) => c.id === item.getAttribute("data-id"));
          if (cat) {
            activeDevices.push({ ...cat, uid: Date.now(), rotate: false });
            updateUI();
          }
        };
      });
      overlay.onclick = (e) => {
        if (!e.target.closest("#rv-add-device-btn") && !e.target.closest("#rv-add-dropdown")) {
          const drop = overlay.querySelector("#rv-add-dropdown");
          if (drop) drop.style.display = "none";
        }
      };
      overlay.querySelectorAll(".rv-close-device-btn").forEach((btn) => {
        btn.onclick = () => removeDevice(btn.getAttribute("data-uid"));
      });
    };
    const findDev = (el) => activeDevices.find((d) => String(d.uid) === el.getAttribute("data-uid"));
    const bindFrames = () => {
      overlay.querySelectorAll(".rv-close-btn").forEach((btn) => {
        btn.onclick = () => removeDevice(btn.getAttribute("data-uid"));
      });
      overlay.querySelectorAll(".rv-rotate-btn").forEach((btn) => {
        btn.onclick = () => {
          const dev = findDev(btn);
          if (dev) {
            dev.rotate = !dev.rotate;
            updateUI();
          }
        };
      });
      overlay.querySelectorAll(".rv-refresh-btn").forEach((btn) => {
        btn.onclick = () => {
          const iframe = overlay.querySelector(`#rv-frames-row iframe[data-uid="${btn.getAttribute("data-uid")}"]`);
          if (!iframe) return;
          const token = renderToken;
          accessPromise = requestFrameAccess();
          accessPromise.then(() => {
            if (!open || token !== renderToken || !iframe.isConnected) return;
            try {
              iframe.contentWindow.location.reload();
            } catch (e) {
              iframe.src = iframe.getAttribute("src");
            }
          });
        };
      });
      overlay.querySelectorAll(".rv-dim-input").forEach((input) => {
        const commit = (live) => {
          const dev = findDev(input);
          if (!dev) return;
          const raw = parseInt(String(input.value).replace(/\D/g, ""), 10);
          if (!raw) return;
          const val = Math.min(MAX_DIM, Math.max(live ? 1 : MIN_DIM, raw));
          const { w, h } = dims(dev);
          if (input.getAttribute("data-axis") === "w") setDims(dev, val, h);
          else setDims(dev, w, val);
          if (!live) input.value = val;
          applySize(dev);
        };
        input.oninput = () => commit(true);
        input.onkeydown = (e) => {
          if (e.key === "Enter") {
            input.blur();
            return;
          }
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowUp" ? 1 : -1);
          input.value = Math.min(MAX_DIM, Math.max(MIN_DIM, (parseInt(input.value, 10) || MIN_DIM) + step));
          commit(true);
        };
        input.onchange = () => {
          commit(false);
          overlay.querySelector("#rv-header-slot").innerHTML = renderHeader();
          bindHeader();
        };
      });
      overlay.querySelectorAll(".rv-resize-handle").forEach((handle) => {
        handle.onmousedown = (e) => {
          e.preventDefault();
          stopDrag();
          const dev = findDev(handle);
          if (!dev) return;
          const wrapper = overlay.querySelector(`.rv-frame-wrapper[data-uid="${dev.uid}"]`);
          const inputs = wrapper.querySelectorAll(".rv-dim-input");
          const startX = e.clientX;
          const startY = e.clientY;
          const start = dims(dev);
          const s = scaleOf(dev);
          overlay.querySelectorAll("iframe").forEach((ifr) => ifr.style.pointerEvents = "none");
          const onMouseMove = (ev) => {
            const newW = Math.min(MAX_DIM, Math.max(MIN_DIM, Math.round(start.w + (ev.clientX - startX) / s)));
            const newH = Math.min(MAX_DIM, Math.max(MIN_DIM, Math.round(start.h + (ev.clientY - startY) / s)));
            setDims(dev, newW, newH);
            applySize(dev);
            inputs[0].value = newW;
            inputs[1].value = newH;
          };
          const onMouseUp = () => {
            if (endDrag) endDrag(true);
          };
          endDrag = (rerenderHeader) => {
            document.removeEventListener("mousemove", onMouseMove);
            document.removeEventListener("mouseup", onMouseUp);
            endDrag = null;
            overlay.querySelectorAll("iframe").forEach((ifr) => ifr.style.pointerEvents = "auto");
            if (rerenderHeader) {
              overlay.querySelector("#rv-header-slot").innerHTML = renderHeader();
              bindHeader();
            }
          };
          document.addEventListener("mousemove", onMouseMove);
          document.addEventListener("mouseup", onMouseUp);
        };
      });
    };
    overlay.innerHTML = `
    <div style="display:flex; align-items:center; padding:12px 24px; border-bottom:1px solid rgba(255,255,255,0.08); gap:20px; background:#12141a; position:relative; z-index:20;">
      <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple, #b8a3fc)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg>
        <span style="font-size:16px; font-weight:600; white-space:nowrap;">Responsive Viewer</span>
        <div style="width:6px; height:6px; background:#4ade80; border-radius:50%; box-shadow:0 0 8px #4ade80;"></div>
      </div>
      <div id="rv-header-slot" style="display:flex; align-items:center; gap:12px; flex:1; min-width:0;"></div>
      <button id="rv-exit-btn" aria-label="Close Responsive Viewer" style="margin-left:auto; flex-shrink:0; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:8px; color:var(--text-secondary); cursor:pointer; padding:6px 12px; display:flex; align-items:center; gap:6px; font-size:11px; transition:background 0.2s;">
        <span style="font-family:monospace;">Esc</span> close
      </button>
    </div>
    <div id="rv-frames-slot" class="custom-scroll" style="flex:1; overflow:auto; background:#0d0f14;">
      <div id="rv-frames-row" style="display:flex; align-items:flex-start; gap:${FRAME_GAP}px; padding:${FRAME_PAD}px; width:max-content; min-width:100%; box-sizing:border-box;"></div>
    </div>
  `;
    const exitBtn = overlay.querySelector("#rv-exit-btn");
    exitBtn.onclick = () => deactivateCurrentTool();
    exitBtn.onmouseenter = () => exitBtn.style.background = "rgba(255,255,255,0.1)";
    exitBtn.onmouseleave = () => exitBtn.style.background = "rgba(255,255,255,0.05)";
    return {
      show() {
        open = true;
        overlay.style.display = "flex";
        updateUI();
      },
      hide() {
        open = false;
        renderToken++;
        stopDrag();
        overlay.style.display = "none";
        const row = overlay.querySelector("#rv-frames-row");
        if (row) row.innerHTML = "";
        if (accessPromise) {
          accessPromise = null;
          revokeFrameAccess();
        }
      }
    };
  }
  function setupResponsiveViewer() {
    let overlay = state.shadowRoot.getElementById("responsive-viewer-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "responsive-viewer-overlay";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-label", "Responsive Viewer");
      overlay.style.cssText = "position:fixed; inset:0; z-index:2147483647; background:#0d0f14; display:none; flex-direction:column; font-family:var(--font-primary, system-ui); color:var(--text-primary, #fff);";
      state.shadowRoot.appendChild(overlay);
      controllers.set(overlay, createController(overlay));
    }
    const controller = controllers.get(overlay);
    controller.show();
    registerCleanup(() => controller.hide());
  }
  var DEVICE_CATALOG, FRAME_GAP, FRAME_PAD, MIN_HEADER_W, MIN_FIT, MIN_DIM, MAX_DIM, ACCESS_TIMEOUT_MS, BLOCKED_TEXT, controllers, ICON_DEVICE, ICON_ROTATE, ICON_REFRESH;
  var init_responsive_viewer = __esm({
    "src/features/responsive-viewer.js"() {
      init_state();
      init_tool_manager();
      init_utils();
      DEVICE_CATALOG = [
        { id: "iphone-se", name: "iPhone SE", width: 375, height: 667, scale: 0.8 },
        { id: "iphone-14-pro", name: "iPhone 14 Pro", width: 393, height: 852, scale: 0.7 },
        { id: "iphone-14-pro-max", name: "iPhone 14 Pro Max", width: 430, height: 932, scale: 0.65 },
        { id: "pixel-7", name: "Pixel 7", width: 412, height: 915, scale: 0.65 },
        { id: "ipad-mini", name: "iPad Mini", width: 768, height: 1024, scale: 0.5 },
        { id: "ipad-pro", name: "iPad Pro", width: 1024, height: 1366, scale: 0.4 },
        { id: "macbook-air", name: "MacBook Air", width: 1280, height: 832, scale: 0.4 },
        { id: "desktop-1080p", name: "Desktop 1080p", width: 1920, height: 1080, scale: 0.3 }
      ];
      FRAME_GAP = 32;
      FRAME_PAD = 32;
      MIN_HEADER_W = 170;
      MIN_FIT = 0.6;
      MIN_DIM = 200;
      MAX_DIM = 4e3;
      ACCESS_TIMEOUT_MS = 1500;
      BLOCKED_TEXT = "This site doesn't allow itself to be shown inside a frame (X-Frame-Options / CSP frame-ancestors), so it can't be previewed here. Resize the browser window or use DevTools device mode instead.";
      controllers = /* @__PURE__ */ new WeakMap();
      ICON_DEVICE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect></svg>';
      ICON_ROTATE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path></svg>';
      ICON_REFRESH = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>';
    }
  });

  // src/features/settings.js
  function initPaneSettings(p, tabId) {
    if (tabId === "about") {
      const v = p.querySelector("[data-about-version]");
      try {
        if (v) v.textContent = chrome.runtime.getManifest().version;
      } catch (e) {
      }
      return;
    }
    if (tabId === "appearance") {
      const deactBtn = p.querySelector("#settings-deactivate-btn");
      if (deactBtn) {
        deactBtn.onclick = () => {
          Promise.resolve().then(() => (init_hud(), hud_exports)).then((m) => m.destroyHUD());
        };
      }
    }
    const elements = p.querySelectorAll("[data-setting]");
    if (elements.length === 0) return;
    const keys = Array.from(elements).map((el) => el.getAttribute("data-setting"));
    chrome.storage.local.get(keys, (res) => {
      elements.forEach((el) => {
        const key = el.getAttribute("data-setting");
        const savedVal = res[key];
        const defaultVal = defaultSettings[key];
        const currentVal = savedVal !== void 0 ? savedVal : defaultVal;
        if (el.type === "checkbox") {
          el.checked = !!currentVal;
        } else if (el.tagName === "SELECT") {
          el.value = currentVal;
        }
        el.onchange = () => {
          const val = el.type === "checkbox" ? el.checked : el.value;
          chrome.storage.local.set({ [key]: val }, () => {
            showToast("Setting saved");
            if (key === "sidebarPosition") {
              Promise.resolve().then(() => (init_hud(), hud_exports)).then((m) => m.setSidebarPosition(val));
            }
          });
        };
      });
    });
  }
  function renderPane(modal, tabId) {
    const pane = modal.querySelector("#settings-content-pane");
    pane.innerHTML = contentPanes[tabId] || defaultContent;
    initPaneSettings(pane, tabId);
  }
  function setupSettings() {
    let modal = state.shadowRoot.getElementById("settings-modal-overlay");
    if (modal) {
      modal.style.display = "flex";
      const navBtns2 = modal.querySelectorAll(".settings-nav-btn");
      navBtns2.forEach((b) => {
        const isFirst = b.getAttribute("data-tab") === "about";
        b.classList.toggle("active", isFirst);
        b.style.background = isFirst ? "rgba(255,255,255,0.05)" : "none";
        b.style.color = isFirst ? "#fff" : "var(--text-secondary)";
      });
      renderPane(modal, "about");
      return;
    }
    modal = document.createElement("div");
    modal.id = "settings-modal-overlay";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Settings");
    modal.style.position = "fixed";
    modal.style.inset = "0";
    modal.style.zIndex = "2147483647";
    modal.style.background = "rgba(10, 10, 15, 0.95)";
    modal.style.display = "flex";
    modal.style.flexDirection = "column";
    modal.style.fontFamily = "var(--font-primary)";
    modal.style.color = "var(--text-primary)";
    modal.style.backdropFilter = "blur(12px)";
    const navHTML = NAV_ITEMS.map((item, i) => `
      <button class="settings-nav-btn ${i === 0 ? "active" : ""}" data-tab="${item.id}" style="background:${i === 0 ? "rgba(255,255,255,0.05)" : "none"}; color:${i === 0 ? "#fff" : "var(--text-secondary)"}; border:none; padding:10px 20px; text-align:left; font-size:13px; font-weight:500; display:flex; align-items:center; gap:12px; cursor:pointer;">
        ${item.icon}
        ${item.label}
      </button>
    `).join("");
    modal.innerHTML = `
      <div style="display: flex; align-items: center; padding: 12px 24px; border-bottom: 1px solid rgba(255,255,255,0.08);">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right:8px; opacity:0.8;"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
        <span style="font-size: 16px; font-weight: 600;">Settings</span>
        <div style="width:6px; height:6px; background:#4ade80; border-radius:50%; margin-left:8px; box-shadow:0 0 8px #4ade80;"></div>
        <button id="settings-close-btn" aria-label="Close settings" title="Close (Esc)" style="margin-left:auto; background:none; border:none; color:var(--text-secondary); cursor:pointer; padding:4px;">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
      </div>
      <div style="display: flex; flex: 1; overflow: hidden;">
        <div style="width: 250px; border-right: 1px solid rgba(255,255,255,0.08); display: flex; flex-direction: column; overflow-y: auto; padding: 16px 0;">
          <div style="padding: 0 20px; font-size: 10px; font-weight: 700; color: var(--text-secondary); letter-spacing: 1px; margin-bottom: 12px;">
            SETTINGS
          </div>
          ${navHTML}
        </div>
        <div id="settings-content-pane" style="flex: 1; padding: 40px; overflow-y: auto; display:flex; flex-direction:column; gap:24px;">
          <!-- Content injects here -->
        </div>
      </div>
    `;
    state.shadowRoot.appendChild(modal);
    renderPane(modal, "about");
    const navBtns = modal.querySelectorAll(".settings-nav-btn");
    navBtns.forEach((btn) => {
      btn.onclick = () => {
        navBtns.forEach((b) => {
          b.classList.remove("active");
          b.style.background = "none";
          b.style.color = "var(--text-secondary)";
        });
        btn.classList.add("active");
        btn.style.background = "rgba(255,255,255,0.05)";
        btn.style.color = "#fff";
        renderPane(modal, btn.getAttribute("data-tab"));
      };
    });
    modal.querySelector("#settings-close-btn").onclick = () => {
      modal.style.display = "none";
      deactivateCurrentTool();
    };
  }
  var defaultSettings, contentPanes, defaultContent, NAV_ITEMS;
  var init_settings = __esm({
    "src/features/settings.js"() {
      init_state();
      init_settings_store();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
      defaultSettings = DEFAULT_SETTINGS;
      contentPanes = {
        "about": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">About Pagewright</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 20px 0;">A toolkit for inspecting, editing and capturing any web page, right where you browse. Version <span data-about-version>-</span>.</p>
    <div style="display:grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap:10px; margin-bottom:16px;">
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">Inspect &amp; edit</div>
        <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.5;">CSS Inspector, Text Editor, Export Element, Image Swap, Move and Delete Element.</div>
      </div>
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">Colors &amp; fonts</div>
        <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.5;">Eyedropper, page color palette with contrast checks, font list and font changer.</div>
      </div>
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">Layout &amp; capture</div>
        <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.5;">Page Ruler, Page Outliner, Responsive Viewer, image extractor, and visible-area, full-page, element and region screenshots.</div>
      </div>
      <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px;">
        <div style="font-size: 12px; font-weight: 600; color: #fff; margin-bottom: 4px;">Diagnostics</div>
        <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.5;">Tech Stack detection with versions, SEO meta overview and an accessibility audit.</div>
      </div>
    </div>
    <div style="background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px 14px; font-size: 12px; color: var(--text-secondary); line-height: 1.6;">
      <div><strong style="color:#fff;">Keyboard:</strong> <kbd>Ctrl+Shift+E</kbd> (<kbd>Cmd+Shift+E</kbd> on Mac) opens or hides the sidebar on any page and <kbd>Alt+Shift+K</kbd> opens the command palette. While the sidebar is showing, <kbd>Ctrl/Cmd+Shift+P</kbd> also opens the palette, and <kbd>Esc</kbd> closes the active tool. Change keys at chrome://extensions/shortcuts.</div>
      <div style="margin-top:8px;"><strong style="color:#fff;">Privacy:</strong> everything runs in your browser. Pagewright has no account, no analytics and sends nothing to a server.</div>
      <div style="margin-top:8px;"><a href="https://github.com/fineanmol/Super-WebDev-Pro/issues" target="_blank" rel="noopener noreferrer" style="color: var(--accent-purple);">Report a problem or suggest a feature</a></div>
    </div>
  `,
        "appearance": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Appearance</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Customize the look and feel of the toolbar.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:16px;">
        <div>
          <div style="font-weight:500; font-size:14px; margin-bottom:4px;">Sidebar Position</div>
          <div style="font-size:12px; color:var(--text-secondary);">Default docking side for the main HUD.</div>
        </div>
        <select data-setting="sidebarPosition" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#fff; border-radius:6px; padding:6px 12px; outline:none;">
          <option value="right">Right (Default)</option>
          <option value="left">Left</option>
        </select>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; gap:16px; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:16px;">
        <div>
          <div style="font-weight:500; font-size:14px; margin-bottom:4px;">Show the sidebar on every page</div>
          <div style="font-size:12px; color:var(--text-secondary);">Off: the sidebar opens only when you ask for it (toolbar icon, Ctrl+Shift+E / Cmd+Shift+E, or the command palette).</div>
        </div>
        <label style="display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; white-space:nowrap;">
          <input type="checkbox" data-setting="autoShowSidebar" /> Auto-show
        </label>
      </div>

      <div style="margin-top:24px; padding-top:16px; border-top:1px solid rgba(255,255,255,0.08);">
        <div style="font-weight:600; font-size:14px; margin-bottom:4px; color:#ef4444;">Deactivate Extension</div>
        <div style="font-size:12px; color:var(--text-secondary); margin-bottom:12px;">Close the toolbar and stop it from showing by itself until you open it again with Ctrl+Shift+E (Cmd+Shift+E on Mac) or the extension popup.</div>
        <button id="settings-deactivate-btn" style="background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); color:#ef4444; border-radius:6px; padding:8px 16px; font-size:12px; font-weight:600; cursor:pointer; transition:background 0.2s;">
          Turn Off Toolbar
        </button>
      </div>
    </div>
  `,
        "color-picker": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Color Picker Settings</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configure how colors are extracted and copied.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:16px;">
        <div>
          <div style="font-weight:500; font-size:14px; margin-bottom:4px;">Default Color Format</div>
          <div style="font-size:12px; color:var(--text-secondary);">Format shown and copied by the Color Picker and Color Palette.</div>
        </div>
        <select data-setting="colorFormat" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#fff; border-radius:6px; padding:6px 12px; outline:none;">
          <option value="hex">HEX (#FFFFFF)</option>
          <option value="rgb">RGB (rgb(255,255,255))</option>
          <option value="hsl">HSL (hsl(0,0%,100%))</option>
        </select>
      </div>
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="colorAutoCopy" /> Auto-copy the picked color to the clipboard
      </label>
    </div>
  `,
        "extract-images": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Extract Images</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configure media scraping defaults.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="extractBgImages" /> Capture background-image CSS properties
      </label>
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="extractMetaTags" /> Capture Favicons & OG Meta tags
      </label>
    </div>
  `,
        "screenshot": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Screenshot Settings</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Manage image capture quality and format.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.05); padding-bottom:16px;">
        <div>
          <div style="font-weight:500; font-size:14px; margin-bottom:4px;">Format</div>
        </div>
        <select data-setting="screenshotFormat" style="background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#fff; border-radius:6px; padding:6px 12px; outline:none;">
          <option value="png">PNG (High Quality)</option>
          <option value="jpeg">JPEG (Smaller Size)</option>
          <option value="webp">WebP</option>
        </select>
      </div>
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="screenshotAutoDownload" /> Download automatically after each capture
      </label>
    </div>
  `,
        "export-element": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Export Element</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configure element bundle extraction.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="exportInlineCSS" /> Inline computed CSS on the element and its children (off: one class rule for the root only)
      </label>
    </div>
  `,
        "css-inspector": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">CSS Inspector</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configure layout overlays and property formats.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="cssHighlightBoxModel" /> Show margin and padding (box model) on hover
      </label>
    </div>
  `,
        "delete-element": `
    <h2 style="font-size: 20px; font-weight: 600; margin: 0 0 8px 0; color: #fff;">Delete Element</h2>
    <p style="font-size: 13px; color: var(--text-secondary); margin: 0 0 24px 0;">Configuration for element deletion tool.</p>
    <div style="display:flex; flex-direction:column; gap:16px;">
      <label style="display:flex; align-items:center; gap:12px; font-size:13px; cursor:pointer;">
        <input type="checkbox" data-setting="deleteConfirm" /> Ask for a second click before removing large containers
      </label>
    </div>
  `
      };
      defaultContent = `
  <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; color:var(--text-secondary); opacity:0.5;">
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" style="margin-bottom:16px;"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
    <div style="font-size:16px; font-weight:500;">Settings panel under construction</div>
    <div style="font-size:12px; margin-top:8px;">Detailed configuration options coming soon.</div>
  </div>
`;
      NAV_ITEMS = [
        { id: "about", label: "About", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--accent-purple)" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>` },
        { id: "appearance", label: "Appearance", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6366f1" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path></svg>` },
        { id: "css-inspector", label: "CSS Inspector", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>` },
        { id: "color-picker", label: "Color Picker", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"></path><path d="M3 21v-3l9-9"></path><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"></path></svg>` },
        { id: "screenshot", label: "Screenshot", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#06b6d4" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>` },
        { id: "export-element", label: "Export Element", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline><line x1="14" y1="4" x2="10" y2="20"></line></svg>` },
        { id: "extract-images", label: "Extract Images", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#eab308" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>` },
        { id: "delete-element", label: "Delete Element", icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>` }
      ];
    }
  });

  // src/features/tech-signatures.js
  function globalPaths() {
    const out = /* @__PURE__ */ new Set();
    for (const s of SIGNATURES) for (const c of s.checks) {
      if (c.global) out.add(c.global);
      if (c.version) out.add(c.version);
    }
    return Array.from(out);
  }
  var V, re, SIGNATURES;
  var init_tech_signatures = __esm({
    "src/features/tech-signatures.js"() {
      V = "(\\d+(?:\\.\\d+){1,2})";
      re = (s) => new RegExp(s, "i");
      SIGNATURES = [
        // JavaScript frameworks
        { name: "React", category: "JavaScript framework", icon: "\u269B\uFE0F", checks: [
          { dom: "[data-reactroot], [data-reactid]" },
          { script: re(`react(?:-dom)?@${V}`) },
          { script: /\/react(?:-dom)?(?:\.production|\.development)?(?:\.min)?\.js(?:$|\?)/i },
          { global: "React.version", version: "React.version" },
          { global: "__REACT_DEVTOOLS_GLOBAL_HOOK__.renderers.size" },
          { global: "@react" }
        ] },
        { name: "Next.js", category: "Web framework", icon: "\u25B2", checks: [
          { dom: "script#__NEXT_DATA__" },
          { dom: "#__next" },
          { script: /\/_next\/static\//i },
          { global: "__NEXT_DATA__.buildId" },
          { global: "next.version", version: "next.version" }
        ], implies: ["React"] },
        { name: "Nuxt", category: "Web framework", icon: "\u{1F49A}", checks: [
          { dom: "#__nuxt" },
          { script: /\/_nuxt\//i },
          { global: "__NUXT__" },
          { global: "$nuxt" }
        ], implies: ["Vue.js"] },
        { name: "Vue.js", category: "JavaScript framework", icon: "\u{1F49A}", checks: [
          { dom: "[data-v-app]" },
          { dom: "[v-cloak]" },
          { script: re(`vue@${V}`) },
          { script: /\/vue(?:\.global|\.runtime)?(?:\.esm-browser)?(?:\.prod)?(?:\.min)?\.js(?:$|\?)/i },
          { global: "Vue.version", version: "Vue.version" },
          { global: "__VUE__" },
          { global: "@vue", version: "@vue" }
        ] },
        { name: "VitePress", category: "Static site generator", icon: "\u26A1", checks: [
          { meta: re(`VitePress v?(\\d+(?:\\.\\d+){1,2}(?:-[\\w.]+)?)`) },
          { global: "__VITEPRESS__" },
          { global: "__VP_SITE_DATA__" }
        ], implies: ["Vue.js", "Vite"] },
        { name: "VuePress", category: "Static site generator", icon: "\u{1F4D7}", checks: [
          { meta: re(`VuePress ?v?${V}?`) },
          { global: "__VUEPRESS__" }
        ], implies: ["Vue.js"] },
        { name: "Vite", category: "Build tool", icon: "\u26A1", checks: [
          { script: /\/@vite\/client(?:$|\?)/i },
          { global: "__vite_plugin_react_preamble_installed__" }
        ] },
        { name: "webpack", category: "Build tool", icon: "\u{1F4E6}", checks: [
          { global: "@webpack" }
        ] },
        { name: "Lit", category: "JavaScript library", icon: "\u{1F525}", checks: [
          { global: "litElementVersions.0", version: "litElementVersions.0" },
          { global: "litHtmlVersions.0", version: "litHtmlVersions.0" },
          { global: "reactiveElementVersions.0" },
          { script: re(`lit(?:-element|-html)?@${V}`) }
        ] },
        { name: "Turbo", category: "JavaScript framework", icon: "\u{1F684}", checks: [
          { global: "Turbo.session" },
          { dom: "turbo-frame" },
          { script: re(`@hotwired/turbo@${V}`) }
        ] },
        { name: "React Router", category: "JavaScript library", icon: "\u{1F9ED}", checks: [
          { global: "__reactRouterVersion", version: "__reactRouterVersion" },
          { global: "__reactRouterContext" }
        ], implies: ["React"] },
        { name: "TanStack Query", category: "JavaScript library", icon: "\u{1F504}", checks: [
          { global: "__TANSTACK_QUERY_CLIENT__" }
        ] },
        { name: "styled-components", category: "JavaScript library", icon: "\u{1F485}", checks: [
          { dom: "style[data-styled], style[data-styled-version]", attr: "data-styled-version" }
        ] },
        { name: "Emotion", category: "JavaScript library", icon: "\u{1F469}\u200D\u{1F3A4}", checks: [
          { dom: "style[data-emotion]" }
        ] },
        { name: "Angular", category: "JavaScript framework", icon: "\u{1F170}\uFE0F", checks: [
          { dom: "[ng-version]", attr: "ng-version" },
          { global: "ng.getComponent" }
        ] },
        { name: "AngularJS", category: "JavaScript framework", icon: "\u{1F170}\uFE0F", checks: [
          { dom: "[ng-app], [data-ng-app]" },
          { script: re(`angular(?:js)?[/@.-]${V}`) },
          { global: "angular.version.full", version: "angular.version.full" }
        ] },
        { name: "Svelte", category: "JavaScript framework", icon: "\u{1F525}", checks: [
          { dom: "[data-svelte-h]" },
          { dom: "[class*='svelte-']", classRe: /^svelte-[a-z0-9]{5,}$/ },
          { global: "__svelte" }
        ] },
        { name: "SvelteKit", category: "Web framework", icon: "\u{1F525}", checks: [
          { dom: "[data-sveltekit-preload-data], [data-sveltekit-reload]" },
          { script: /\/_app\/immutable\//i }
        ], implies: ["Svelte"] },
        { name: "Astro", category: "Web framework", icon: "\u{1F680}", checks: [
          { dom: "astro-island" },
          { meta: re(`Astro v?${V}`) }
        ] },
        { name: "Gatsby", category: "Static site generator", icon: "\u{1F49C}", checks: [
          { dom: "#___gatsby" },
          { meta: re(`Gatsby ${V}`) },
          { global: "___gatsby" }
        ], implies: ["React"] },
        { name: "Remix", category: "Web framework", icon: "\u{1F4BF}", checks: [
          { global: "__remixContext" },
          { global: "__remixManifest" }
        ], implies: ["React"] },
        { name: "Ember.js", category: "JavaScript framework", icon: "\u{1F439}", checks: [
          { dom: ".ember-application" },
          { global: "Ember.VERSION", version: "Ember.VERSION" }
        ] },
        { name: "Preact", category: "JavaScript framework", icon: "\u269B\uFE0F", checks: [
          { script: re(`preact@${V}`) },
          { global: "preact.version", version: "preact.version" }
        ] },
        { name: "Alpine.js", category: "JavaScript framework", icon: "\u26F0\uFE0F", checks: [
          { dom: "[x-data]" },
          { script: re(`alpinejs@${V}`) },
          { global: "Alpine.version", version: "Alpine.version" }
        ] },
        { name: "htmx", category: "JavaScript library", icon: "\u{1F501}", checks: [
          { dom: "[hx-get], [hx-post], [data-hx-get], [data-hx-post]" },
          { script: re(`htmx\\.org@${V}`) },
          { global: "htmx.version", version: "htmx.version" }
        ] },
        { name: "Stimulus", category: "JavaScript framework", icon: "\u{1F39B}\uFE0F", checks: [
          { dom: "[data-controller]" },
          { global: "Stimulus" }
        ], minSignals: 2 },
        // Libraries
        { name: "jQuery", category: "JavaScript library", icon: "\u{1F4B2}", checks: [
          { script: re(`jquery[.@/-]?${V}(?:\\.slim)?(?:\\.min)?\\.js`) },
          { script: /\/jquery(?:\.slim)?(?:\.min)?\.js(?:$|\?)/i },
          { script: /code\.jquery\.com|ajax\.googleapis\.com\/ajax\/libs\/jquery/i },
          { global: "jQuery.fn.jquery", version: "jQuery.fn.jquery" }
        ] },
        { name: "jQuery UI", category: "JavaScript library", icon: "\u{1F4B2}", checks: [
          { script: re(`jquery-ui[.@/-]?${V}`) },
          { script: /jquery-ui(?:\.min)?\.js/i },
          { global: "jQuery.ui.version", version: "jQuery.ui.version" }
        ] },
        { name: "Lodash", category: "JavaScript library", icon: "\u{1F9F0}", checks: [
          { script: re(`lodash(?:\\.js)?@${V}`) },
          { script: /\/lodash(?:\.min)?\.js/i },
          { global: "_.VERSION", version: "_.VERSION" }
        ] },
        { name: "Underscore.js", category: "JavaScript library", icon: "\u{1F9F0}", checks: [
          { script: re(`underscore@${V}`) },
          { script: /\/underscore(?:-min)?\.js/i }
        ] },
        { name: "Moment.js", category: "JavaScript library", icon: "\u23F1\uFE0F", checks: [
          { script: re(`moment(?:\\.js)?@${V}`) },
          { script: /\/moment(?:\.min)?\.js/i },
          { global: "moment.version", version: "moment.version" }
        ] },
        { name: "GSAP", category: "Animation", icon: "\u{1F300}", checks: [
          { script: re(`gsap@${V}`) },
          { script: /\/gsap(?:\.min)?\.js|\/TweenMax/i },
          { global: "gsap.version", version: "gsap.version" }
        ] },
        { name: "Three.js", category: "3D graphics", icon: "\u{1F9CA}", checks: [
          { script: re(`three@0?\\.?${V}`) },
          { script: /\/three(?:\.module)?(?:\.min)?\.js/i },
          { global: "THREE.REVISION", version: "THREE.REVISION" }
        ] },
        { name: "D3", category: "Data visualisation", icon: "\u{1F4C8}", checks: [
          { script: re(`d3@${V}`) },
          { script: /\/d3(?:\.v\d)?(?:\.min)?\.js/i },
          { global: "d3.version", version: "d3.version" }
        ] },
        { name: "Chart.js", category: "Data visualisation", icon: "\u{1F4CA}", checks: [
          { script: re(`chart\\.js@${V}`) },
          { script: /\/chart(?:\.umd)?(?:\.min)?\.js/i },
          { global: "Chart.version", version: "Chart.version" }
        ] },
        { name: "Swiper", category: "UI library", icon: "\u{1F3A0}", checks: [
          { script: re(`swiper@${V}`) },
          { link: /swiper(?:-bundle)?(?:\.min)?\.css/i },
          { dom: ".swiper-wrapper" }
        ], minSignals: 1 },
        { name: "core-js", category: "JavaScript library", icon: "\u{1F9E9}", checks: [
          { global: "__core-js_shared__" }
        ] },
        // UI frameworks / CSS
        { name: "Bootstrap", category: "UI framework", icon: "\u{1F171}\uFE0F", checks: [
          { link: re(`bootstrap@${V}`) },
          { script: re(`bootstrap@${V}`) },
          { link: /\/bootstrap(?:\.bundle)?(?:\.min)?\.css(?:$|\?)/i },
          { script: /\/bootstrap(?:\.bundle)?(?:\.min)?\.js(?:$|\?)/i },
          { cssVar: "--bs-" },
          { global: "bootstrap.Tooltip.VERSION", version: "bootstrap.Tooltip.VERSION" }
        ] },
        { name: "Tailwind CSS", category: "UI framework", icon: "\u{1F3A8}", checks: [
          { cssVar: "--tw-" },
          { script: /cdn\.tailwindcss\.com/i },
          { link: re(`tailwindcss@${V}`) }
        ] },
        { name: "Bulma", category: "UI framework", icon: "\u{1F7E9}", checks: [
          { link: re(`bulma@${V}`) },
          { link: /\/bulma(?:\.min)?\.css/i },
          { cssVar: "--bulma-" }
        ] },
        { name: "Foundation", category: "UI framework", icon: "\u{1F9F1}", checks: [
          { link: re(`foundation-sites@${V}`) },
          { link: /\/foundation(?:\.min)?\.css/i },
          { global: "Foundation.version", version: "Foundation.version" }
        ] },
        { name: "Material UI", category: "UI framework", icon: "\u{1F9F7}", checks: [
          { dom: "[class^='MuiBox-'], [class*=' MuiButton-'], [class^='MuiButton-']" }
        ] },
        { name: "Font Awesome", category: "Font scripts", icon: "\u{1F3F3}\uFE0F", checks: [
          { link: re(`font-?awesome(?:@|/)${V}`) },
          { link: /font-?awesome/i },
          { script: /kit\.fontawesome\.com|fontawesome/i }
        ] },
        { name: "Google Fonts", category: "Font scripts", icon: "\u{1F524}", checks: [
          { link: /fonts\.googleapis\.com/i },
          { link: /fonts\.gstatic\.com/i }
        ] },
        { name: "Adobe Fonts", category: "Font scripts", icon: "\u{1F524}", checks: [
          { link: /use\.typekit\.net/i },
          { script: /use\.typekit\.net/i }
        ] },
        // CMS / platforms
        { name: "WordPress", category: "CMS", icon: "\u{1F4DD}", checks: [
          { meta: re(`WordPress ?${V}?`) },
          { link: /\/wp-content\/|\/wp-includes\//i },
          { script: /\/wp-content\/|\/wp-includes\//i },
          { dom: "link[rel='https://api.w.org/']" }
        ] },
        { name: "WooCommerce", category: "Ecommerce", icon: "\u{1F6D2}", checks: [
          { script: /\/wp-content\/plugins\/woocommerce\//i },
          { meta: re(`WooCommerce ${V}`) },
          { dom: ".woocommerce" }
        ], minSignals: 1, implies: ["WordPress"] },
        { name: "Shopify", category: "Ecommerce", icon: "\u{1F6CD}\uFE0F", checks: [
          { script: /cdn\.shopify\.com/i },
          { meta: /shopify/i },
          { global: "Shopify.shop" }
        ] },
        { name: "Magento", category: "Ecommerce", icon: "\u{1F6D2}", checks: [
          { script: /\/static\/version\d+\/frontend\//i },
          { dom: "script[type='text/x-magento-init']" }
        ] },
        { name: "BigCommerce", category: "Ecommerce", icon: "\u{1F6D2}", checks: [
          { script: /cdn\d*\.bigcommerce\.com/i },
          { global: "BCData" }
        ] },
        { name: "Wix", category: "Website builder", icon: "\u{1F9E9}", checks: [
          { meta: /wix\.com/i },
          { script: /static\.parastorage\.com/i }
        ] },
        { name: "Squarespace", category: "Website builder", icon: "\u2B1B", checks: [
          { meta: /squarespace/i },
          { script: /static1?\.squarespace\.com/i },
          { global: "Static.SQUARESPACE_CONTEXT" }
        ] },
        { name: "Webflow", category: "Website builder", icon: "\u{1F30A}", checks: [
          { meta: /webflow/i },
          { dom: "html[data-wf-site]" },
          { global: "Webflow" }
        ] },
        { name: "Framer", category: "Website builder", icon: "\u{1F5BC}\uFE0F", checks: [
          { meta: /framer/i },
          { script: /framerusercontent\.com|framer\.com\/m\//i }
        ] },
        { name: "Drupal", category: "CMS", icon: "\u{1F4A7}", checks: [
          { meta: re(`Drupal ?${V}?`) },
          { script: /\/sites\/(?:all|default)\/|\/core\/misc\/drupal\.js/i },
          { global: "Drupal.behaviors" }
        ] },
        { name: "Joomla", category: "CMS", icon: "\u{1F9E9}", checks: [
          { meta: /joomla/i },
          { script: /\/media\/jui\/|\/media\/system\/js\//i }
        ] },
        { name: "Ghost", category: "CMS", icon: "\u{1F47B}", checks: [
          { meta: re(`Ghost ?${V}?`) }
        ] },
        { name: "Hugo", category: "Static site generator", icon: "\u{1F4E6}", checks: [
          { meta: re(`Hugo ?${V}?`) }
        ] },
        { name: "Jekyll", category: "Static site generator", icon: "\u{1F9EA}", checks: [
          { meta: re(`Jekyll ?v?${V}?`) }
        ] },
        { name: "Docusaurus", category: "Static site generator", icon: "\u{1F996}", checks: [
          { meta: re(`Docusaurus ?v?${V}?`) },
          { global: "docusaurus" }
        ], implies: ["React"] },
        { name: "HubSpot", category: "Marketing automation", icon: "\u{1F9F2}", checks: [
          { script: /js\.hs-scripts\.com|js\.hsforms\.net|js\.hs-analytics\.net/i },
          { global: "_hsq" }
        ] },
        // Analytics and tag managers
        { name: "Google Analytics", category: "Analytics", icon: "\u{1F4CA}", checks: [
          { script: /googletagmanager\.com\/gtag\/js|google-analytics\.com\/(?:analytics|ga)\.js/i },
          { global: "gtag" },
          { global: "ga" }
        ] },
        { name: "Google Tag Manager", category: "Tag manager", icon: "\u{1F3F7}\uFE0F", checks: [
          { script: /googletagmanager\.com\/gtm\.js/i },
          { global: "google_tag_manager" }
        ] },
        { name: "Segment", category: "Customer data platform", icon: "\u{1F9EE}", checks: [
          { script: /cdn\.segment\.com/i },
          { global: "analytics.VERSION", version: "analytics.VERSION" }
        ] },
        { name: "Hotjar", category: "Analytics", icon: "\u{1F525}", checks: [
          { script: /static\.hotjar\.com/i },
          { global: "hj" }
        ] },
        { name: "Mixpanel", category: "Analytics", icon: "\u{1F4C8}", checks: [
          { script: /cdn\.mxpnl\.com|mixpanel/i },
          { global: "mixpanel.__loaded" }
        ] },
        { name: "Plausible", category: "Analytics", icon: "\u{1F4C8}", checks: [
          { script: /plausible\.io\/js/i },
          { global: "plausible" }
        ] },
        { name: "Matomo", category: "Analytics", icon: "\u{1F4C8}", checks: [
          { script: /matomo\.js|piwik\.js/i },
          { global: "Matomo" },
          { global: "_paq" }
        ] },
        { name: "Microsoft Clarity", category: "Analytics", icon: "\u{1F4C8}", checks: [
          { script: /clarity\.ms\/tag/i },
          { global: "clarity" }
        ] },
        { name: "Meta Pixel", category: "Advertising", icon: "\u{1F4E3}", checks: [
          { script: /connect\.facebook\.net\/[^/]+\/fbevents\.js/i },
          { global: "fbq" }
        ] },
        { name: "Fathom", category: "Analytics", icon: "\u{1F4C8}", checks: [
          { script: /cdn\.usefathom\.com/i },
          { global: "fathom" }
        ] },
        { name: "Cloudflare Web Analytics", category: "Analytics", icon: "\u2601\uFE0F", checks: [
          { script: /static\.cloudflareinsights\.com/i }
        ] },
        // Hosting / CDN hints
        { name: "Cloudflare", category: "CDN", icon: "\u2601\uFE0F", checks: [
          { script: /\/cdn-cgi\//i },
          { link: /\/cdn-cgi\//i }
        ] },
        { name: "Vercel", category: "Hosting", icon: "\u25B2", checks: [
          { script: /\/_vercel\/insights|vercel-insights\.com|\/_vercel\/speed-insights/i }
        ] },
        { name: "Netlify", category: "Hosting", icon: "\u{1F7E2}", checks: [
          { script: /netlify-identity-widget|\/\.netlify\//i }
        ] },
        { name: "cdnjs", category: "CDN", icon: "\u{1F310}", checks: [{ script: /cdnjs\.cloudflare\.com/i }, { link: /cdnjs\.cloudflare\.com/i }] },
        { name: "jsDelivr", category: "CDN", icon: "\u{1F310}", checks: [{ script: /cdn\.jsdelivr\.net/i }, { link: /cdn\.jsdelivr\.net/i }] },
        { name: "unpkg", category: "CDN", icon: "\u{1F310}", checks: [{ script: /unpkg\.com/i }, { link: /unpkg\.com/i }] },
        // Payments, support, security, monitoring
        { name: "Stripe", category: "Payments", icon: "\u{1F4B3}", checks: [{ script: /js\.stripe\.com/i }, { global: "Stripe.version", version: "Stripe.version" }] },
        { name: "PayPal", category: "Payments", icon: "\u{1F4B3}", checks: [{ script: /paypal\.com\/sdk\/js|paypalobjects\.com/i }, { global: "paypal.version", version: "paypal.version" }] },
        { name: "Intercom", category: "Live chat", icon: "\u{1F4AC}", checks: [{ script: /widget\.intercom\.io|js\.intercomcdn\.com/i }, { global: "Intercom" }] },
        { name: "Zendesk", category: "Live chat", icon: "\u{1F4AC}", checks: [{ script: /static\.zdassets\.com|zopim/i }, { global: "zE" }] },
        { name: "Drift", category: "Live chat", icon: "\u{1F4AC}", checks: [{ script: /js\.driftt\.com/i }, { global: "drift" }] },
        { name: "Crisp", category: "Live chat", icon: "\u{1F4AC}", checks: [{ script: /client\.crisp\.chat/i }, { global: "$crisp" }] },
        { name: "reCAPTCHA", category: "Security", icon: "\u{1F6E1}\uFE0F", checks: [{ script: /google\.com\/recaptcha|gstatic\.com\/recaptcha|recaptcha\.net/i }, { global: "grecaptcha" }] },
        { name: "hCaptcha", category: "Security", icon: "\u{1F6E1}\uFE0F", checks: [{ script: /hcaptcha\.com\/1\/api\.js/i }, { global: "hcaptcha" }] },
        { name: "Cloudflare Turnstile", category: "Security", icon: "\u{1F6E1}\uFE0F", checks: [{ script: /challenges\.cloudflare\.com\/turnstile/i }, { global: "turnstile" }] },
        { name: "Sentry", category: "Error monitoring", icon: "\u{1F6A8}", checks: [{ script: /browser\.sentry-cdn\.com|js\.sentry-cdn\.com/i }, { global: "Sentry.SDK_VERSION", version: "Sentry.SDK_VERSION" }, { global: "__SENTRY__" }] },
        { name: "Bugsnag", category: "Error monitoring", icon: "\u{1F41E}", checks: [{ script: /d2wy8f7a9ursnm\.cloudfront\.net|bugsnag/i }, { global: "Bugsnag" }] },
        { name: "OneTrust", category: "Cookie compliance", icon: "\u{1F36A}", checks: [{ script: /cdn\.cookielaw\.org|optanon/i }, { global: "OneTrust" }] },
        { name: "Cookiebot", category: "Cookie compliance", icon: "\u{1F36A}", checks: [{ script: /consent\.cookiebot\.com/i }, { global: "Cookiebot" }] },
        { name: "YouTube embed", category: "Video", icon: "\u25B6\uFE0F", checks: [{ dom: "iframe[src*='youtube.com/embed'], iframe[src*='youtube-nocookie.com/embed']" }] },
        { name: "Vimeo embed", category: "Video", icon: "\u25B6\uFE0F", checks: [{ dom: "iframe[src*='player.vimeo.com']" }] }
      ];
    }
  });

  // src/features/tech-stack.js
  function probeGlobals(paths) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => {
        if (!done) {
          done = true;
          resolve(v || {});
        }
      };
      setTimeout(() => finish({}), PROBE_TIMEOUT);
      try {
        chrome.runtime.sendMessage({ action: "probePageGlobals", paths }, (res) => {
          if (chrome.runtime.lastError || !res || typeof res.globals !== "object" || !res.globals) return finish({});
          const clean = {};
          for (const [k, v] of Object.entries(res.globals)) {
            if (paths.includes(k) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) clean[k] = String(v).slice(0, 64);
          }
          finish(clean);
        });
      } catch (e) {
        finish({});
      }
    });
  }
  function cssVarPrefixes(prefixes) {
    const found = /* @__PURE__ */ new Set();
    let budget = 2e4;
    const visit = (rules) => {
      for (let i = 0; i < rules.length && budget > 0 && found.size < prefixes.length; i++) {
        budget--;
        const r = rules[i];
        const style = r.style;
        if (style && typeof style.length === "number") {
          for (let j = 0; j < style.length; j++) {
            const p = style[j];
            if (typeof p !== "string" || !p.startsWith("--")) continue;
            for (const pre of prefixes) if (p.startsWith(pre)) found.add(pre);
          }
        }
        let inner = null;
        try {
          inner = r.cssRules;
        } catch (e) {
          inner = null;
        }
        if (inner && inner.length) visit(inner);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      let rules = null;
      try {
        rules = sheet.cssRules;
      } catch (e) {
        continue;
      }
      try {
        if (rules) visit(rules);
      } catch (e) {
      }
    }
    return found;
  }
  function detectTechnologies(globals = {}) {
    const scripts = Array.from(document.scripts).map((s) => s.src).filter(Boolean);
    const links = Array.from(document.querySelectorAll("link[href]")).map((l) => l.href);
    const generator = (document.querySelector('meta[name="generator"]')?.content || "").trim();
    const cssPrefixes = [];
    for (const s of SIGNATURES) for (const c of s.checks) if (c.cssVar) cssPrefixes.push(c.cssVar);
    const vars = cssVarPrefixes(cssPrefixes);
    const has = (sel) => {
      try {
        return document.querySelector(sel);
      } catch (e) {
        return null;
      }
    };
    const results = [];
    for (const sig of SIGNATURES) {
      const signals = [];
      let version = "";
      const takeVersion = (v) => {
        if (!version && v && /\d/.test(v)) version = String(v).slice(0, 32);
      };
      for (const c of sig.checks) {
        if (c.script || c.link) {
          const list = c.script ? scripts : links;
          const rx = c.script || c.link;
          for (const u of list) {
            const m = rx.exec(u);
            if (m) {
              signals.push(c.script ? "script URL" : "stylesheet URL");
              takeVersion(m[1]);
              break;
            }
          }
        } else if (c.meta) {
          if (!generator) continue;
          const m = c.meta.exec(generator);
          if (m) {
            signals.push("generator meta");
            takeVersion(m[1]);
          }
        } else if (c.dom) {
          const el = has(c.dom);
          if (!el) continue;
          if (c.classRe && !Array.from(document.querySelectorAll(c.dom)).slice(0, 200).some((e) => Array.from(e.classList).some((k) => c.classRe.test(k)))) continue;
          signals.push("DOM marker");
          if (c.attr) takeVersion(el.getAttribute(c.attr));
        } else if (c.global) {
          const gv = globals[c.global];
          if (gv === void 0 || gv === "false" || gv === "0" || gv === "") continue;
          signals.push(c.global.startsWith("@") ? "runtime marker" : "JS global");
          if (c.version && globals[c.version] !== void 0) takeVersion(globals[c.version]);
        } else if (c.cssVar) {
          if (vars.has(c.cssVar)) signals.push("CSS variables");
        }
      }
      const unique = Array.from(new Set(signals));
      if (!unique.length || unique.length < (sig.minSignals || 1)) continue;
      results.push({
        name: sig.name,
        category: sig.category,
        icon: sig.icon || "\u{1F539}",
        version,
        signals: unique,
        confidence: signals.length >= 2 || version ? "confirmed" : "likely"
      });
    }
    const byName = new Map(results.map((r) => [r.name, r]));
    for (let i = 0; i < results.length; i++) {
      const sig = SIGNATURES.find((s) => s.name === results[i].name);
      for (const impliedName of sig && sig.implies || []) {
        const signal = `implied by ${results[i].name}`;
        const existing = byName.get(impliedName);
        if (existing) {
          if (!existing.signals.includes(signal)) existing.signals.push(signal);
          existing.confidence = "confirmed";
          continue;
        }
        const target = SIGNATURES.find((s) => s.name === impliedName);
        if (!target) continue;
        const r = { name: target.name, category: target.category, icon: target.icon || "\u{1F539}", version: "", signals: [signal], confidence: results[i].confidence };
        byName.set(r.name, r);
        results.push(r);
      }
    }
    return { results, generator };
  }
  function setupTechStack() {
    const render = (data, probing) => {
      const { results, generator } = data;
      const byCat = /* @__PURE__ */ new Map();
      for (const r of results) {
        if (!byCat.has(r.category)) byCat.set(r.category, []);
        byCat.get(r.category).push(r);
      }
      const cats = Array.from(byCat.keys()).sort();
      let html = `
      <div class="sdp-row" style="justify-content:space-between; margin-bottom:12px;">
        <div style="font-size: 11px; color:var(--text-secondary);">Identified web technologies (${results.length})</div>
        <button type="button" class="hud-btn" id="ts-copy-list" ${results.length ? "" : "disabled"}>Copy as list</button>
      </div>
      <div id="ts-probe-status" class="sdp-muted" style="margin-bottom:8px;">${probing ? "Reading page scripts\u2026" : ""}</div>`;
      for (const cat of cats) {
        html += `<div style="margin-bottom:12px;" data-category="${escapeHTML(cat)}">
        <div class="sdp-muted" style="text-transform:uppercase; font-weight:700; margin-bottom:6px;">${escapeHTML(cat)}</div>
        <div style="display:flex; flex-direction:column; gap:6px;">`;
        for (const t of byCat.get(cat)) {
          html += `
          <div class="audit-card audit-success" style="margin-bottom:0; padding:9px 10px;" data-tech="${escapeHTML(t.name)}">
            <div class="audit-card-title" style="margin-bottom:3px;">
              <span>${escapeHTML(t.icon)}</span>
              <span style="flex:1;">${escapeHTML(t.name)}${t.version ? ` <span class="sdp-badge sdp-mono ts-version">${escapeHTML(t.version)}</span>` : ""}</span>
              <span class="sdp-badge ${t.confidence === "confirmed" ? "pass" : "warn"}" title="${escapeHTML(t.signals.join(", "))}">${t.confidence}</span>
            </div>
            <div class="audit-card-desc" style="font-size:10px;">Signals: ${escapeHTML(t.signals.join(", "))}</div>
          </div>`;
        }
        html += `</div></div>`;
      }
      if (!results.length) {
        html += `<div style="font-size:12px; color:var(--text-secondary); text-align:center; padding:20px;">No known technology signatures detected.</div>`;
      }
      if (generator) {
        html += `
        <div class="audit-card" style="margin-top:12px;">
          <div class="audit-card-title">\u2699\uFE0F Generator meta tag</div>
          <div class="audit-card-desc" style="font-family:monospace;">${escapeHTML(generator)}</div>
        </div>`;
      }
      html += `<div class="sdp-muted" style="margin-top:8px;">"Confirmed" means two or more independent signals or a detected version; "likely" means one signal.</div>`;
      openDrawer("Tech Stack", "Frameworks, libraries and services on this page", html, (slot) => {
        const btn = slot.querySelector("#ts-copy-list");
        if (btn) btn.onclick = () => {
          const text = cats.map((c) => `${c}:
${byCat.get(c).map((t) => `- ${t.name}${t.version ? " " + t.version : ""} (${t.confidence})`).join("\n")}`).join("\n\n");
          copyText(`Tech stack for ${location.hostname || location.href}

${text}`, showToast, "Copied technology list");
        };
      });
    };
    const first = detectTechnologies({});
    render(first, true);
    probeGlobals(globalPaths()).then((globals) => {
      if (state.activeTool !== "tech-stack") return;
      let data = first;
      try {
        if (Object.keys(globals).length) data = detectTechnologies(globals);
      } catch (e) {
        data = first;
      }
      render(data, false);
    });
  }
  var PROBE_TIMEOUT;
  var init_tech_stack = __esm({
    "src/features/tech-stack.js"() {
      init_state();
      init_drawer();
      init_toast();
      init_utils();
      init_tech_signatures();
      PROBE_TIMEOUT = 1500;
    }
  });

  // src/features/seo-meta.js
  function setupSeoMeta() {
    const hasTitle = !!document.title;
    const rawTitle = document.title || "No Title Tag Detected";
    const rawDesc = document.querySelector('meta[name="description"]')?.content || "No Meta Description Tag Found";
    const rawCanonical = document.querySelector('link[rel="canonical"]')?.href || window.location.href;
    const robotsTag = document.querySelector('meta[name="robots"]')?.content || "";
    const rawRobots = robotsTag || "index, follow";
    const title = escapeHTML(rawTitle);
    const desc = escapeHTML(rawDesc);
    const canonical = escapeHTML(rawCanonical);
    const robots = escapeHTML(rawRobots);
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6"));
    const h1Count = headings.filter((h) => h.tagName.toLowerCase() === "h1").length;
    let hOutlineHTML = `<div style="max-height: 200px; overflow-y:auto; padding:6px; background:rgba(0,0,0,0.2); border-radius:6px; font-family:monospace; font-size:11px;">`;
    headings.forEach((h) => {
      const pad = (parseInt(h.tagName.charAt(1)) - 1) * 8;
      const headingText = escapeHTML(h.innerText.trim() || "(empty)");
      hOutlineHTML += `
        <div style="padding-left: ${pad}px; margin-bottom: 4px; border-left:1px solid rgba(255,255,255,0.05);">
          <span style="color:var(--accent-purple); font-weight:700; margin-right:4px;">${h.tagName}</span>
          <span style="color:var(--text-primary);">${headingText}</span>
        </div>
      `;
    });
    hOutlineHTML += `</div>`;
    const metaVal = (sel) => (document.querySelector(sel)?.getAttribute("content") || "").trim();
    const resolveUrl = (v) => {
      try {
        return v ? new URL(v, document.baseURI).href : "";
      } catch (e) {
        return v;
      }
    };
    const social = [
      ["og:title", metaVal('meta[property="og:title"]')],
      ["og:description", metaVal('meta[property="og:description"]')],
      ["og:image", resolveUrl(metaVal('meta[property="og:image"]'))],
      ["og:url", resolveUrl(metaVal('meta[property="og:url"]'))],
      ["og:type", metaVal('meta[property="og:type"]')],
      ["og:site_name", metaVal('meta[property="og:site_name"]')],
      ["twitter:card", metaVal('meta[name="twitter:card"], meta[property="twitter:card"]')],
      ["twitter:title", metaVal('meta[name="twitter:title"], meta[property="twitter:title"]')],
      ["twitter:description", metaVal('meta[name="twitter:description"], meta[property="twitter:description"]')],
      ["twitter:image", resolveUrl(metaVal('meta[name="twitter:image"], meta[property="twitter:image"]'))]
    ];
    const socialFound = social.filter(([, v]) => v);
    const missingCore = ["og:title", "og:description", "og:image"].filter((k) => !social.find(([n, v]) => n === k && v));
    const socialHTML = `
      <div class="audit-card ${missingCore.length ? "audit-warning" : "audit-success"}">
        <div class="audit-card-title">\u{1F517} Open Graph &amp; Twitter Cards (${socialFound.length} tags)</div>
        <div class="audit-card-desc" style="margin-top:4px;">
          ${missingCore.length ? `Missing: ${missingCore.map(escapeHTML).join(", ")}. Shared links will show a generic preview.` : "Core social preview tags are present."}
        </div>
        ${socialFound.length ? `<div style="margin-top:8px; font-family:monospace; font-size:10px; display:flex; flex-direction:column; gap:4px; word-break:break-all;">
          ${socialFound.map(([n, v]) => `<div><span style="color:var(--accent-purple);">${escapeHTML(n)}</span>: ${escapeHTML(v)}</div>`).join("")}
        </div>` : ""}
      </div>
    `;
    const noindex = /noindex|none/i.test(rawRobots);
    const robotsHTML = `
      <div class="audit-card ${noindex ? "audit-warning" : "audit-success"}">
        <div class="audit-card-title">\u{1F916} Robots</div>
        <div class="audit-card-desc" style="margin-top:4px; font-family:monospace;">${robots}${robotsTag ? "" : " (no robots meta tag; this is the default)"}</div>
        ${noindex ? `<div class="audit-card-desc" style="margin-top:4px;">Search engines are asked not to index this page.</div>` : ""}
      </div>
    `;
    const canonicalTag = document.querySelector('link[rel="canonical"]');
    const canonicalHTML = `
      <div class="audit-card ${canonicalTag ? "audit-success" : "audit-warning"}">
        <div class="audit-card-title">\u{1F9ED} Canonical URL</div>
        <div class="audit-card-desc" style="margin-top:4px; font-family:monospace; word-break:break-all;">${canonicalTag ? canonical : "No canonical link tag (search engines will pick one)."}</div>
      </div>
    `;
    const htmlLang = document.documentElement.getAttribute("lang") || "";
    const seoHTML = `
      <div style="font-size:11px; color:var(--text-secondary); margin-bottom:14px;">Webpage SEO diagnostics audit:</div>
      
      <!-- Title Card -->
      <div class="audit-card ${hasTitle && rawTitle.length <= 60 ? "audit-success" : "audit-warning"}">
        <div class="audit-card-title">\u{1F4DD} Page Title (${hasTitle ? rawTitle.length : 0} chars)</div>
        <div class="audit-card-desc" style="font-weight:600; color:var(--text-primary); margin-top:4px;">${title}</div>
      </div>

      <!-- Description Card -->
      <div class="audit-card ${rawDesc.startsWith("No") ? "audit-warning" : "audit-success"}">
        <div class="audit-card-title">\u{1F3F7}\uFE0F Meta Description (${rawDesc.length} chars)</div>
        <div class="audit-card-desc" style="margin-top:4px;">${desc}</div>
      </div>

      <!-- Link visual mock preview -->
      <div style="margin-bottom:16px;">
        <span style="font-size:11px; color:var(--text-secondary);">Google Search Preview:</span>
        <div class="seo-preview-box">
          <div class="seo-preview-url">${canonical}</div>
          <h3 class="seo-preview-title">${title}</h3>
          <p class="seo-preview-desc">${rawDesc.length > 150 ? desc.slice(0, 147) + "..." : desc}</p>
        </div>
      </div>

      <!-- Headings Count Warnings -->
      <div class="audit-card ${h1Count === 1 ? "audit-success" : "audit-warning"}">
        <div class="audit-card-title">\u{1F4D0} Heading Hierarchy</div>
        <div class="audit-card-desc" style="margin-top:4px;">
          Detected <b>${h1Count}</b> H1 tag(s). ${h1Count === 0 ? "Warning: Page needs exactly one H1 tag!" : h1Count > 1 ? "Warning: Page has multiple H1 tags." : "Heading configuration is healthy."}
        </div>
        <div style="margin-top:8px;">Outline Tree:</div>
        ${hOutlineHTML}
      </div>

      ${canonicalHTML}
      ${robotsHTML}
      ${socialHTML}

      <div class="audit-card ${htmlLang ? "audit-success" : "audit-warning"}">
        <div class="audit-card-title">\u{1F310} Document language</div>
        <div class="audit-card-desc" style="margin-top:4px;">${htmlLang ? `&lt;html lang="${escapeHTML(htmlLang)}"&gt;` : "Missing lang attribute on &lt;html&gt;."}</div>
      </div>
    `;
    openDrawer("SEO Meta", "SEO tags diagnostics", seoHTML);
  }
  var init_seo_meta = __esm({
    "src/features/seo-meta.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
    }
  });

  // src/features/a11y-audit.js
  function isHidden(el) {
    if (!el || isHUDElement(el)) return true;
    if (el.closest("[hidden], [aria-hidden='true']")) return true;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return true;
    if (cs.display === "contents") return false;
    const r = el.getBoundingClientRect();
    return r.width === 0 && r.height === 0;
  }
  function accessibleName(el) {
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
  function contrastScan(signal, onProgress) {
    const items = [];
    const root = document.body || document.documentElement;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => n.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    });
    const seen = /* @__PURE__ */ new Set();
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
        const large = size >= 24 || bold && size >= 18.66;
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
  function runChecks() {
    const visible = (sel) => Array.from(document.querySelectorAll(sel)).filter((el) => !isHidden(el));
    const checks = [];
    const images = visible("img");
    const missingAlt = images.filter((img) => !img.hasAttribute("alt") && !/^(presentation|none)$/.test(img.getAttribute("role") || ""));
    checks.push({
      id: "img-alt",
      icon: "\u{1F5BC}\uFE0F",
      title: "Images without alt text",
      desc: `Found ${missingAlt.length} image(s) lacking an alt attribute. Use alt="" for purely decorative images.`,
      items: missingAlt.map((el) => ({ el, severity: "error", message: `No alt \xB7 ${fileOf(el)}` }))
    });
    const buttons = visible("button, [role='button'], input[type='button'], input[type='submit'], input[type='reset'], input[type='image']");
    const unnamedButtons = buttons.filter((b) => !accessibleName(b));
    checks.push({
      id: "button-name",
      icon: "\u{1F39B}\uFE0F",
      title: "Buttons without an accessible name",
      desc: `Found ${unnamedButtons.length} button(s) lacking text or aria-labels, so screen readers announce just "button".`,
      items: unnamedButtons.map((el) => ({ el, severity: "error", message: "Button has no text, aria-label, aria-labelledby or title" }))
    });
    const links = visible("a[href]");
    const emptyLinks = links.filter((a) => !accessibleName(a) && a.getAttribute("role") !== "button");
    checks.push({
      id: "link-name",
      icon: "\u{1F517}",
      title: "Empty links",
      desc: `Found ${emptyLinks.length} link(s) with an href but no accessible name.`,
      items: emptyLinks.map((el) => ({ el, severity: "error", message: `Link has no name \xB7 ${(el.getAttribute("href") || "").slice(0, 60)}` }))
    });
    const inputs = visible("input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']):not([type='image']), select, textarea");
    const unlabeled = inputs.filter((i) => !hasLabel(i));
    checks.push({
      id: "label",
      icon: "\u270D\uFE0F",
      title: "Form controls without a label",
      desc: `Found ${unlabeled.length} input field(s) without a matching label or ARIA label. A placeholder is not a label.`,
      items: unlabeled.map((el) => ({ el, severity: "error", message: `Unlabelled ${el.tagName.toLowerCase()}${el.placeholder ? ` (placeholder "${el.placeholder.slice(0, 30)}")` : ""}` }))
    });
    const headings = visible("h1, h2, h3, h4, h5, h6, [role='heading'][aria-level]");
    const level = (h) => /^H[1-6]$/.test(h.tagName) ? +h.tagName[1] : parseInt(h.getAttribute("aria-level"), 10) || 2;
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
    checks.push({ id: "headings", icon: "\u{1F4D1}", title: "Heading structure", desc: `${headings.length} headings, ${h1s.length} h1.`, items: headingItems });
    const lang = (document.documentElement.getAttribute("lang") || "").trim();
    checks.push({
      id: "lang",
      icon: "\u{1F310}",
      title: "Page language",
      desc: lang ? `html lang="${lang}"` : "The <html> element has no lang attribute.",
      items: lang ? [] : [{ el: document.documentElement, severity: "error", message: "Missing html[lang]" }]
    });
    const ids = /* @__PURE__ */ new Map();
    for (const el of document.querySelectorAll("[id]")) {
      if (isHUDElement(el)) continue;
      const id = el.id;
      if (!id) continue;
      if (!ids.has(id)) ids.set(id, []);
      ids.get(id).push(el);
    }
    const dupItems = [];
    for (const [id, els] of ids) if (els.length > 1) els.slice(1).forEach((el) => dupItems.push({ el, severity: "warning", message: `Duplicate id "${id}" (${els.length}\xD7)` }));
    checks.push({ id: "duplicate-id", icon: "\u{1F194}", title: "Duplicate ids", desc: "Duplicate ids break label and aria references.", items: dupItems });
    const posTab = visible("[tabindex]").filter((el) => parseInt(el.getAttribute("tabindex"), 10) > 0);
    checks.push({
      id: "tabindex",
      icon: "\u21E5",
      title: "Positive tabindex",
      desc: "tabindex above 0 changes the natural keyboard order.",
      items: posTab.map((el) => ({ el, severity: "warning", message: `tabindex="${el.getAttribute("tabindex")}"` }))
    });
    const frames = visible("iframe").filter((f) => !(f.getAttribute("title") || "").trim() && !(f.getAttribute("aria-label") || "").trim());
    checks.push({
      id: "frame-title",
      icon: "\u{1FA9F}",
      title: "Iframes without a title",
      desc: "Frames need a title that describes their content.",
      items: frames.map((el) => ({ el, severity: "error", message: "iframe has no title" }))
    });
    const hasMain = !!document.querySelector("main, [role='main']");
    checks.push({
      id: "main",
      icon: "\u{1F9ED}",
      title: "Main landmark",
      desc: hasMain ? "A main landmark is present." : "No <main> or role=main landmark.",
      items: hasMain ? [] : [{ el: document.body || document.documentElement, severity: "warning", message: "Page has no main landmark" }]
    });
    const vp = document.querySelector("meta[name='viewport']");
    const vpItems = [];
    if (vp) {
      const content = (vp.getAttribute("content") || "").toLowerCase();
      if (/user-scalable\s*=\s*(no|0)/.test(content)) vpItems.push({ el: vp, severity: "error", message: "user-scalable=no blocks zooming" });
      const m = /maximum-scale\s*=\s*([\d.]+)/.exec(content);
      if (m && parseFloat(m[1]) < 2) vpItems.push({ el: vp, severity: "error", message: `maximum-scale=${m[1]} limits zooming` });
    }
    checks.push({ id: "viewport", icon: "\u{1F50D}", title: "Zoom allowed", desc: "The viewport must allow zooming to at least 200%.", items: vpItems });
    return checks;
  }
  function fileOf(img) {
    const src = img.getAttribute("src") || "";
    if (src.startsWith("data:")) return "inline data: image";
    return src.split("/").pop().split("?")[0] || "image";
  }
  function setupA11yAudit() {
    const abort = new AbortController();
    let badgesOn = false;
    let checks = runChecks();
    let contrast = null;
    const flat = [];
    registerCleanup(() => {
      abort.abort();
      hideOutlines();
    });
    const sevBadge = (sev) => `<span class="sdp-badge ${sev === "error" ? "fail" : "warn"}">${sev === "review" ? "review" : sev}</span>`;
    const sectionHTML = (c, startIdx) => {
      const errors = c.items.filter((i) => i.severity === "error").length;
      const shown = c.items.slice(0, MAX_ITEMS);
      const status = c.items.length === 0 ? '<span class="sdp-badge pass">\u2713 pass</span>' : `<span class="sdp-badge ${errors ? "fail" : "warn"}">${c.items.length}</span>`;
      return `
      <details class="sdp-section" data-check="${c.id}" ${c.items.length && c.id !== "contrast-review" ? "open" : ""}>
        <summary><span>${c.icon}</span><span style="flex:1;">${escapeHTML(c.title)}</span>${status}</summary>
        <div class="sdp-section-body">
          <div class="audit-card-desc" style="margin-bottom:6px;">${escapeHTML(c.desc)}</div>
          ${shown.map((item, i) => `
            <div class="sdp-list-row a11y-item" data-idx="${startIdx + i}" tabindex="0" role="button" title="Click to scroll to this element">
              <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                <span class="sdp-badge" style="margin-right:4px;">${startIdx + i + 1}</span><span class="sdp-mono">${escapeHTML(formatElementSelector(item.el))}</span>
                <span style="color:var(--text-secondary);"> \xB7 ${escapeHTML(item.message)}</span>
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
          id: "contrast",
          icon: "\u{1F313}",
          title: "Color contrast (WCAG AA)",
          desc: `Found ${fails.length} text element(s) below the minimum contrast ratio (4.5:1, or 3:1 for large text). ${contrast.checked} text elements checked.`,
          items: fails
        });
        list.splice(1, 0, {
          id: "contrast-review",
          icon: "\u{1F441}\uFE0F",
          title: "Contrast: needs manual review",
          desc: "Text over a background image or gradient cannot be checked automatically.",
          items: review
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
      if (!badgesOn) {
        hideOutlines();
        return;
      }
      showOutlines(flat.map((it, i) => ({ el: it.el, label: i + 1, color: it.severity === "error" ? "#e11d48" : "#ca8a04" })), { numbered: true });
    };
    const render = () => {
      const list = allChecks();
      flat.length = 0;
      let errors = 0, warnings = 0, passes = 0;
      let body = "";
      for (const c of list) {
        if (!c.items.length) passes++;
        for (const it of c.items) {
          if (it.severity === "error") errors++;
          else warnings++;
        }
        body += sectionHTML(c, flat.length);
        flat.push(...c.items.slice(0, MAX_ITEMS));
      }
      const html = `
      <div class="audit-card ${errors === 0 ? "audit-success" : "audit-warning"}">
        <div class="audit-card-title">\u267F Audit Status</div>
        <div class="audit-card-desc">
          Found <b>${errors + warnings}</b> accessibility issues on this webpage.
        </div>
        <div class="sdp-row" style="margin-top:8px;" id="a11y-score">
          <span class="sdp-badge fail">${errors} errors</span>
          <span class="sdp-badge warn">${warnings} warnings</span>
          <span class="sdp-badge pass">${passes} checks passed</span>
        </div>
        <div id="a11y-progress" class="sdp-muted" style="margin-top:6px;">${contrast ? "" : "Checking colour contrast\u2026"}</div>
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
        slot.querySelector("#a11y-show-all").onchange = (e) => {
          badgesOn = e.target.checked;
          drawBadges();
        };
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
          row.onkeydown = (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              locate();
            }
          };
        });
        drawBadges();
      });
    };
    let raf = 0;
    const onScroll = () => {
      if (!badgesOn || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        drawBadges();
      });
    };
    trackListener(document, "scroll", onScroll, true);
    trackListener(window, "resize", onScroll);
    render();
    contrastScan(abort.signal, (n) => {
      const p = state.shadowRoot && state.shadowRoot.getElementById("a11y-progress");
      if (p) p.textContent = `Checking colour contrast\u2026 ${n} text elements`;
    }).then((res) => {
      if (abort.signal.aborted || state.activeTool !== "a11y-audit" || !res) return;
      contrast = res;
      render();
    });
  }
  var MAX_ITEMS, textOf;
  var init_a11y_audit = __esm({
    "src/features/a11y-audit.js"() {
      init_state();
      init_drawer();
      init_toast();
      init_highlight();
      init_multi_outline();
      init_tool_manager();
      init_utils();
      MAX_ITEMS = 200;
      textOf = (el) => el ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() : "";
    }
  });

  // src/core/tool-manager.js
  function toolName(tool) {
    return TOOL_NAMES[tool] || String(tool || "").replace(/-/g, " ");
  }
  function activateTool(tool) {
    const setup = KNOWN_TOOLS[tool];
    if (!setup) return;
    deactivateCurrentTool({ quiet: true });
    if (!ensureHUD()) return;
    state.activeTool = tool;
    updateSidebarActiveBtn();
    closeDrawer();
    try {
      setup();
    } catch (err) {
      reportToolFailure(tool, err);
      return;
    }
    if (!QUIET_TOOLS.has(tool)) showToast(`${toolName(tool)} on`);
  }
  function reportToolFailure(tool, err) {
    try {
      console.warn(`[Pagewright] ${toolName(tool)} failed to start:`, err);
    } catch (e) {
    }
    deactivateCurrentTool({ quiet: true });
    const msg = err && err.message ? String(err.message).slice(0, 200) : "Unknown error";
    const box = document.createElement("div");
    box.className = "audit-card audit-warning";
    const title = document.createElement("div");
    title.className = "audit-card-title";
    title.textContent = `${toolName(tool)} couldn't run on this page`;
    const desc = document.createElement("div");
    desc.className = "audit-card-desc";
    desc.textContent = `Something on this page stopped the tool from starting. Reload the page and try again. Details: ${msg}`;
    box.append(title, desc);
    openDrawer(toolName(tool), "Tool error", box.outerHTML);
    showToast(`${toolName(tool)} couldn't run on this page`, "error");
  }
  function registerCleanup(fn) {
    state.toolCleanups.push(fn);
  }
  function deactivateCurrentTool({ quiet = false } = {}) {
    if (!state.activeTool) return;
    cleanupListeners();
    const cleanups = state.toolCleanups.splice(0);
    for (const fn of cleanups.reverse()) {
      try {
        fn();
      } catch (e) {
      }
    }
    hideHighlight();
    hideOutlines();
    closeDrawer();
    if (state.rulerCanvas) state.rulerCanvas.style.display = "none";
    if (state.customStyleElement && state.customStyleElement.parentNode) {
      state.customStyleElement.parentNode.removeChild(state.customStyleElement);
    }
    state.customStyleElement = null;
    state.selectedElementForCss = null;
    state.selectedElementForMove = null;
    if (state.shadowRoot) {
      const settingsModal = state.shadowRoot.getElementById("settings-modal-overlay");
      if (settingsModal) settingsModal.style.display = "none";
      const rvOverlay = state.shadowRoot.getElementById("responsive-viewer-overlay");
      if (rvOverlay) rvOverlay.style.display = "none";
    }
    if (!quiet && !QUIET_TOOLS.has(state.activeTool)) showToast(`${toolName(state.activeTool)} off`, "off");
    state.activeTool = null;
    updateSidebarActiveBtn();
  }
  function markKeyHandled(e) {
    handledKeyEvents.add(e);
  }
  function closeCommandPalette() {
    if (!state.shadowRoot) return false;
    const backdrops = state.shadowRoot.querySelectorAll(".cmd-backdrop");
    backdrops.forEach((b) => b.remove());
    if (backdrops.length && state.paletteReturnFocus && state.paletteReturnFocus.isConnected) {
      try {
        state.paletteReturnFocus.focus({ preventScroll: true });
      } catch (e) {
      }
    }
    state.paletteReturnFocus = null;
    return backdrops.length > 0;
  }
  function handleGlobalKeydown(e) {
    if (e.key !== "Escape" || handledKeyEvents.has(e)) return;
    if (!state.hostEl || !state.shadowRoot) return;
    if (state.eyeDropperOpen) return;
    if (closeCommandPalette()) {
      e.preventDefault();
      return;
    }
    if (state.activeTool) {
      e.preventDefault();
      deactivateCurrentTool();
    } else if (state.drawerEl && state.drawerEl.classList.contains("visible")) {
      closeDrawer();
    }
  }
  function trackListener(target, event, callback, useCapture = false) {
    target.addEventListener(event, callback, useCapture);
    state.activeListeners.push({ target, event, callback, useCapture });
  }
  function cleanupListeners() {
    state.activeListeners.forEach(({ target, event, callback, useCapture }) => {
      target.removeEventListener(event, callback, useCapture);
    });
    state.activeListeners = [];
  }
  function openCommandPalette() {
    if (!ensureHUD()) return;
    const existing = state.shadowRoot.querySelector(".cmd-backdrop");
    if (existing) {
      const inp = existing.querySelector("#cmd-search-input");
      if (inp) inp.focus();
      return;
    }
    const active = document.activeElement;
    state.paletteReturnFocus = active && active !== state.hostEl ? active : null;
    const backdrop = document.createElement("div");
    backdrop.className = "cmd-backdrop";
    backdrop.innerHTML = `
    <div class="cmd-box" role="dialog" aria-modal="true" aria-label="Command palette">
      <input type="text" class="cmd-input" id="cmd-search-input" placeholder="Type a tool command (e.g. Ruler, Tech Stack, CSS)..."
        role="combobox" aria-expanded="true" aria-controls="cmd-list-slot" aria-autocomplete="list" autocomplete="off" spellcheck="false">
      <div class="cmd-list" id="cmd-list-slot" role="listbox" aria-label="Tools"></div>
    </div>
  `;
    state.shadowRoot.appendChild(backdrop);
    const input = backdrop.querySelector("#cmd-search-input");
    const listSlot = backdrop.querySelector("#cmd-list-slot");
    let activeIndex = 0;
    let filtered = [...PALETTE_COMMANDS];
    function drawCommands() {
      listSlot.innerHTML = "";
      if (!filtered.length) {
        const empty = document.createElement("div");
        empty.style.cssText = "padding:16px; text-align:center; font-size:12px; color:var(--text-secondary);";
        empty.textContent = "No commands matching query";
        listSlot.appendChild(empty);
        input.removeAttribute("aria-activedescendant");
        return;
      }
      filtered.forEach((cmd, idx) => {
        const item = document.createElement("div");
        item.className = `cmd-item ${idx === activeIndex ? "active" : ""}`;
        item.id = `cmd-opt-${cmd.id}`;
        item.dataset.id = cmd.id;
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", idx === activeIndex ? "true" : "false");
        const label = document.createElement("span");
        label.textContent = cmd.label;
        const cat = document.createElement("span");
        cat.className = "cmd-shortcut";
        cat.textContent = cmd.category;
        item.append(label, cat);
        listSlot.appendChild(item);
      });
      input.setAttribute("aria-activedescendant", `cmd-opt-${filtered[activeIndex].id}`);
      const activeEl = listSlot.children[activeIndex];
      if (activeEl && activeEl.scrollIntoView) activeEl.scrollIntoView({ block: "nearest" });
    }
    function close() {
      closeCommandPalette();
    }
    function triggerActiveCommand() {
      const activeCmd = filtered[activeIndex];
      if (activeCmd) {
        state.paletteReturnFocus = null;
        close();
        activateTool(activeCmd.id);
      }
    }
    input.oninput = (e) => {
      const q = e.target.value.toLowerCase().trim();
      filtered = PALETTE_COMMANDS.filter((cmd) => cmd.label.toLowerCase().includes(q) || cmd.category.toLowerCase().includes(q) || cmd.id.includes(q) || cmd.keywords.includes(q));
      activeIndex = 0;
      drawCommands();
    };
    input.onkeydown = (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (filtered.length) activeIndex = (activeIndex + 1) % filtered.length;
        drawCommands();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (filtered.length) activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
        drawCommands();
      } else if (e.key === "Enter") {
        e.preventDefault();
        triggerActiveCommand();
      } else if (e.key === "Escape") {
        e.preventDefault();
        markKeyHandled(e);
        close();
      } else if (e.key === "Tab") {
        e.preventDefault();
      }
    };
    listSlot.onclick = (e) => {
      const item = e.target.closest(".cmd-item");
      if (item) {
        const id = item.getAttribute("data-id");
        activeIndex = filtered.findIndex((cmd) => cmd.id === id);
        triggerActiveCommand();
      }
    };
    backdrop.onclick = (e) => {
      if (e.target === backdrop) close();
    };
    drawCommands();
    input.focus();
  }
  var KNOWN_TOOLS, TOOL_NAMES, QUIET_TOOLS, handledKeyEvents, PALETTE_COMMANDS;
  var init_tool_manager = __esm({
    "src/core/tool-manager.js"() {
      init_state();
      init_hud();
      init_highlight();
      init_multi_outline();
      init_drawer();
      init_toast();
      init_css_inspector();
      init_live_text_editor();
      init_fonts_changer();
      init_list_fonts();
      init_color_picker();
      init_color_palette();
      init_extract_images();
      init_move_element();
      init_delete_element();
      init_export_element();
      init_page_ruler();
      init_page_outliner();
      init_image_replacer();
      init_take_screenshot();
      init_responsive_viewer();
      init_settings();
      init_tech_stack();
      init_seo_meta();
      init_a11y_audit();
      KNOWN_TOOLS = {
        "css-inspector": setupCSSInspector,
        "live-text-editor": setupLiveTextEditor,
        "fonts-changer": setupFontsChanger,
        "list-fonts": setupListFonts,
        "color-picker": setupColorPicker,
        "color-palette": setupColorPalette,
        "move-element": setupMoveElement,
        "delete-element": setupDeleteElement,
        "export-element": setupExportElement,
        "extract-images": setupExtractImages,
        "page-ruler": setupPageRuler,
        "page-outliner": setupPageOutliner,
        "image-replacer": setupImageReplacer,
        "take-screenshot": setupTakeScreenshot,
        "responsive-viewer": setupResponsiveViewer,
        "tech-stack": setupTechStack,
        "seo-meta": setupSeoMeta,
        "a11y-audit": setupA11yAudit,
        "settings": setupSettings
      };
      TOOL_NAMES = {
        "css-inspector": "CSS Inspector",
        "live-text-editor": "Text Editor",
        "fonts-changer": "Font Changer",
        "list-fonts": "List Fonts",
        "color-picker": "Color Picker",
        "color-palette": "Color Palette",
        "move-element": "Move Element",
        "delete-element": "Delete Element",
        "export-element": "Export Element",
        "extract-images": "Extract Images",
        "page-ruler": "Page Ruler",
        "page-outliner": "Page Outliner",
        "image-replacer": "Image Swap",
        "take-screenshot": "Screenshot",
        "responsive-viewer": "Responsive Viewer",
        "tech-stack": "Tech Stack",
        "seo-meta": "SEO Meta",
        "a11y-audit": "A11y Audit",
        "settings": "Settings"
      };
      QUIET_TOOLS = /* @__PURE__ */ new Set(["settings", "responsive-viewer"]);
      handledKeyEvents = /* @__PURE__ */ new WeakSet();
      PALETTE_COMMANDS = [
        { id: "css-inspector", icon: "\u{1F50D}", category: "Inspect", keywords: "styles computed" },
        { id: "live-text-editor", icon: "\u{1F4DD}", category: "Inspect", keywords: "copy content edit" },
        { id: "fonts-changer", icon: "\u{1F524}", category: "Design", keywords: "typography google fonts" },
        { id: "list-fonts", icon: "\u{1F4CB}", category: "Design", keywords: "typography fonts list" },
        { id: "color-picker", icon: "\u{1F3A8}", category: "Design", keywords: "eyedropper colour" },
        { id: "color-palette", icon: "\u{1F308}", category: "Design", keywords: "colours contrast" },
        { id: "move-element", icon: "\u{1F5B1}\uFE0F", category: "Design", keywords: "drag" },
        { id: "delete-element", icon: "\u{1F5D1}\uFE0F", category: "Inspect", keywords: "remove hide" },
        { id: "export-element", icon: "\u{1F4E4}", category: "Capture", keywords: "html codepen" },
        { id: "extract-images", icon: "\u{1F5BC}\uFE0F", category: "Capture", keywords: "download media" },
        { id: "page-ruler", icon: "\u{1F4CF}", category: "Diagnostics", keywords: "measure distance" },
        { id: "page-outliner", icon: "\u{1F532}", category: "Diagnostics", keywords: "outline layout boxes" },
        { id: "image-replacer", icon: "\u{1F504}", category: "Design", keywords: "replace image" },
        { id: "take-screenshot", icon: "\u{1F4F8}", category: "Capture", keywords: "capture full page" },
        { id: "responsive-viewer", icon: "\u{1F4F1}", category: "Diagnostics", keywords: "devices mobile" },
        { id: "tech-stack", icon: "\u{1F4BB}", category: "Diagnostics", keywords: "detector frameworks" },
        { id: "seo-meta", icon: "\u{1F3F7}\uFE0F", category: "Diagnostics", keywords: "meta tags open graph" },
        { id: "a11y-audit", icon: "\u267F", category: "Diagnostics", keywords: "accessibility wcag contrast" },
        { id: "settings", icon: "\u2699\uFE0F", category: "General", keywords: "preferences options" }
      ].map((cmd) => ({ ...cmd, label: `${cmd.icon} ${toolName(cmd.id)}` }));
    }
  });

  // src/features/dashboard.js
  function openDashboardDrawer() {
    const welcomeHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px;">\u26A1 Welcome</div>
        <p style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
          Your web developer toolbox is ready. Inspect designs, edit copy, view typography, query technology stacks, and execute visual audits directly on the webpage.
        </p>
      </div>
      <div class="audit-card audit-success" style="margin-top:12px;">
        <div style="font-size: 12px; font-weight: 700; color:#4ade80; margin-bottom: 4px;">\u2705 Every tool included</div>
        <p style="font-size: 11px; color: var(--text-secondary); line-height: 1.4; margin: 0;">
          Every tool is free to use \u2014 no account or license required.
        </p>
      </div>
      <div style="margin-top: 16px;">
        <span style="font-size: 11px; color: var(--text-secondary); display: block; margin-bottom: 8px; font-weight:700;">Quick Instructions:</span>
        <p style="font-size: 11px; line-height: 1.5; color: var(--text-secondary); margin: 0;">
          \u2022 Click any tool on the sidebar to open its panel.
          <br>\u2022 <b>Ctrl+Shift+E</b> (Cmd+Shift+E on Mac) opens or hides this sidebar on any page.
          <br>\u2022 <b>Alt+Shift+K</b> opens the Command Palette from anywhere; <b>Ctrl/Cmd+Shift+P</b> works too while the sidebar is showing.
          <br>\u2022 Press <b>Esc</b> to turn off the active tool.
          <br>\u2022 Switch the dock side (left / right) with the dock button, or make the sidebar show on every page in Settings.
        </p>
      </div>
    `;
    openDrawer("Dashboard", "Developer toolbar overview", welcomeHTML);
  }
  var init_dashboard = __esm({
    "src/features/dashboard.js"() {
      init_state();
      init_drawer();
      init_hud();
      init_toast();
      init_highlight();
      init_tool_manager();
      init_utils();
    }
  });

  // src/ui/hud.js
  var hud_exports = {};
  __export(hud_exports, {
    applyDrawerPositionClass: () => applyDrawerPositionClass,
    destroyHUD: () => destroyHUD,
    ensureHUD: () => ensureHUD,
    loadPersistentSettings: () => loadPersistentSettings,
    setSidebarPosition: () => setSidebarPosition,
    setSidebarVisible: () => setSidebarVisible,
    setupSidebarEvents: () => setupSidebarEvents,
    toggleSidebarVisibility: () => toggleSidebarVisibility,
    updateSidebarActiveBtn: () => updateSidebarActiveBtn
  });
  function ensureHUD({ collapsed = false } = {}) {
    if (state.hostEl) return true;
    const root = document.documentElement;
    if (!root || !(root instanceof HTMLElement)) return false;
    state.hostEl = document.createElement("div");
    state.hostEl.id = "super-webdev-hud-host";
    state.hostEl.style.position = "fixed";
    state.hostEl.style.top = "0";
    state.hostEl.style.left = "0";
    state.hostEl.style.width = "0";
    state.hostEl.style.height = "0";
    state.hostEl.style.zIndex = "2147483647";
    root.appendChild(state.hostEl);
    state.shadowRoot = state.hostEl.attachShadow({ mode: "open" });
    const svgFilters = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svgFilters.style.display = "none";
    svgFilters.innerHTML = `
      <defs>
        <!-- Strong refraction filter (Scale: 22) -->
        <filter id="sdpv2-liquid-refract" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.018" numOctaves="2" seed="7" result="noise" />
          <feGaussianBlur in="noise" stdDeviation="1.4" result="blurNoise" />
          <feDisplacementMap in="SourceGraphic" in2="blurNoise" scale="22" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        
        <!-- Soft refraction filter (Scale: 9) -->
        <filter id="sdpv2-liquid-refract-soft" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.02 0.025" numOctaves="2" seed="3" result="noise" />
          <feGaussianBlur in="noise" stdDeviation="1" result="blurNoise" />
          <feDisplacementMap in="SourceGraphic" in2="blurNoise" scale="9" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    `;
    state.shadowRoot.appendChild(svgFilters);
    const style = document.createElement("style");
    style.textContent = `
      :host {
        font-family: 'Outfit', system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #f7f7fa;
        --bg-main: #0c0c0e;
        --border-color: rgba(255, 255, 255, 0.1);
        --text-primary: #f7f7fa;
        --text-secondary: #9a9aa3;
        --accent-purple: #b8a3fc;
        --accent-indigo: #6366f1;
        --accent-gradient: linear-gradient(135deg, #b8a3fc, #6366f1);
        --accent-emerald: #6ee7a8;
        --accent-rose: #f472b6;
        
        --glass-tint: #1212189e;
        --glass-tint-strong: #1c1c24c7;
        --drawer-bg: #17171deb;
        --glass-sheen: linear-gradient(160deg, #ffffff38 0%, #ffffff0a 38%, #fff0 60%, #ffffff0f 100%);
        --glass-edge: 1px solid #ffffff24;
        --glass-spec-top: inset 0 1px 0 #ffffff52;
        --glass-spec-bot: inset 0 -1px 0 #00000038;
        --glass-spec-ring: inset 0 0 0 1px #ffffff0f;
        --glass-blur: 28px;
        --glass-blur-sm: 16px;
        --glass-saturate: 180%;
        --glass-brightness: .85;
        --glass-shadow-sm: 0 2px 8px rgba(0,0,0,0.18), 0 8px 24px -8px rgba(0,0,0,0.35);
        --glass-shadow-md: 0 4px 14px rgba(0,0,0,0.22), 0 16px 40px -12px rgba(0,0,0,0.45);
        --glass-shadow-lg: 0 8px 22px rgba(0,0,0,0.28), 0 32px 80px -20px rgba(0,0,0,0.55);
        
        --sidebar-w: 56px;
        --panel-w: 320px;
        --t: .18s cubic-bezier(.32, .72, 0, 1);
        --t-spr: .32s cubic-bezier(.34, 1.56, .64, 1);
        --t-glide: .42s cubic-bezier(.22, 1, .36, 1);
      }

      /* Custom Webkit scrollbar for panels */
      .custom-scroll::-webkit-scrollbar {
        width: 5px;
        height: 5px;
      }
      .custom-scroll::-webkit-scrollbar-track {
        background: transparent;
      }
      .custom-scroll::-webkit-scrollbar-thumb {
        background: #27272a;
        border-radius: 4px;
      }
      .custom-scroll::-webkit-scrollbar-thumb:hover {
        background: #3f3f46;
      }

      /* 1. Sidebar Panel Layout */
      .sidebar-panel {
        position: fixed;
        width: var(--sidebar-w);
        max-height: calc(100vh - 32px);
        z-index: 2147483647;
        color: var(--text-primary);
        background: var(--glass-tint);
        -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate)) brightness(var(--glass-brightness));
        backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate)) brightness(var(--glass-brightness));
        border-radius: 28px;
        border: var(--glass-edge);
        box-shadow: var(--glass-spec-top), var(--glass-spec-bot), var(--glass-spec-ring), var(--glass-shadow-md);
        transition: opacity var(--t-glide), transform var(--t-spr), box-shadow var(--t);
        isolation: isolate;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        padding: 8px 6px;
      }

      .sidebar-panel:before {
        content: "";
        border-radius: inherit;
        background: var(--glass-sheen);
        pointer-events: none;
        mix-blend-mode: overlay;
        opacity: .85;
        z-index: 0;
        filter: url(#sdpv2-liquid-refract-soft);
        position: absolute;
        inset: 0;
      }

      .sidebar-panel:after {
        content: "";
        border-radius: inherit;
        pointer-events: none;
        z-index: 0;
        background: radial-gradient(120% 60% at 50% -10%, #ffffff40, #0000 60%);
        position: absolute;
        inset: 0;
      }

      .sidebar-panel > * {
        z-index: 1;
        position: relative;
      }

      /* Position variants */
      .sidebar-right {
        top: 50%;
        right: 16px;
        transform: translateY(-50%);
      }

      .sidebar-right.sidebar-hidden {
        transform: translate(25px, -50%) scale(.94);
        opacity: 0;
        pointer-events: none;
      }

      .sidebar-left {
        top: 50%;
        left: 16px;
        transform: translateY(-50%);
      }

      .sidebar-left.sidebar-hidden {
        transform: translate(-25px, -50%) scale(.94);
        opacity: 0;
        pointer-events: none;
      }

      /* Pinned Scrollable Middle section. When the tools do not all fit, the
         list shows a thin scrollbar, fades the clipped edge and offers
         chevron buttons, so it is obvious that more tools exist. */
      .sidebar-scroll-wrap {
        flex: auto;
        min-height: 0;
        width: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
      }

      .sidebar-pinned {
        flex-direction: column;
        flex: auto;
        gap: 4px;
        min-width: 0;
        min-height: 0;
        display: flex;
        overflow: hidden auto;
        overscroll-behavior: contain;
        /* Snap whole buttons into view so the first visible icon is never
           half-hidden under the header when the list scrolls. */
        scroll-snap-type: y mandatory;
        scroll-padding-block: 4px;
        padding-block: 4px;
        width: 100%;
        align-items: center;
      }

      .sidebar-pinned > .sidebar-btn {
        scroll-snap-align: start;
      }

      /* Fade only the edge that hides more tools. */
      .sidebar-pinned.fade-top {
        -webkit-mask-image: linear-gradient(#0000 0, #000 22px, #000 100%);
        mask-image: linear-gradient(#0000 0, #000 22px, #000 100%);
      }
      .sidebar-pinned.fade-bottom {
        -webkit-mask-image: linear-gradient(#000 0, #000 calc(100% - 22px), #0000 100%);
        mask-image: linear-gradient(#000 0, #000 calc(100% - 22px), #0000 100%);
      }
      .sidebar-pinned.fade-top.fade-bottom {
        -webkit-mask-image: linear-gradient(#0000 0, #000 22px, #000 calc(100% - 22px), #0000 100%);
        mask-image: linear-gradient(#0000 0, #000 22px, #000 calc(100% - 22px), #0000 100%);
      }

      /* Thin, always-visible scroll indicator while the list overflows. A
         drawn rail rather than the native scrollbar, which some setups hide
         (overlay scrollbars, --hide-scrollbars) and which would eat into the
         narrow sidebar. */
      .sidebar-pinned { scrollbar-width: none; }
      .sidebar-pinned::-webkit-scrollbar { display: none; }
      .sidebar-scroll-rail {
        display: none;
        position: absolute;
        right: 0;
        width: 3px;
        border-radius: 3px;
        background: rgba(255, 255, 255, 0.10);
        pointer-events: none;
      }
      .sidebar-scroll-wrap.overflowing .sidebar-scroll-rail { display: block; }
      .sidebar-scroll-thumb {
        position: absolute;
        left: 0;
        width: 100%;
        border-radius: 3px;
        background: rgba(255, 255, 255, 0.55);
      }

      .sidebar-scroll-btn {
        display: none;
        flex-shrink: 0;
        width: 36px;
        height: 16px;
        padding: 0;
        border: none;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.08);
        color: var(--text-primary);
        cursor: pointer;
        align-items: center;
        justify-content: center;
        transition: background var(--t), opacity var(--t);
      }
      .sidebar-scroll-btn:hover { background: rgba(255, 255, 255, 0.18); }
      .sidebar-scroll-wrap.overflowing .sidebar-scroll-btn { display: flex; }
      .sidebar-scroll-btn[disabled] { opacity: 0.25; cursor: default; }
      .sidebar-scroll-btn[disabled]:hover { background: rgba(255, 255, 255, 0.08); }
      .sidebar-scroll-up { margin-bottom: 2px; }
      .sidebar-scroll-down { margin-top: 2px; }

      /* Short windows: tighter buttons so more tools fit without scrolling.
         (Selectors are qualified with .sidebar-panel so they win over the
         base .sidebar-btn rule declared further down.) */
      @media (max-height: 900px) {
        .sidebar-panel.sidebar-panel { gap: 2px; padding: 6px 5px; }
        .sidebar-panel .sidebar-pinned { gap: 2px; }
        .sidebar-panel .sidebar-btn { width: 36px; height: 36px; }
        .sidebar-panel .sidebar-divider { margin: 2px 0; }
      }
      @media (max-height: 720px) {
        .sidebar-panel.sidebar-panel { padding: 5px 4px; border-radius: 24px; }
        .sidebar-panel .sidebar-pinned { gap: 1px; }
        .sidebar-panel .sidebar-btn { width: 32px; height: 32px; }
        .sidebar-panel .sidebar-divider { margin: 1px 0; }
      }

      /* Sidebar Buttons styling with liquid hover */
      .sidebar-btn {
        border: none;
        border-radius: 9999px;
        width: 42px;
        height: 42px;
        color: var(--text-secondary);
        background: transparent;
        cursor: pointer;
        transition: color var(--t), transform var(--t-spr), background var(--t);
        flex-shrink: 0;
        justify-content: center;
        align-items: center;
        display: flex;
        position: relative;
      }

      .sidebar-btn:before {
        content: "";
        border-radius: inherit;
        box-shadow: none;
        transition: background var(--t), box-shadow var(--t-spr), transform var(--t-spr);
        pointer-events: none;
        z-index: 0;
        background: transparent;
        position: absolute;
        inset: 4px;
      }

      .sidebar-btn > * {
        z-index: 1;
        position: relative;
      }

      .sidebar-btn:hover {
        color: var(--text-primary);
        transform: scale(1.08);
      }

      .sidebar-btn:hover:before {
        background: var(--glass-tint-strong);
        box-shadow: var(--glass-spec-top), var(--glass-spec-bot), inset 0 0 0 1px rgba(255,255,255,0.18);
      }

      .sidebar-btn.active-tool {
        color: var(--accent-purple);
      }

      .sidebar-btn.active-tool:before {
        background: radial-gradient(120% 80% at 50% 0%, var(--accent-indigo), rgba(99, 102, 241, 0.2) 70%);
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.2);
      }

      .sidebar-divider {
        background: linear-gradient(90deg, #0000, rgba(255,255,255,0.12) 30% 70%, #0000);
        height: 1px;
        width: calc(100% - 12px);
        margin: 4px 0;
        flex-shrink: 0;
      }

      /* Hover Tooltips sliding */
      .sidebar-tip {
        background: var(--glass-tint-strong);
        -webkit-backdrop-filter: blur(var(--glass-blur-sm)) saturate(var(--glass-saturate)) brightness(var(--glass-brightness));
        backdrop-filter: blur(var(--glass-blur-sm)) saturate(var(--glass-saturate)) brightness(var(--glass-brightness));
        color: var(--text-primary);
        border-radius: 12px;
        border: var(--glass-edge);
        box-shadow: var(--glass-spec-top), var(--glass-spec-bot), var(--glass-shadow-sm);
        white-space: nowrap;
        pointer-events: none;
        opacity: 0;
        transition: opacity var(--t), transform var(--t-spr);
        padding: 6px 12px;
        font-size: 11px;
        font-weight: 600;
        position: absolute;
        top: 50%;
      }

      .sidebar-right .sidebar-tip {
        right: calc(100% + 14px);
        transform: translateY(-50%) translate(6px);
      }

      .sidebar-right .sidebar-btn:hover .sidebar-tip {
        opacity: 1;
        transform: translateY(-50%) translate(0);
      }

      .sidebar-left .sidebar-tip {
        left: calc(100% + 14px);
        transform: translateY(-50%) translate(-6px);
      }

      .sidebar-left .sidebar-btn:hover .sidebar-tip {
        opacity: 1;
        transform: translateY(-50%) translate(0);
      }

      /* 2. Floating Reopen Edge Tab */
      .reopen-tab {
        position: fixed;
        z-index: 2147483647;
        color: var(--text-secondary);
        background: var(--glass-tint);
        -webkit-backdrop-filter: blur(var(--glass-blur-sm)) saturate(var(--glass-saturate)) brightness(var(--glass-brightness));
        backdrop-filter: blur(var(--glass-blur-sm)) saturate(var(--glass-saturate)) brightness(var(--glass-brightness));
        border: var(--glass-edge);
        box-shadow: var(--glass-spec-top), var(--glass-spec-bot), var(--glass-shadow-sm);
        cursor: pointer;
        transition: all var(--t-spr);
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 48px;
      }

      .reopen-tab:before {
        content: "";
        border-radius: inherit;
        background: var(--glass-sheen);
        pointer-events: none;
        mix-blend-mode: overlay;
        opacity: .85;
        z-index: 0;
        filter: url(#sdpv2-liquid-refract-soft);
        position: absolute;
        inset: 0;
      }

      .reopen-tab-right {
        right: 0;
        top: 50%;
        transform: translateY(-50%);
        border-radius: 12px 0 0 12px;
        border-right: none;
      }

      .reopen-tab-right:hover {
        width: 32px;
        color: var(--text-primary);
      }

      .reopen-tab-left {
        left: 0;
        top: 50%;
        transform: translateY(-50%);
        border-radius: 0 12px 12px 0;
        border-left: none;
      }

      .reopen-tab-left:hover {
        width: 32px;
        color: var(--text-primary);
      }

      /* 3. Panel Drawer Container */
      .drawer-panel {
        /* Help text must stay readable over light pages too: a near-opaque
           panel and a lighter secondary text colour keep WCAG AA contrast
           (>= 4.5:1) whatever is behind the glass. */
        --text-secondary: #b9b9c4;
        position: fixed;
        width: var(--panel-w);
        height: calc(100vh - 32px);
        background: var(--drawer-bg);
        -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate)) brightness(var(--glass-brightness));
        backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate)) brightness(var(--glass-brightness));
        border: var(--glass-edge);
        box-shadow: var(--glass-spec-top), var(--glass-spec-bot), var(--glass-shadow-lg);
        border-radius: 20px;
        transition: all var(--t-glide);
        z-index: 2147483646;
        display: flex;
        flex-direction: column;
        opacity: 0;
        pointer-events: none;
      }

      .drawer-panel:before {
        content: "";
        border-radius: inherit;
        background: var(--glass-sheen);
        pointer-events: none;
        mix-blend-mode: overlay;
        opacity: .85;
        z-index: 0;
        filter: url(#sdpv2-liquid-refract-soft);
        position: absolute;
        inset: 0;
      }

      .drawer-panel > * {
        z-index: 1;
        position: relative;
      }

      /* Drawer positioning \u2014 drawer is sibling of sidebar, not child, so use standalone classes */
      .drawer-panel.visible {
        opacity: 1 !important;
        pointer-events: auto !important;
      }

      .drawer-panel-right {
        top: 16px;
        right: calc(var(--sidebar-w) + 26px);
        transform: translateX(15px);
      }

      .drawer-panel-right.visible {
        transform: translateX(0) !important;
      }

      .drawer-panel-left {
        top: 16px;
        left: calc(var(--sidebar-w) + 26px);
        transform: translateX(-15px);
      }

      .drawer-panel-left.visible {
        transform: translateX(0) !important;
      }

      .drawer-header {
        padding: 18px 20px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .drawer-title {
        font-size: 16px;
        font-weight: 700;
        background: var(--accent-gradient);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        margin: 0;
      }

      .drawer-subtitle {
        font-size: 12px;
        color: var(--text-secondary);
        margin-top: 4px;
      }

      .drawer-close {
        background: none;
        border: none;
        color: var(--text-secondary);
        font-size: 20px;
        cursor: pointer;
        padding: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .drawer-close:hover {
        color: var(--text-primary);
      }

      .drawer-content {
        flex: 1;
        padding: 20px;
        overflow-y: auto;
      }

      /* Help and hint text in tool panels: at least 12px. Several tools write
         it with inline styles, so match those too. */
      .drawer-content .sdp-muted,
      .drawer-content p[style*="--text-secondary"],
      .drawer-content [style*="var(--text-secondary)"]:is([style*="font-size: 9"], [style*="font-size:9"], [style*="font-size: 10"], [style*="font-size:10"], [style*="font-size: 11px"], [style*="font-size:11px"]) {
        font-size: 12px !important;
        line-height: 1.45;
      }

      /* Highlight Overlays */
      .highlight-overlay {
        position: fixed;
        border: 1px solid #ff4a4a; /* default red/pink */
        background-color: rgba(255, 74, 74, 0.05);
        pointer-events: none;
        z-index: 2147483640;
        display: none;
        border-radius: 4px;
        box-shadow: 0 0 8px rgba(255, 74, 74, 0.2);
        transition: border-color 0.1s, background-color 0.1s;
      }

      .highlight-guide-vl, .highlight-guide-vr, .highlight-guide-ht, .highlight-guide-hb {
        display: none;
        position: absolute;
        pointer-events: none;
      }

      .highlight-overlay.show-guides .highlight-guide-vl {
        display: block;
        top: -10000px;
        bottom: -10000px;
        left: -1px;
        width: 1px;
        border-left: 1.5px dashed rgba(239, 68, 68, 0.55);
      }

      .highlight-overlay.show-guides .highlight-guide-vr {
        display: block;
        top: -10000px;
        bottom: -10000px;
        right: -1px;
        width: 1px;
        border-left: 1.5px dashed rgba(239, 68, 68, 0.55);
      }

      .highlight-overlay.show-guides .highlight-guide-ht {
        display: block;
        left: -10000px;
        right: -10000px;
        top: -1px;
        height: 1px;
        border-top: 1.5px dashed rgba(239, 68, 68, 0.55);
      }

      .highlight-overlay.show-guides .highlight-guide-hb {
        display: block;
        left: -10000px;
        right: -10000px;
        bottom: -1px;
        height: 1px;
        border-top: 1.5px dashed rgba(239, 68, 68, 0.55);
      }

      .highlight-label {
        position: fixed;
        background-color: var(--accent-purple);
        color: #0c0c0e;
        padding: 2px 6px;
        font-size: 10px;
        font-weight: 700;
        border-radius: 3px;
        pointer-events: none;
        z-index: 2147483641;
        display: none;
        white-space: nowrap;
        box-shadow: 0 2px 4px rgba(0,0,0,0.3);
      }

      /* CSS Inspector Hover Tooltip Card */
      .inspector-tooltip-card {
        position: fixed;
        display: none;
        z-index: 2147483645;
        width: 290px;
        background: rgba(11, 15, 25, 0.96);
        -webkit-backdrop-filter: blur(14px) saturate(140%);
        backdrop-filter: blur(14px) saturate(140%);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 12px;
        box-shadow: 0 12px 36px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.06);
        color: #f7f7fa;
        font-family: 'Outfit', system-ui, -apple-system, sans-serif;
        overflow: hidden;
        pointer-events: none;
        font-size: 11px;
      }

      .tooltip-hierarchy {
        background: rgba(0, 0, 0, 0.25);
        padding: 8px 12px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.05);
        font-family: monospace;
        font-size: 10px;
        color: rgba(255, 255, 255, 0.45);
        line-height: 1.4;
        word-break: break-all;
      }

      .tooltip-hierarchy-active {
        color: #4ade80; /* active green */
        font-weight: bold;
      }

      .tooltip-meta {
        padding: 8px 12px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.05);
      }

      .tooltip-tag {
        font-size: 13px;
        font-weight: 700;
        color: #4ade80;
        font-family: monospace;
        margin-bottom: 4px;
      }

      .tooltip-meta-row {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 10.5px;
        color: rgba(255, 255, 255, 0.65);
        margin-top: 3px;
      }

      .tooltip-meta-row svg {
        color: rgba(255, 255, 255, 0.4);
      }

      .tooltip-css-block {
        padding: 8px 12px;
        border-bottom: 1px solid rgba(255, 255, 255, 0.05);
        font-family: monospace;
        font-size: 11px;
        max-height: 180px;
        overflow-y: auto;
        line-height: 1.45;
        scrollbar-width: none; /* Hide scrollbars for tooltips */
      }

      .tooltip-css-block::-webkit-scrollbar {
        display: none;
      }

      .css-p-row {
        display: flex;
        flex-wrap: wrap;
        padding: 2px 0;
      }

      .css-p-name {
        color: #38bdf8; /* light blue */
        margin-right: 4px;
      }

      .css-p-value {
        color: #f7f7fa;
        display: flex;
        align-items: center;
      }

      .css-p-swatch {
        display: inline-block;
        width: 10px;
        height: 10px;
        border-radius: 2px;
        border: 1px solid rgba(255, 255, 255, 0.25);
        margin-right: 5px;
        box-shadow: 0 0 1px rgba(0,0,0,0.5);
      }

      .tooltip-footer {
        padding: 6px 12px;
        font-size: 9px;
        color: rgba(255, 255, 255, 0.35);
        background: rgba(0, 0, 0, 0.1);
      }

      .ruler-canvas {
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        pointer-events: none;
        z-index: 2147483639;
        display: none;
      }

      /* Command Palette Styles */
      .cmd-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.6);
        backdrop-filter: blur(4px);
        z-index: 2147483647;
        display: flex;
        align-items: flex-start;
        justify-content: center;
        padding-top: 15vh;
        animation: fadeIn 0.15s ease-out;
      }

      .cmd-box {
        width: 480px;
        background: rgba(15, 15, 20, 0.95);
        backdrop-filter: blur(16px);
        border: 1px solid rgba(255, 255, 255, 0.08);
        box-shadow: 0 20px 40px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.05);
        border-radius: 16px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        animation: slideDown 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      }

      .cmd-input {
        width: 100%;
        background: transparent;
        border: none;
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
        padding: 16px;
        color: #fff;
        font-size: 14px;
        outline: none;
        font-family: inherit;
        box-sizing: border-box;
      }

      .cmd-list {
        max-height: 280px;
        overflow-y: auto;
        padding: 8px;
      }

      .cmd-item {
        padding: 10px 12px;
        border-radius: 8px;
        font-size: 13px;
        cursor: pointer;
        display: flex;
        justify-content: space-between;
        align-items: center;
        color: var(--text-secondary);
        transition: all var(--t);
      }

      .cmd-item.active {
        background: rgba(184, 163, 252, 0.15);
        color: #f7f7fa;
      }

      .cmd-shortcut {
        font-size: 10px;
        font-family: monospace;
        background: rgba(255, 255, 255, 0.05);
        padding: 2px 6px;
        border-radius: 4px;
        border: 1px solid rgba(255, 255, 255, 0.03);
        color: var(--text-secondary);
      }

      @keyframes fadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }

      @keyframes slideDown {
        from { transform: translateY(-10px); }
        to { transform: translateY(0); }
      }

      /* Toast Notify */
      .hud-toast {
        position: fixed;
        top: 24px;
        left: 50%;
        transform: translateX(-50%) translateY(-20px);
        background: rgba(15, 23, 42, 0.9);
        border: 1px solid var(--accent-purple);
        box-shadow: var(--glass-shadow-md);
        padding: 10px 20px;
        border-radius: 12px;
        color: #f7f7fa;
        font-size: 12px;
        font-weight: 600;
        z-index: 2147483647;
        opacity: 0;
        transition: all 0.3s ease;
        pointer-events: none;
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .hud-toast-icon {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--accent-emerald, #34d399);
        flex-shrink: 0;
      }
      .hud-toast[data-kind="off"] .hud-toast-icon { background: #94a3b8; }
      .hud-toast[data-kind="error"] { border-color: var(--accent-rose, #fb7185); }
      .hud-toast[data-kind="error"] .hud-toast-icon { background: var(--accent-rose, #fb7185); }

      .hud-toast.visible {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }

      /* Audit Cards & Elements */
      .audit-card {
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 10px;
        padding: 12px;
        margin-bottom: 12px;
      }
      
      .audit-card-title {
        font-size: 12px;
        font-weight: 700;
        color: var(--text-primary);
        margin-bottom: 6px;
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .audit-card-desc {
        font-size: 12px;
        color: var(--text-secondary);
        line-height: 1.4;
      }

      .audit-warning {
        border-left: 3px solid var(--accent-rose);
        background: rgba(244, 114, 182, 0.05);
      }

      .audit-success {
        border-left: 3px solid var(--accent-emerald);
        background: rgba(110, 231, 168, 0.05);
      }

      /* Box Model specs */
      .box-model-container {
        display: flex;
        justify-content: center;
        margin-top: 10px;
        font-family: monospace;
        font-size: 9px;
      }

      .box-model-layer {
        border: 1px dashed rgba(255, 255, 255, 0.2);
        padding: 12px;
        display: flex;
        flex-direction: column;
        align-items: center;
        position: relative;
        background: rgba(255,255,255,0.01);
      }

      .box-model-label {
        position: absolute;
        top: 2px;
        left: 4px;
        color: var(--text-secondary);
        font-size: 8px;
        text-transform: uppercase;
      }

      .box-model-margin { background: rgba(249, 115, 22, 0.05); border-color: rgba(249, 115, 22, 0.3); }
      .box-model-border { background: rgba(234, 179, 8, 0.05); border-color: rgba(234, 179, 8, 0.3); }
      .box-model-padding { background: rgba(110, 231, 168, 0.05); border-color: rgba(110, 231, 168, 0.3); }
      .box-model-content { background: rgba(184, 163, 252, 0.1); border-color: rgba(184, 163, 252, 0.4); padding: 8px 16px; font-weight: 700; color: #f7f7fa; }

      .inspector-tabs {
        display: flex;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        margin-bottom: 16px;
      }

      .inspector-tab {
        flex: 1;
        background: none;
        border: none;
        color: var(--text-secondary);
        padding: 8px 0;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        text-align: center;
        border-bottom: 2px solid transparent;
        font-family: inherit;
      }

      .inspector-tab.active {
        color: var(--text-primary);
        border-bottom-color: var(--accent-purple);
      }

      .css-property-row {
        display: flex;
        justify-content: space-between;
        padding: 6px 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.03);
        font-size: 11px;
        font-family: monospace;
      }

      .css-property-name {
        color: var(--accent-purple);
      }

      .css-property-value {
        color: var(--accent-emerald);
        text-align: right;
        max-width: 60%;
        word-break: break-all;
      }

      .css-editor-textarea {
        width: 100%;
        height: 150px;
        background: rgba(0, 0, 0, 0.3);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 6px;
        color: #f7f7fa;
        font-family: monospace;
        font-size: 12px;
        padding: 10px;
        resize: vertical;
        box-sizing: border-box;
      }

      /* ==========================================
       * INTERACTIVE CSS EDITOR DRAWER PANELS
       * ========================================== */
      .inspector-drawer-container {
        display: flex;
        flex-direction: column;
        height: 100%;
        color: #f7f7fa;
      }

      .inspector-meta-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 8px 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      }

      .inspector-meta-tag {
        font-size: 15px;
        font-weight: 700;
        color: #4ade80; /* Tag color green/purple */
        font-family: monospace;
      }

      .inspector-meta-right {
        display: flex;
        align-items: center;
        gap: 8px;
        color: rgba(255, 255, 255, 0.4);
        font-size: 11px;
      }

      .inspector-meta-btn {
        background: none;
        border: none;
        color: inherit;
        cursor: pointer;
        padding: 2px;
        display: flex;
        align-items: center;
        transition: color 0.15s;
      }

      .inspector-meta-btn:hover {
        color: #f7f7fa;
      }

      .inspector-selector-bar {
        width: 100%;
        background: rgba(0, 0, 0, 0.25);
        border: 1px solid rgba(255, 255, 255, 0.05);
        border-radius: 6px;
        color: rgba(255, 255, 255, 0.85);
        font-family: monospace;
        font-size: 11px;
        padding: 8px 12px;
        margin: 10px 0 14px 0;
        box-sizing: border-box;
        outline: none;
      }

      /* Row of 9 filter tabs */
      .inspector-filter-tabs {
        display: flex;
        justify-content: space-between;
        background: rgba(255, 255, 255, 0.02);
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 8px;
        padding: 3px;
        margin-bottom: 14px;
        gap: 2px;
      }

      .inspector-filter-btn {
        background: none;
        border: none;
        color: rgba(255, 255, 255, 0.45);
        border-radius: 5px;
        width: 30px;
        height: 30px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 12.5px;
        cursor: pointer;
        transition: all 0.15s;
      }

      .inspector-filter-btn:hover {
        color: #f7f7fa;
        background: rgba(255, 255, 255, 0.04);
      }

      .inspector-filter-btn.active {
        color: #b8a3fc;
        background: rgba(184, 163, 252, 0.15);
      }

      /* Properties rows */
      .inspector-properties-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-height: 240px;
        overflow-y: auto;
        padding-right: 4px;
        margin-bottom: 12px;
      }

      .inspector-prop-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .inspector-prop-left {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: 1;
        min-width: 0;
      }

      .prop-eye-toggle {
        background: none;
        border: none;
        color: rgba(255, 255, 255, 0.2);
        cursor: pointer;
        padding: 0;
        display: flex;
        align-items: center;
        font-size: 11px;
        transition: color 0.15s;
      }

      .prop-eye-toggle.active {
        color: rgba(255, 255, 255, 0.55);
      }

      .prop-eye-toggle:hover {
        color: #f7f7fa;
      }

      .prop-label-name {
        font-family: monospace;
        font-size: 11px;
        color: rgba(255, 255, 255, 0.5);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .inspector-prop-right {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: 1.5;
        justify-content: flex-end;
      }

      .prop-input-wrap {
        display: flex;
        align-items: center;
        background: rgba(0, 0, 0, 0.25);
        border: 1px solid rgba(255, 255, 255, 0.07);
        border-radius: 5px;
        padding: 3px 6px;
        width: 100%;
        max-width: 160px;
        box-sizing: border-box;
      }

      .prop-input-wrap input[type="text"] {
        background: none;
        border: none;
        color: #f7f7fa;
        font-family: monospace;
        font-size: 11px;
        width: 100%;
        outline: none;
      }

      .prop-input-wrap select {
        background: transparent;
        border: none;
        color: #f7f7fa;
        font-family: monospace;
        font-size: 11px;
        width: 100%;
        outline: none;
        cursor: pointer;
      }

      .prop-input-wrap select option {
        background: #121218;
        color: #f7f7fa;
      }

      /* Custom range slider */
      .prop-slider-wrap {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        max-width: 160px;
      }

      .prop-slider {
        -webkit-appearance: none;
        width: 65px;
        height: 3px;
        border-radius: 1.5px;
        background: rgba(255, 255, 255, 0.12);
        outline: none;
      }

      .prop-slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: #b8a3fc;
        cursor: pointer;
        transition: transform 0.1s;
      }

      .prop-slider::-webkit-slider-thumb:hover {
        transform: scale(1.3);
      }

      .prop-slider-num-box {
        background: rgba(0, 0, 0, 0.25);
        border: 1px solid rgba(255, 255, 255, 0.07);
        border-radius: 4px;
        color: #f7f7fa;
        font-family: monospace;
        font-size: 10px;
        width: 25px;
        text-align: center;
        padding: 2px 0;
        outline: none;
      }

      .prop-slider-unit {
        font-size: 10px;
        color: rgba(255, 255, 255, 0.35);
        font-family: monospace;
      }

      .prop-color-picker-swatch {
        width: 10px;
        height: 10px;
        border-radius: 2px;
        border: 1px solid rgba(255, 255, 255, 0.25);
        margin-right: 4px;
        flex-shrink: 0;
      }

      .add-prop-btn {
        background: none;
        border: none;
        color: #b8a3fc;
        font-size: 11px;
        cursor: pointer;
        padding: 4px 0;
        display: flex;
        align-items: center;
        gap: 4px;
        font-weight: 600;
        margin-top: 2px;
      }

      .add-prop-btn:hover {
        text-decoration: underline;
      }

      /* Raw CSS block pane */
      .inspector-css-pane {
        margin-top: 14px;
        border-top: 1px solid rgba(255, 255, 255, 0.06);
        padding-top: 10px;
        display: flex;
        flex-direction: column;
        flex: 1;
        min-height: 140px;
      }

      .inspector-css-pane-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 6px;
      }

      .inspector-css-pane-title {
        font-size: 10.5px;
        font-family: monospace;
        color: rgba(255, 255, 255, 0.4);
        text-transform: uppercase;
      }

      .inspector-css-pane-actions {
        display: flex;
        gap: 6px;
      }

      .inspector-css-btn {
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.05);
        border-radius: 5px;
        color: rgba(255, 255, 255, 0.65);
        font-family: inherit;
        font-size: 9.5px;
        padding: 2px 6px;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 3px;
        transition: all 0.15s;
      }

      .inspector-css-btn:hover {
        color: #f7f7fa;
        background: rgba(255, 255, 255, 0.07);
      }

      .inspector-css-code-box {
        background: rgba(0, 0, 0, 0.35);
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 6px;
        padding: 10px;
        font-family: monospace;
        font-size: 11px;
        line-height: 1.45;
        overflow-y: auto;
        flex: 1;
        white-space: pre-wrap;
        color: #f7f7fa;
      }

      .inspector-css-code-box .css-p-swatch {
        display: inline-block;
        width: 10px;
        height: 10px;
        border-radius: 2px;
        border: 1px solid rgba(255, 255, 255, 0.25);
        margin-right: 5px;
        vertical-align: middle;
        box-shadow: 0 0 1px rgba(0,0,0,0.5);
      }

      /* Inspector Footer */
      .inspector-drawer-footer {
        display: flex;
        align-items: center;
        gap: 12px;
        padding-top: 8px;
        border-top: 1px solid rgba(255, 255, 255, 0.06);
        margin-top: 10px;
      }

      .inspector-footer-key {
        font-size: 9px;
        font-family: monospace;
        background: rgba(255, 255, 255, 0.04);
        padding: 1px 5px;
        border-radius: 3px;
        border: 1px solid rgba(255, 255, 255, 0.03);
        color: rgba(255, 255, 255, 0.35);
      }

      /* Swatches & grid elements */
      .fonts-grid, .color-swatches-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 10px;
      }

      .font-card {
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.05);
        border-radius: 8px;
        padding: 12px;
        cursor: pointer;
        transition: all 0.2s ease;
      }

      .font-card:hover {
        background: rgba(255, 255, 255, 0.08);
        border-color: rgba(184, 163, 252, 0.3);
      }

      .font-card-name {
        font-size: 12px;
        font-weight: 600;
        margin-bottom: 4px;
      }

      .font-card-preview {
        font-size: 10px;
        color: var(--text-secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .swatch-card {
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.05);
        border-radius: 8px;
        padding: 8px;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        transition: all 0.2s ease;
      }

      .swatch-card:hover {
        background: rgba(255, 255, 255, 0.08);
        transform: translateY(-2px);
      }

      .swatch-color {
        width: 100%;
        height: 40px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.1);
      }

      .swatch-text {
        font-size: 10px;
        font-weight: 600;
        font-family: monospace;
      }

      .images-gallery {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 12px;
      }

      .img-card {
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 8px;
        padding: 8px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .img-thumb-container {
        width: 100%;
        height: 90px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0,0,0,0.25);
        border-radius: 4px;
        overflow: hidden;
      }

      .img-thumb {
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
      }

      .img-meta {
        font-size: 9px;
        color: var(--text-secondary);
        display: flex;
        justify-content: space-between;
      }

      .img-actions {
        display: flex;
        gap: 4px;
      }

      .img-actions button {
        flex: 1;
        padding: 4px 0;
        font-size: 9px;
        font-weight: 600;
      }

      .hud-btn {
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid rgba(255, 255, 255, 0.05);
        color: var(--text-primary);
        padding: 6px 12px;
        border-radius: 14px;
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.2s ease;
        display: flex;
        align-items: center;
        gap: 4px;
        font-family: inherit;
      }

      .hud-btn:hover {
        background: rgba(255, 255, 255, 0.12);
      }

      .hud-btn.primary {
        background: var(--accent-gradient);
        border: none;
        font-weight: 600;
      }
      
      .hud-btn.primary:hover {
        opacity: 0.9;
      }

      .hud-btn.danger {
        background: rgba(244, 114, 182, 0.15);
        color: var(--accent-rose);
        border-color: rgba(244, 114, 182, 0.2);
      }

      .hud-btn.danger:hover {
        background: rgba(244, 114, 182, 0.25);
      }

      .hud-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }

      /* Screenshot Preview Modal */
      .screenshot-modal {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: rgba(0, 0, 0, 0.85);
        backdrop-filter: blur(4px);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 2147483647;
      }

      .screenshot-content {
        background: #0c0c0e;
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 16px;
        padding: 20px;
        max-width: 80%;
        max-height: 85%;
        display: flex;
        flex-direction: column;
        gap: 16px;
        box-shadow: var(--glass-shadow-lg);
      }

      .screenshot-img-container {
        overflow: auto;
        border-radius: 6px;
        border: 1px solid rgba(255,255,255,0.05);
        background: #000;
        max-height: 50vh;
        display: flex;
        justify-content: center;
      }

      .screenshot-img-container img {
        max-width: 100%;
        height: auto;
        object-fit: contain;
      }

      .screenshot-actions {
        display: flex;
        gap: 12px;
        justify-content: flex-end;
      }

      /* Visual SEO link mock preview */
      .seo-preview-box {
        background: #ffffff;
        color: #1a0dab;
        padding: 16px;
        border-radius: 8px;
        border: 1px solid #dadce0;
        margin-top: 10px;
        font-family: Arial, sans-serif;
      }

      .seo-preview-url {
        color: #202124;
        font-size: 12px;
        margin-bottom: 4px;
        word-break: break-all;
      }

      .seo-preview-title {
        font-size: 19px;
        margin: 0 0 4px 0;
        cursor: pointer;
      }

      .seo-preview-desc {
        color: #4d5156;
        font-size: 14px;
        line-height: 1.5;
        margin: 0;
      }

      /* History items logger inside drawer */
      .drawer-history-item {
        display: flex;
        justify-content: space-between;
        align-items: center;
        background: rgba(255, 255, 255, 0.02);
        border: 1px solid rgba(255, 255, 255, 0.05);
        border-radius: 6px;
        padding: 6px 10px;
        font-size: 11px;
      }

      .drawer-history-name {
        color: var(--text-secondary);
        font-family: monospace;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 180px;
        overflow: hidden;
      }

      /* Keyboard focus must stay visible even where inputs drop the outline. */
      button:focus-visible, select:focus-visible, input:focus-visible,
      textarea:focus-visible, [tabindex]:focus-visible, .cmd-input:focus-visible {
        outline: 2px solid var(--accent-purple) !important;
        outline-offset: 2px;
      }

      /* Shared controls for the measure, colour, type, a11y and stack tools */
      .sdp-seg {
        display: flex;
        gap: 2px;
        padding: 2px;
        background: rgba(0, 0, 0, 0.25);
        border-radius: 8px;
        margin-bottom: 10px;
      }
      .sdp-seg button {
        flex: 1;
        background: none;
        border: 0;
        border-radius: 6px;
        padding: 6px 4px;
        color: var(--text-secondary);
        font-size: 11px; font-weight: 600;
        font-family: inherit;
        cursor: pointer;
      }
      .sdp-seg button.active, .sdp-seg button[aria-pressed="true"], .sdp-seg button[aria-selected="true"] {
        background: rgba(184, 163, 252, 0.22);
        color: var(--text-primary);
      }
      .sdp-row {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .sdp-muted { font-size: 12px; color: var(--text-secondary); line-height: 1.45; }
      .sdp-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .sdp-badge {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 1px 6px;
        border-radius: 8px;
        font-size: 9px;
        font-weight: 700;
        letter-spacing: 0.02em;
        background: rgba(255, 255, 255, 0.08);
        color: var(--text-primary);
        white-space: nowrap;
      }
      .sdp-badge.pass { background: rgba(110, 231, 168, 0.16); color: #6ee7a8; }
      .sdp-badge.fail { background: rgba(244, 114, 182, 0.18); color: #f9a8d4; }
      .sdp-badge.warn { background: rgba(250, 204, 21, 0.16); color: #fde047; }
      .sdp-mini-swatch {
        width: 22px;
        height: 22px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        cursor: pointer;
        padding: 0;
        flex-shrink: 0;
      }
      .sdp-input {
        background: rgba(0, 0, 0, 0.3);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 6px;
        color: var(--text-primary);
        padding: 5px 8px;
        font: 11px ui-monospace, SFMono-Regular, Menlo, monospace;
        min-width: 0;
      }
      .sdp-select {
        background: rgba(0, 0, 0, 0.3);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 6px;
        color: var(--text-primary);
        padding: 4px 6px;
        font-size: 11px;
        font-family: inherit;
      }
      .sdp-list-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 5px 6px;
        border-radius: 6px;
        font-size: 11px;
        cursor: pointer;
      }
      .sdp-list-row:hover, .sdp-list-row:focus-visible { background: rgba(255, 255, 255, 0.06); }
      details.sdp-section { margin-bottom: 8px; border-radius: 8px; background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.06); }
      details.sdp-section > summary {
        cursor: pointer;
        padding: 8px 10px;
        font-size: 12px;
        font-weight: 700;
        display: flex;
        align-items: center;
        gap: 6px;
        list-style: none;
      }
      details.sdp-section > summary::-webkit-details-marker { display: none; }
      details.sdp-section > summary::before { content: "\u25B8"; color: var(--text-secondary); font-size: 10px; }
      details.sdp-section[open] > summary::before { content: "\u25BE"; }
      details.sdp-section .sdp-section-body { padding: 0 8px 8px; }
      .contrast-slot {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 6px;
        border-radius: 8px;
        border: 1px dashed rgba(255, 255, 255, 0.15);
        cursor: pointer;
      }
      .contrast-slot.armed { border-color: var(--accent-purple); background: rgba(184, 163, 252, 0.08); }

      @media (prefers-reduced-motion: reduce) {
        *, *::before, *::after {
          animation-duration: 0.01ms !important;
          animation-iteration-count: 1 !important;
          transition-duration: 0.01ms !important;
          scroll-behavior: auto !important;
        }
      }
    `;
    state.shadowRoot.appendChild(style);
    state.reopenTabEl = document.createElement("div");
    state.reopenTabEl.className = "reopen-tab reopen-tab-right";
    state.reopenTabEl.style.display = "none";
    state.reopenTabEl.innerHTML = `<span>\u25C0</span>`;
    state.shadowRoot.appendChild(state.reopenTabEl);
    state.sidebarEl = document.createElement("div");
    state.sidebarEl.className = "sidebar-panel sidebar-right";
    state.sidebarEl.setAttribute("role", "toolbar");
    state.sidebarEl.setAttribute("aria-label", "Web developer tools");
    state.sidebarEl.setAttribute("aria-orientation", "vertical");
    state.sidebarEl.innerHTML = `
      <!-- Top header branding -->
      <button class="sidebar-btn" id="sbtn-dashboard" title="Dashboard">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>
        <div class="sidebar-tip">Dashboard</div>
      </button>
      
      <div class="sidebar-divider"></div>
      
      <!-- Pinned Tools scroll area -->
      <div class="sidebar-scroll-wrap">
      <button class="sidebar-scroll-btn sidebar-scroll-up" id="sbtn-scroll-up" type="button" aria-label="Scroll tools up" title="More tools above" tabindex="-1">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"></polyline></svg>
      </button>
      <div class="sidebar-scroll-rail" aria-hidden="true"><div class="sidebar-scroll-thumb"></div></div>
      <div class="sidebar-pinned">
        <!-- Inspect & edit (same grouping as the popup) -->
        <button class="sidebar-btn" id="sbtn-css-inspector" title="CSS Inspector">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          <div class="sidebar-tip">CSS Inspector</div>
        </button>
        <button class="sidebar-btn" id="sbtn-live-text-editor" title="Text Editor">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
          <div class="sidebar-tip">Text Editor</div>
        </button>
        <button class="sidebar-btn" id="sbtn-export-element" title="Export Element">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline><line x1="14" y1="4" x2="10" y2="20"></line></svg>
          <div class="sidebar-tip">Export Element</div>
        </button>
        <button class="sidebar-btn" id="sbtn-image-replacer" title="Image Swap">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
          <div class="sidebar-tip">Image Swap</div>
        </button>
        <div class="sidebar-divider" aria-hidden="true"></div>
        <!-- Colors & fonts (same grouping as the popup) -->
        <button class="sidebar-btn" id="sbtn-color-picker" title="Color Picker">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"></path><path d="M3 21v-3l9-9"></path><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"></path></svg>
          <div class="sidebar-tip">Color Picker</div>
        </button>
        <button class="sidebar-btn" id="sbtn-color-palette" title="Color Palette">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"></circle><line x1="12" y1="2" x2="12" y2="5"></line><line x1="12" y1="19" x2="12" y2="22"></line><line x1="2" y1="12" x2="5" y2="12"></line><line x1="19" y1="12" x2="22" y2="12"></line></svg>
          <div class="sidebar-tip">Color Palette</div>
        </button>
        <button class="sidebar-btn" id="sbtn-fonts-changer" title="Font Changer">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 7 4 4 20 4 20 7"></polyline><line x1="9" y1="20" x2="15" y2="20"></line><line x1="12" y1="4" x2="12" y2="20"></line></svg>
          <div class="sidebar-tip">Font Changer</div>
        </button>
        <button class="sidebar-btn" id="sbtn-list-fonts" title="List Fonts">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>
          <div class="sidebar-tip">List Fonts</div>
        </button>
        <div class="sidebar-divider" aria-hidden="true"></div>
        <!-- Layout & capture (same grouping as the popup) -->
        <button class="sidebar-btn" id="sbtn-page-ruler" title="Page Ruler">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12h20M2 6l4 6-4 6M22 6l-4 6 4 6"></path></svg>
          <div class="sidebar-tip">Page Ruler</div>
        </button>
        <button class="sidebar-btn" id="sbtn-page-outliner" title="Page Outliner">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="3" y1="15" x2="21" y2="15"></line><line x1="9" y1="3" x2="9" y2="21"></line><line x1="15" y1="3" x2="15" y2="21"></line></svg>
          <div class="sidebar-tip">Page Outliner</div>
        </button>
        <button class="sidebar-btn" id="sbtn-move-element" title="Move Element">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 9 2 12 5 15"></polyline><polyline points="9 5 12 2 15 5"></polyline><polyline points="15 19 12 22 9 19"></polyline><polyline points="19 9 22 12 19 15"></polyline><line x1="2" y1="12" x2="22" y2="12"></line><line x1="12" y1="2" x2="12" y2="22"></line></svg>
          <div class="sidebar-tip">Move Element</div>
        </button>
        <button class="sidebar-btn" id="sbtn-delete-element" title="Delete Element">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>
          <div class="sidebar-tip">Delete Element</div>
        </button>
        <button class="sidebar-btn" id="sbtn-extract-images" title="Extract Images">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
          <div class="sidebar-tip">Extract Images</div>
        </button>
        <button class="sidebar-btn" id="sbtn-take-screenshot" title="Screenshot">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>
          <div class="sidebar-tip">Screenshot</div>
        </button>
        <div class="sidebar-divider" aria-hidden="true"></div>
        <!-- Diagnostics (same grouping as the popup) -->
        <button class="sidebar-btn" id="sbtn-tech-stack" title="Tech Stack">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>
          <div class="sidebar-tip">Tech Stack</div>
        </button>
        <button class="sidebar-btn" id="sbtn-seo-meta" title="SEO Meta">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>
          <div class="sidebar-tip">SEO Meta</div>
        </button>
        <button class="sidebar-btn" id="sbtn-a11y-audit" title="A11y Audit">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"></circle><path d="M6 20v-2a6 6 0 0 1 12 0v2"></path></svg>
          <div class="sidebar-tip">A11y Audit</div>
        </button>
        <button class="sidebar-btn" id="sbtn-responsive-viewer" title="Responsive Viewer">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg>
          <div class="sidebar-tip">Responsive Viewer</div>
        </button>
      </div>
      <button class="sidebar-scroll-btn sidebar-scroll-down" id="sbtn-scroll-down" type="button" aria-label="Scroll tools down" title="More tools below" tabindex="-1">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
      </button>
      </div>
      
      <div class="sidebar-divider"></div>
      
      <!-- Bottom static actions -->
      <button class="sidebar-btn" id="sbtn-cmd-palette" title="Command Palette">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>
        <div class="sidebar-tip">Command Palette (Ctrl/Cmd+Shift+P)</div>
      </button>
      <button class="sidebar-btn" id="sbtn-settings-position" title="Dock Position">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.07 4.93a10 10 0 0 1 0 14.14M4.93 4.93a10 10 0 0 0 0 14.14"></path></svg>
        <div class="sidebar-tip">Dock Position (Left/Right)</div>
      </button>
      <button class="sidebar-btn" id="sbtn-settings-drawer" title="Settings">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="3"></circle>
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
        </svg>
        <div class="sidebar-tip">Settings</div>
      </button>
      <button class="sidebar-btn" id="sbtn-power" title="Turn off toolbar" style="color: var(--accent-rose);">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"></path><line x1="12" y1="2" x2="12" y2="12"></line></svg>
        <div class="sidebar-tip">Turn off toolbar</div>
      </button>
      <button class="sidebar-btn" id="sbtn-collapse" title="Hide Sidebar">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
        <div class="sidebar-tip">Hide Sidebar (Ctrl/Cmd+Shift+E)</div>
      </button>
    `;
    state.shadowRoot.appendChild(state.sidebarEl);
    state.drawerEl = document.createElement("div");
    state.drawerEl.className = "drawer-panel drawer-panel-right";
    state.drawerEl.setAttribute("role", "region");
    state.drawerEl.setAttribute("aria-label", "Tool panel");
    state.drawerEl.innerHTML = `
      <div class="drawer-header">
        <div>
          <h3 class="drawer-title" id="drawer-title-slot">Tool Details</h3>
          <div class="drawer-subtitle" id="drawer-sub-slot">Select a tool to display diagnostics</div>
        </div>
        <button class="drawer-close" id="drawer-close-btn" aria-label="Close panel" title="Close (Esc)">&times;</button>
      </div>
      <div class="drawer-content custom-scroll" id="drawer-content-slot">
        <!-- Render content dynamic templates -->
      </div>
    `;
    state.shadowRoot.appendChild(state.drawerEl);
    state.highlightOverlay = document.createElement("div");
    state.highlightOverlay.className = "highlight-overlay";
    ["vl", "vr", "ht", "hb"].forEach((g) => {
      const guide = document.createElement("div");
      guide.className = `highlight-guide-${g}`;
      state.highlightOverlay.appendChild(guide);
    });
    state.shadowRoot.appendChild(state.highlightOverlay);
    state.highlightLabel = document.createElement("div");
    state.highlightLabel.className = "highlight-label";
    state.shadowRoot.appendChild(state.highlightLabel);
    state.inspectorTooltip = document.createElement("div");
    state.inspectorTooltip.className = "inspector-tooltip-card";
    state.shadowRoot.appendChild(state.inspectorTooltip);
    state.rulerCanvas = document.createElement("canvas");
    state.rulerCanvas.className = "ruler-canvas";
    state.shadowRoot.appendChild(state.rulerCanvas);
    state.toastEl = document.createElement("div");
    state.toastEl.className = "hud-toast";
    state.toastEl.setAttribute("role", "status");
    state.toastEl.setAttribute("aria-live", "polite");
    state.toastEl.innerHTML = `<span class="hud-toast-icon" aria-hidden="true"></span><span id="toast-text-slot"></span>`;
    state.shadowRoot.appendChild(state.toastEl);
    state.sidebarEl.querySelectorAll(".sidebar-btn").forEach((btn) => {
      if (!btn.hasAttribute("aria-label") && btn.title) btn.setAttribute("aria-label", btn.title);
    });
    state.reopenTabEl.setAttribute("role", "button");
    state.reopenTabEl.setAttribute("tabindex", "0");
    state.reopenTabEl.setAttribute("aria-label", "Show toolbar");
    state.sidebarVisible = true;
    if (collapsed) {
      state.sidebarVisible = false;
      state.sidebarEl.classList.add("sidebar-hidden");
      state.reopenTabEl.style.display = "flex";
    }
    setupSidebarEvents();
    setupToolListOverflow();
    loadPersistentSettings();
    return true;
  }
  function setupToolListOverflow() {
    const list = state.sidebarEl.querySelector(".sidebar-pinned");
    const wrap = state.sidebarEl.querySelector(".sidebar-scroll-wrap");
    const up = state.shadowRoot.getElementById("sbtn-scroll-up");
    const down = state.shadowRoot.getElementById("sbtn-scroll-down");
    if (!list || !wrap || !up || !down) return;
    const rail = wrap.querySelector(".sidebar-scroll-rail");
    const thumb = wrap.querySelector(".sidebar-scroll-thumb");
    const update = () => {
      const max = list.scrollHeight - list.clientHeight;
      const overflowing = max > 1;
      wrap.classList.toggle("overflowing", overflowing);
      const atTop = list.scrollTop <= 1;
      const atBottom = list.scrollTop >= max - 1;
      list.classList.toggle("fade-top", overflowing && !atTop);
      list.classList.toggle("fade-bottom", overflowing && !atBottom);
      up.disabled = !overflowing || atTop;
      down.disabled = !overflowing || atBottom;
      if (overflowing && rail && thumb) {
        const h = list.clientHeight;
        rail.style.top = `${list.offsetTop + 4}px`;
        rail.style.height = `${Math.max(0, h - 8)}px`;
        const th = Math.max(16, Math.round((h - 8) * h / list.scrollHeight));
        thumb.style.height = `${th}px`;
        thumb.style.top = `${Math.round((h - 8 - th) * (max ? list.scrollTop / max : 0))}px`;
      }
    };
    const page = (dir) => {
      const step = Math.max(40, Math.round(list.clientHeight * 0.6));
      list.scrollBy({ top: dir * step, behavior: "smooth" });
    };
    up.addEventListener("click", () => page(-1));
    down.addEventListener("click", () => page(1));
    list.addEventListener("scroll", update, { passive: true });
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(update).observe(list);
    }
    update();
  }
  function loadPersistentSettings() {
    chrome.storage.local.get(["sidebarPosition"], (res) => {
      if (res.sidebarPosition === "left") {
        setSidebarPosition("left");
      } else {
        setSidebarPosition("right");
      }
    });
  }
  function applyDrawerPositionClass(pos) {
    if (!state.drawerEl) return;
    if (pos === "left") {
      state.drawerEl.classList.add("drawer-panel-left");
      state.drawerEl.classList.remove("drawer-panel-right");
    } else {
      state.drawerEl.classList.add("drawer-panel-right");
      state.drawerEl.classList.remove("drawer-panel-left");
    }
  }
  function setSidebarPosition(pos) {
    if (!state.sidebarEl) return;
    state.sidebarPosition = pos;
    chrome.storage.local.set({ sidebarPosition: pos });
    if (pos === "left") {
      state.sidebarEl.classList.add("sidebar-left");
      state.sidebarEl.classList.remove("sidebar-right");
      state.reopenTabEl.className = "reopen-tab reopen-tab-left";
      state.reopenTabEl.innerHTML = `<span>\u25B6</span>`;
    } else {
      state.sidebarEl.classList.add("sidebar-right");
      state.sidebarEl.classList.remove("sidebar-left");
      state.reopenTabEl.className = "reopen-tab reopen-tab-right";
      state.reopenTabEl.innerHTML = `<span>\u25C0</span>`;
    }
    applyDrawerPositionClass(pos);
    closeDrawer();
  }
  function toggleSidebarVisibility() {
    if (!ensureHUD()) return;
    setSidebarVisible(!state.sidebarVisible);
  }
  function setSidebarVisible(visible) {
    if (!ensureHUD() || !state.sidebarEl) return;
    state.sidebarVisible = visible;
    try {
      chrome.storage.local.set({ sidebarCollapsed: !visible });
    } catch (e) {
    }
    if (visible) {
      state.sidebarEl.classList.remove("sidebar-hidden");
      state.reopenTabEl.style.display = "none";
    } else {
      state.sidebarEl.classList.add("sidebar-hidden");
      state.reopenTabEl.style.display = "flex";
      deactivateCurrentTool();
      closeDrawer();
    }
  }
  function setupSidebarEvents() {
    state.reopenTabEl.addEventListener("click", () => {
      setSidebarVisible(true);
    });
    state.reopenTabEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setSidebarVisible(true);
      }
    });
    state.shadowRoot.getElementById("sbtn-collapse").addEventListener("click", () => {
      setSidebarVisible(false);
    });
    state.shadowRoot.getElementById("sbtn-power").addEventListener("click", () => {
      destroyHUD();
    });
    state.shadowRoot.getElementById("sbtn-settings-position").addEventListener("click", () => {
      const targetPos = state.sidebarPosition === "right" ? "left" : "right";
      setSidebarPosition(targetPos);
      showToast(`Docked position: ${targetPos.toUpperCase()}`);
    });
    state.shadowRoot.getElementById("drawer-close-btn").onclick = onDrawerCloseClick;
    state.shadowRoot.getElementById("sbtn-dashboard").addEventListener("click", () => {
      deactivateCurrentTool();
      openDashboardDrawer();
    });
    state.shadowRoot.getElementById("sbtn-cmd-palette").addEventListener("click", () => {
      openCommandPalette();
    });
    const tools = [
      { id: "css-inspector", btnId: "sbtn-css-inspector" },
      { id: "live-text-editor", btnId: "sbtn-live-text-editor" },
      { id: "fonts-changer", btnId: "sbtn-fonts-changer" },
      { id: "list-fonts", btnId: "sbtn-list-fonts" },
      { id: "color-picker", btnId: "sbtn-color-picker" },
      { id: "color-palette", btnId: "sbtn-color-palette" },
      { id: "move-element", btnId: "sbtn-move-element" },
      { id: "delete-element", btnId: "sbtn-delete-element" },
      { id: "export-element", btnId: "sbtn-export-element" },
      { id: "extract-images", btnId: "sbtn-extract-images" },
      { id: "page-ruler", btnId: "sbtn-page-ruler" },
      { id: "page-outliner", btnId: "sbtn-page-outliner" },
      { id: "image-replacer", btnId: "sbtn-image-replacer" },
      { id: "take-screenshot", btnId: "sbtn-take-screenshot" },
      { id: "responsive-viewer", btnId: "sbtn-responsive-viewer" },
      // New diagnostic tabs
      { id: "tech-stack", btnId: "sbtn-tech-stack" },
      { id: "seo-meta", btnId: "sbtn-seo-meta" },
      { id: "a11y-audit", btnId: "sbtn-a11y-audit" },
      { id: "settings", btnId: "sbtn-settings-drawer" }
    ];
    tools.forEach((tool) => {
      state.shadowRoot.getElementById(tool.btnId).addEventListener("click", () => {
        if (state.activeTool === tool.id) {
          const isOverlayTool = ["settings", "responsive-viewer"].includes(tool.id);
          if (!isOverlayTool && state.drawerEl && !state.drawerEl.classList.contains("visible")) {
            state.drawerEl.classList.add("visible");
          } else {
            deactivateCurrentTool();
          }
        } else {
          activateTool(tool.id);
        }
      });
    });
  }
  function destroyHUD() {
    deactivateCurrentTool();
    closeCommandPalette();
    clearToastTimer();
    chrome.storage.local.set({ hudEnabled: false }, () => {
      if (state.hostEl) {
        state.hostEl.remove();
        state.hostEl = null;
        state.shadowRoot = null;
        state.sidebarEl = null;
        state.drawerEl = null;
        state.toastEl = null;
        state.reopenTabEl = null;
        state.highlightOverlay = null;
        state.highlightLabel = null;
        state.inspectorTooltip = null;
        state.rulerCanvas = null;
        state.sidebarVisible = false;
      }
    });
  }
  function updateSidebarActiveBtn() {
    if (!state.sidebarEl) return;
    state.sidebarEl.querySelectorAll(".sidebar-btn").forEach((btn) => {
      btn.classList.remove("active-tool");
    });
    if (state.activeTool) {
      const btnId = state.activeTool === "settings" ? "sbtn-settings-drawer" : `sbtn-${state.activeTool}`;
      const activeBtn = state.shadowRoot.getElementById(btnId);
      if (activeBtn) {
        activeBtn.classList.add("active-tool");
        const list = activeBtn.closest(".sidebar-pinned");
        if (list) {
          const top = activeBtn.offsetTop - list.offsetTop;
          const bottom = top + activeBtn.offsetHeight;
          if (top < list.scrollTop + 6) list.scrollTop = Math.max(0, top - 6);
          else if (bottom > list.scrollTop + list.clientHeight - 6) list.scrollTop = bottom - list.clientHeight + 6;
        }
      }
    }
    state.sidebarEl.querySelectorAll(".sidebar-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.classList.contains("active-tool") ? "true" : "false");
    });
  }
  var init_hud = __esm({
    "src/ui/hud.js"() {
      init_state();
      init_tool_manager();
      init_drawer();
      init_dashboard();
      init_toast();
    }
  });

  // src/content.js
  init_state();
  init_hud();
  init_tool_manager();
  init_settings_store();
  initSettings();
  chrome.storage.local.get(["hudEnabled", "autoShowSidebar", "sidebarCollapsed"], (res) => {
    if (chrome.runtime.lastError || !res) return;
    if (res.autoShowSidebar === true && res.hudEnabled !== false) {
      ensureHUD({ collapsed: res.sidebarCollapsed === true });
    }
  });
  window.addEventListener("keydown", handleGlobalKeydown);
  document.addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return;
    if (!state.hostEl || !state.sidebarVisible) return;
    const key = (e.key || "").toLowerCase();
    if (key === "e") {
      e.preventDefault();
      setSidebarVisible(false);
    } else if (key === "p") {
      e.preventDefault();
      openCommandPalette();
    }
  });
  function openSidebar(done) {
    chrome.storage.local.set({ hudEnabled: true }, () => {
      if (!ensureHUD()) {
        done(false);
        return;
      }
      setSidebarVisible(true);
      done(true);
    });
  }
  chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
    if (!req || typeof req.action !== "string") return false;
    if (req.action === "toggle-sidebar" || req.action === "toggleSidebarShortcut") {
      if (state.hostEl && state.sidebarVisible) {
        setSidebarVisible(false);
        sendResponse({ status: "success", sidebarVisible: false });
        return false;
      }
      openSidebar((ok) => sendResponse({ status: ok ? "success" : "unsupported", sidebarVisible: ok }));
      return true;
    }
    if (req.action === "show-sidebar" || req.action === "hide-sidebar") {
      if (req.action === "hide-sidebar") {
        if (state.hostEl) setSidebarVisible(false);
        sendResponse({ status: "success", sidebarVisible: false });
        return false;
      }
      openSidebar((ok) => sendResponse({ status: ok ? "success" : "unsupported", sidebarVisible: ok }));
      return true;
    }
    if (req.action === "open-command-palette") {
      openSidebar((ok) => {
        if (ok) openCommandPalette();
        sendResponse({ status: ok ? "success" : "unsupported" });
      });
      return true;
    }
    if (req.action === "activate-tool") {
      openSidebar((ok) => {
        if (!ok) {
          sendResponse({ status: "unsupported" });
          return;
        }
        activateTool(req.tool);
        sendResponse({ status: "success" });
      });
      return true;
    }
    if (req.action === "getActiveTool") {
      sendResponse({ activeTool: state.activeTool, sidebarVisible: !!(state.hostEl && state.sidebarVisible) });
      return false;
    }
    if (req.action === "toggleTool") {
      openSidebar((ok) => {
        if (!ok) {
          sendResponse({ status: "unsupported", isActive: false });
          return;
        }
        if (state.activeTool === req.tool) {
          deactivateCurrentTool();
          sendResponse({ status: "success", isActive: false });
        } else {
          activateTool(req.tool);
          sendResponse({ status: "success", isActive: true });
        }
      });
      return true;
    }
    return false;
  });
})();
