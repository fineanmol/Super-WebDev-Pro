import { state } from "./state.js";

export   function formatElementSelector(el) {
    if (!el) return "";
    const tagName = el.tagName.toLowerCase();
    let idAttr = el.id ? `#${el.id}` : "";
    let classesAttr = "";
    if (el.classList && el.classList.length > 0) {
      const cls = Array.from(el.classList)
        .filter(c => typeof c === "string" && c.trim() && !c.startsWith("super-webdev-"))
        .join(".");
      if (cls) classesAttr = `.${cls}`;
    }
    let selector = `${tagName}${idAttr}${classesAttr}`;
    if (selector.length > 30) {
      selector = selector.substring(0, 30) + "...";
    }
    return selector;
  }


export   function getFirstFontFamily(fontFamilyStr) {
    if (!fontFamilyStr) return "sans-serif";
    const first = fontFamilyStr.split(",")[0].trim();
    return first.replace(/['"]/g, "");
  }
  // ==========================================
  // HELPERS
  // ==========================================


export   function hexToRgb(hex) {
    let c = hex.replace(/^#/, "");
    if (c.length === 3) c = c.split("").map(x => x + x).join("");
    const num = parseInt(c, 16);
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }


export   function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;
    if (max === min) {
      h = s = 0;
    } else {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
  }


export   function extractColor(propName, value) {
    if (!value) return null;
    if (propName === "color" || propName === "background-color") {
      return value;
    }
    const match = value.match(/(rgba?\(.*?\)|#[0-9a-fA-F]{3,8})/);
    return match ? match[0] : null;
  }

export function escapeHTML(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}



// Parses rgb()/rgba()/#hex colour strings into channels. Returns null for
// anything else (keywords, gradients, var()).
export function parseColor(str) {
  if (!str) return null;
  const s = String(str).trim();
  let m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
  if (m) {
    let a = m[4] === undefined ? 1 : (m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
    return { r: Math.round(+m[1]), g: Math.round(+m[2]), b: Math.round(+m[3]), a: isNaN(a) ? 1 : a };
  }
  m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split("").map(x => x + x).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? Math.round((n(6) / 255) * 100) / 100 : 1 };
  }
  return null;
}

export function toHex(c) {
  const hx = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
  let out = `#${hx(c.r)}${hx(c.g)}${hx(c.b)}`;
  if (c.a !== undefined && c.a < 1) out += hx(Math.round(c.a * 255));
  return out.toUpperCase();
}

// Formats a CSS colour in the user's preferred notation ("hex" | "rgb" | "hsl").
export function formatColor(str, fmt) {
  const c = parseColor(str);
  if (!c) return String(str || "");
  if (fmt === "hex") return toHex(c);
  if (fmt === "hsl") {
    const h = rgbToHsl(c.r, c.g, c.b);
    return c.a < 1 ? `hsla(${h.h}, ${h.s}%, ${h.l}%, ${c.a})` : `hsl(${h.h}, ${h.s}%, ${h.l}%)`;
  }
  return c.a < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})` : `rgb(${c.r}, ${c.g}, ${c.b})`;
}

// The innermost element an event came from. The HUD's shadow root is closed,
// so for listeners on the page (document/window) composedPath() stops at our
// host element; for key events the focused element inside the HUD is the
// real origin.
export function eventOrigin(e) {
  let t = (e.composedPath && e.composedPath()[0]) || e.target;
  if (t && state.hostEl && t === state.hostEl && state.shadowRoot) {
    let a = state.shadowRoot.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    if (a) t = a;
  }
  return t;
}

// True when a key event comes from a field the user is typing in (page or HUD).
export function isTypingTarget(e) {
  const t = eventOrigin(e);
  if (!t || t.nodeType !== 1) return false;
  const tag = t.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return !!t.isContentEditable && t !== document.body && t !== document.documentElement;
}

// Wraps a URL for use inside CSS url("..."), so quotes or backslashes in it
// cannot break out of the string.
export function cssUrl(url) {
  return `url("${String(url).replace(/["\\\n\r]/g, (c) => encodeURIComponent(c))}")`;
}

// Resolves a possibly relative URL against the page and keeps only schemes
// that are safe to load as an image.
export function safeImageUrl(raw) {
  if (!raw) return null;
  try {
    const u = new URL(String(raw).trim(), document.baseURI);
    if (u.protocol === "http:" || u.protocol === "https:" || u.protocol === "blob:") return u.href;
    if (u.protocol === "data:" && /^data:image\//i.test(u.href)) return u.href;
  } catch (e) {}
  return null;
}

// ---------------------------------------------------------------------------
// Colour maths shared by the palette, picker, contrast card and a11y audit.
// ---------------------------------------------------------------------------

// Relative luminance per WCAG 2.x (sRGB channels 0-255).
export function luminance({ r, g, b }) {
  const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

export function contrastRatio(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// Composites a (possibly translucent) colour over an opaque one.
export function blendOver(top, bottom) {
  const a = top.a === undefined ? 1 : top.a;
  return {
    r: Math.round(top.r * a + bottom.r * (1 - a)),
    g: Math.round(top.g * a + bottom.g * (1 - a)),
    b: Math.round(top.b * a + bottom.b * (1 - a)),
    a: 1
  };
}

// h in degrees, s/l in 0-100 (fractions allowed).
export function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
}

// Parses any colour the user might type: hex, rgb(), hsl() or a CSS keyword
// (resolved through a detached element's computed style is not possible, so
// keywords go through a 1x1 canvas).
let colorCanvasCtx = null;
export function parseAnyColor(str) {
  if (!str) return null;
  const direct = parseColor(str);
  if (direct) return direct;
  const s = String(str).trim();
  const m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
  if (m) {
    const rgb = hslToRgb(+m[1], +m[2], +m[3]);
    let a = m[4] === undefined ? 1 : (m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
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

// Every rgb()/rgba()/hsl()/hsla()/#hex token inside a computed value such as
// a gradient or a box-shadow list.
export function colorTokens(value) {
  if (!value || value === "none") return [];
  const out = [];
  const re = /(rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]{3,8}\b)/gi;
  let m;
  while ((m = re.exec(value))) {
    const c = parseAnyColor(m[1]);
    if (c) out.push(c);
  }
  return out;
}

// Rounds to the nearest half pixel; decimals only when needed.
export function fmtPx(v) {
  const r = Math.round(v * 2) / 2;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

// Runs work(deadline) in idle slices until it returns true (done).
export function runInIdleChunks(work, { signal } = {}) {
  return new Promise((resolve) => {
    const ric = window.requestIdleCallback
      ? (fn) => window.requestIdleCallback(fn, { timeout: 60 })
      : (fn) => setTimeout(() => fn({ timeRemaining: () => 12, didTimeout: true }), 0);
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

// Visible on screen: rendered, not visibility:hidden, non-zero box.
export function isVisibleElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.closest && el.closest("[aria-hidden='true'], [hidden]")) return false;
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

// True when the element has a non-whitespace text node as a direct child.
export function hasOwnText(el) {
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 3 && n.data.trim()) return true;
  }
  return false;
}

// Copies text, reporting the outcome through the given toast function.
export function copyText(text, toast, okMsg) {
  const done = () => toast && toast(okMsg || "Copied to clipboard");
  const fail = () => toast && toast("Clipboard access was blocked on this page");
  try {
    return navigator.clipboard.writeText(text).then(done, fail);
  } catch (e) {
    fail();
    return Promise.resolve();
  }
}

// A CSS selector that matches exactly this element, the way DevTools'
// "Copy selector" works: a unique id when there is one, otherwise the
// shortest tag/class chain that is unique, falling back to :nth-of-type steps
// up to the nearest ancestor with a unique id.
export function uniqueSelector(el) {
  if (!el || el.nodeType !== 1) return "";
  const esc = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/[^\w-]/g, "\\$&"));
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
  const classesOf = (node) => Array.from(node.classList || [])
    .filter((c) => typeof c === "string" && c.trim() && !c.startsWith("super-webdev-") && c !== "exported-element")
    .map((c) => `.${esc(c)}`);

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
