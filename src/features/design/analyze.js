// Page design analysis for the Design Prompt tool: reads computed styles of
// the visible elements under a root and summarises colours (with roles),
// typography, spacing, radii, shadows, layout and components. Pure DOM reads;
// nothing is changed and nothing leaves the page.
import { parseColor, toHex, luminance, contrastRatio, rgbToHsl, blendOver, getFirstFontFamily } from "../../utils.js";

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "META", "LINK", "HEAD", "TITLE", "BR", "WBR"]);
const HEADINGS = ["H1", "H2", "H3", "H4", "H5", "H6"];

const inc = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);
const top = (map, n = 10) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
const round = (n, d = 0) => { const f = 10 ** d; return Math.round(n * f) / f; };
const pxNum = (v) => parseFloat(v) || 0;

function colorKey(str, over = null) {
  const c = parseColor(str);
  if (!c || c.a === 0) return null;
  const solid = c.a < 1 ? blendOver(c, over || { r: 255, g: 255, b: 255, a: 1 }) : c;
  return toHex({ r: solid.r, g: solid.g, b: solid.b, a: 1 });
}

const hexRgb = (hex) => parseColor(hex);
const dist = (a, b) => { const x = hexRgb(a), y = hexRgb(b); return Math.sqrt((x.r - y.r) ** 2 + (x.g - y.g) ** 2 + (x.b - y.b) ** 2); };
const saturation = (hex) => { const c = hexRgb(hex); return rgbToHsl(c.r, c.g, c.b).s; };

// Folds near-identical colours (distance < 14) into the more used one.
function mergeColors(entries) {
  const out = [];
  for (const [hex, n] of entries.sort((a, b) => b[1] - a[1])) {
    const near = out.find((o) => dist(o[0], hex) < 14);
    if (near) near[1] += n;
    else out.push([hex, n]);
  }
  return out;
}

function directTextLength(el) {
  let n = 0;
  for (const node of el.childNodes) if (node.nodeType === 3) n += node.textContent.trim().length;
  return n;
}

function isVisible(el, cs, rect) {
  if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
  if (parseFloat(cs.opacity) === 0) return false;
  return rect.width > 0 && rect.height > 0;
}

function mediaBreakpoints() {
  const out = new Map();
  const walk = (rules) => {
    for (const r of rules) {
      if (r.media && r.conditionText !== undefined) {
        const re = /(min|max)-width\s*:\s*([\d.]+)(px|em|rem)/g;
        let m;
        while ((m = re.exec(r.conditionText))) {
          const v = m[3] === "px" ? +m[2] : +m[2] * 16;
          inc(out, Math.round(v));
        }
      }
      if (r.cssRules) { try { walk(r.cssRules); } catch (e) { /* ignore */ } }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try { walk(sheet.cssRules); } catch (e) { /* cross-origin sheet */ }
  }
  return [...out.keys()].sort((a, b) => a - b);
}

function rootTokens() {
  const out = [];
  const cs = getComputedStyle(document.documentElement);
  for (let i = 0; i < cs.length && out.length < 40; i++) {
    const name = cs[i];
    if (!name.startsWith("--")) continue;
    const value = cs.getPropertyValue(name).trim();
    if (value && value.length <= 80) out.push([name, value]);
  }
  return out;
}

export function analyzeDesign(root, { maxElements = 5000, isExcluded = () => false } = {}) {
  root = root || document.body || document.documentElement;
  const all = [root, ...root.querySelectorAll("*")];
  const text = new Map(), bg = new Map(), border = new Map();
  const families = new Map(), sizes = new Map(), weights = new Map();
  const spacing = new Map(), radii = new Map(), shadows = new Map(), maxWidths = new Map();
  const byTag = {};
  let flex = 0, grid = 0, gridCols = new Map(), scanned = 0;
  const comp = { buttons: [], links: 0, cards: 0, inputs: 0, forms: 0, images: 0, icons: 0, tables: 0, lists: 0, dialogs: 0, tabs: 0, accordions: 0, badges: 0, navLinks: 0, navs: 0, headers: 0, footers: 0, asides: 0, mains: 0, sections: 0, videos: 0 };
  const linkColors = new Map();
  const vpArea = window.innerWidth * window.innerHeight;

  // The page background: <html>/<body> colour or the white canvas.
  const pageBg = colorKey(getComputedStyle(document.documentElement).backgroundColor) || colorKey(document.body ? getComputedStyle(document.body).backgroundColor : "") || "#FFFFFF";

  for (const el of all) {
    if (scanned >= maxElements) break;
    if (SKIP_TAGS.has(el.tagName) || isExcluded(el)) continue;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    if (!isVisible(el, cs, rect)) continue;
    scanned++;
    const tag = el.tagName;
    const area = Math.min(rect.width * rect.height, vpArea * 2);

    const bgKey = colorKey(cs.backgroundColor, hexRgb(pageBg));
    if (bgKey) inc(bg, bgKey, area);
    const txtLen = directTextLength(el);
    if (txtLen) {
      const t = colorKey(cs.color, hexRgb(bgKey || pageBg));
      if (t) inc(text, t, txtLen);
      const fam = getFirstFontFamily(cs.fontFamily);
      inc(families, fam, txtLen);
      inc(sizes, round(pxNum(cs.fontSize), 1), txtLen);
      inc(weights, cs.fontWeight, txtLen);
    }
    if (pxNum(cs.borderTopWidth) > 0 && cs.borderTopStyle !== "none") {
      const b = colorKey(cs.borderTopColor);
      if (b) inc(border, b);
    }
    // Type styles per tag (first visible one with text wins).
    if ((HEADINGS.includes(tag) || tag === "P" || tag === "BODY" || tag === "SMALL" || tag === "CODE" || tag === "BUTTON" || tag === "A") && !byTag[tag] && (tag === "BODY" || el.textContent.trim())) {
      byTag[tag] = {
        family: getFirstFontFamily(cs.fontFamily), size: round(pxNum(cs.fontSize), 1), weight: cs.fontWeight,
        lineHeight: cs.lineHeight === "normal" ? "normal" : `${round(pxNum(cs.lineHeight) / Math.max(1, pxNum(cs.fontSize)), 2)}`,
        letterSpacing: cs.letterSpacing === "normal" ? "normal" : cs.letterSpacing,
        transform: cs.textTransform,
      };
    }
    for (const p of ["marginTop", "marginBottom", "marginLeft", "marginRight", "paddingTop", "paddingBottom", "paddingLeft", "paddingRight"]) {
      const v = round(pxNum(cs[p]));
      if (v > 0 && v <= 256) inc(spacing, v);
    }
    if (cs.display.includes("flex") || cs.display.includes("grid")) {
      for (const g of [cs.rowGap, cs.columnGap]) { const v = round(pxNum(g)); if (v > 0 && v <= 256) inc(spacing, v); }
      if (cs.display.includes("flex")) flex++;
      else {
        grid++;
        const tracks = cs.gridTemplateColumns && cs.gridTemplateColumns !== "none" ? cs.gridTemplateColumns.split(/\s+(?![^(]*\))/).length : 0;
        if (tracks) inc(gridCols, tracks);
      }
    }
    const r = round(pxNum(cs.borderTopLeftRadius));
    if (r > 0) inc(radii, r >= 999 || r >= Math.min(rect.width, rect.height) / 2 ? "9999" : String(r));
    if (cs.boxShadow && cs.boxShadow !== "none") inc(shadows, cs.boxShadow);
    if (cs.maxWidth !== "none" && pxNum(cs.maxWidth) >= 480 && cs.maxWidth.endsWith("px")) inc(maxWidths, round(pxNum(cs.maxWidth)));

    // Components
    const role = el.getAttribute("role");
    if (tag === "BUTTON" || role === "button" || (tag === "INPUT" && /^(submit|button|reset)$/i.test(el.type)) || (tag === "A" && /\b(btn|button)\b/i.test(el.className))) {
      comp.buttons.push({ bg: bgKey, color: colorKey(cs.color, hexRgb(bgKey || pageBg)), radius: r, padding: `${round(pxNum(cs.paddingTop))}px ${round(pxNum(cs.paddingLeft))}px`, weight: cs.fontWeight, size: round(pxNum(cs.fontSize), 1), border: pxNum(cs.borderTopWidth) > 0 ? colorKey(cs.borderTopColor) : null });
    } else if (tag === "A" && el.getAttribute("href") !== null) {
      comp.links++;
      const c = colorKey(cs.color, hexRgb(bgKey || pageBg));
      if (c) inc(linkColors, c);
    }
    if (tag === "INPUT" && !/^(submit|button|reset|hidden|checkbox|radio)$/i.test(el.type)) comp.inputs++;
    if (tag === "TEXTAREA" || tag === "SELECT") comp.inputs++;
    if (tag === "FORM") comp.forms++;
    if (tag === "IMG" || tag === "PICTURE") comp.images++;
    if (tag === "VIDEO") comp.videos++;
    if (tag === "svg" || tag === "SVG") { if (rect.width <= 48 && rect.height <= 48) comp.icons++; }
    if (tag === "TABLE") comp.tables++;
    if ((tag === "UL" || tag === "OL") && !el.closest("nav")) comp.lists++;
    if (role === "dialog" || tag === "DIALOG") comp.dialogs++;
    if (role === "tablist") comp.tabs++;
    if (tag === "DETAILS") comp.accordions++;
    if (tag === "NAV" || role === "navigation") { comp.navs++; if (!comp.navLinks) comp.navLinks = el.querySelectorAll("a").length; }
    if (tag === "HEADER" || role === "banner") comp.headers++;
    if (tag === "FOOTER" || role === "contentinfo") comp.footers++;
    if (tag === "ASIDE" || role === "complementary") comp.asides++;
    if (tag === "MAIN" || role === "main") comp.mains++;
    if (tag === "SECTION") comp.sections++;
    if (r > 0 && (cs.boxShadow !== "none" || pxNum(cs.borderTopWidth) > 0 || (bgKey && bgKey !== pageBg)) && rect.width >= 140 && rect.height >= 80 && rect.width < window.innerWidth * 0.9 && el.querySelector("h1,h2,h3,h4,h5,h6,img,p")) comp.cards++;
    if (txtLen && txtLen <= 16 && r > 0 && bgKey && rect.height <= 32 && !el.children.length && tag !== "BUTTON" && tag !== "A") comp.badges++;
  }

  // ---- colour roles
  const bgList = mergeColors(top(bg, 30));
  const textList = mergeColors(top(text, 30));
  const background = bgList.length ? bgList[0][0] : pageBg;
  const surface = (bgList.find(([h]) => dist(h, background) >= 14) || [null])[0];
  const bgRgb = hexRgb(background);
  const cOn = (h) => contrastRatio(hexRgb(h), bgRgb);
  // Body text: the most used colour that reads strongly on the background
  // (secondary greys often cover more characters than the main ink).
  const strong = textList.filter(([h]) => cOn(h) >= 7);
  const textMain = (strong[0] || textList.find(([h]) => cOn(h) >= 3) || textList[0] || [null])[0];
  // Muted text: another neutral, weaker than the main ink but still visible.
  const textMuted = (textList.find(([h]) => textMain && h !== textMain && dist(h, textMain) >= 20 && saturation(h) < 30 && cOn(h) >= 2 && cOn(h) < cOn(textMain)) || [null])[0];
  const btnBgs = new Map();
  for (const b of comp.buttons) if (b.bg && dist(b.bg, background) >= 20) inc(btnBgs, b.bg);
  const saturated = mergeColors([...top(bg, 30), ...top(text, 30), ...top(linkColors, 10)]).filter(([h]) => saturation(h) >= 35 && luminance(hexRgb(h)) > 0.02 && luminance(hexRgb(h)) < 0.9);
  const primary = (top(btnBgs, 1)[0] || saturated[0] || [null])[0];
  const link = (top(linkColors, 1)[0] || [null])[0];
  const accent = (saturated.find(([h]) => primary && dist(h, primary) >= 60 && (!link || dist(h, link) >= 30)) || [null])[0];
  const borderMain = (top(border, 1)[0] || [null])[0];
  const roles = [
    ["Background", background, "page background"],
    surface && ["Surface", surface, "cards, panels and sections"],
    textMain && ["Text", textMain, "body copy"],
    textMuted && ["Muted text", textMuted, "secondary copy, captions"],
    primary && ["Primary", primary, "buttons and key actions"],
    link && ["Link", link, "inline links"],
    accent && ["Accent", accent, "highlights and decoration"],
    borderMain && ["Border", borderMain, "dividers and outlines"],
  ].filter(Boolean).map(([role, hex, use]) => ({ role, hex, use, contrast: round(contrastRatio(hexRgb(hex), bgRgb), 2) }));
  const palette = mergeColors([...bgList, ...textList, ...mergeColors(top(border, 10)).map(([h, n]) => [h, n * 40])]).slice(0, 14).map(([hex]) => hex);

  // ---- typography
  const famList = top(families, 6).map(([f]) => f);
  const headingFamily = (byTag.H1 || byTag.H2 || byTag.H3 || {}).family || famList[0] || null;
  const bodyFamily = (byTag.P || byTag.BODY || {}).family || famList[0] || null;
  const monoFamily = (byTag.CODE || {}).family || null;
  const sizeList = top(sizes, 12).map(([s, n]) => ({ size: s, n })).sort((a, b) => b.size - a.size);
  const baseSize = (byTag.P || byTag.BODY || {}).size || (top(sizes, 1)[0] || [16])[0];
  const hs = HEADINGS.map((h) => byTag[h] && byTag[h].size).filter(Boolean);
  let ratio = null;
  if (hs.length >= 2) {
    const steps = [];
    for (let i = 1; i < hs.length; i++) if (hs[i] > 0 && hs[i - 1] > hs[i]) steps.push(hs[i - 1] / hs[i]);
    if (steps.length) ratio = round(steps.reduce((a, b) => a + b, 0) / steps.length, 3);
  }

  // ---- spacing
  const spacingVals = top(spacing, 40);
  const totalSp = spacingVals.reduce((a, [, n]) => a + n, 0) || 1;
  const share = (u) => spacingVals.filter(([v]) => v % u === 0).reduce((a, [, n]) => a + n, 0) / totalSp;
  const unit = share(8) >= 0.6 ? 8 : share(4) >= 0.6 ? 4 : null;
  const spacingScale = spacingVals.slice(0, 12).map(([v]) => v).sort((a, b) => a - b);

  const lum = luminance(bgRgb);
  return {
    url: location.href,
    title: document.title || "",
    scanned,
    theme: lum < 0.2 ? "dark" : "light",
    viewport: { w: window.innerWidth, h: window.innerHeight },
    colors: { roles, palette },
    typography: {
      headingFamily, bodyFamily, monoFamily, families: famList, baseSize, ratio,
      scale: sizeList, weights: top(weights, 6).map(([w]) => w).sort((a, b) => a - b),
      styles: Object.fromEntries(["H1", "H2", "H3", "H4", "H5", "H6", "P", "SMALL", "BUTTON", "A", "CODE"].filter((t) => byTag[t]).map((t) => [t.toLowerCase(), byTag[t]])),
    },
    spacing: { unit, unitShare: unit ? round(share(unit) * 100) : null, scale: spacingScale },
    radii: top(radii, 6).map(([r, n]) => ({ value: r === "9999" ? "9999px (pill)" : `${r}px`, n })),
    shadows: top(shadows, 5).map(([s, n]) => ({ value: s, n })),
    layout: {
      flex, grid,
      gridColumns: top(gridCols, 4).map(([c, n]) => ({ columns: c, n })),
      maxWidth: (top(maxWidths, 1)[0] || [null])[0],
      breakpoints: mediaBreakpoints(),
      landmarks: { header: comp.headers, nav: comp.navs, main: comp.mains, aside: comp.asides, footer: comp.footers, sections: comp.sections },
    },
    components: comp,
    tokens: rootTokens(),
  };
}
