import { state } from '../state.js';
import { openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { escapeHTML, copyText } from '../utils.js';
import { SIGNATURES, globalPaths } from './tech-signatures.js';

// Signature-based technology detection. Content scripts run in an isolated
// world and cannot see page globals (window.React, jQuery.fn.jquery), so
// those are read by a MAIN-world probe that the background service worker
// runs with chrome.scripting.executeScript. The probe returns only
// primitive strings. When the probe is unavailable or times out, detection
// falls back to DOM markers, script/style URLs, meta tags and stylesheets.

const PROBE_TIMEOUT = 1500;

// Asks the background to read page globals. Resolves to { path: "value" }
// (only paths that exist), or {} on any failure.
function probeGlobals(paths) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v || {}); } };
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

// Custom property prefixes declared in readable stylesheets.
function cssVarPrefixes(prefixes) {
  const found = new Set();
  let budget = 20000;
  const visit = (rules) => {
    for (let i = 0; i < rules.length && budget > 0 && found.size < prefixes.length; i++) {
      budget--;
      const r = rules[i];
      // Some rule types (e.g. @position-try) report a style length whose
      // indexed entries are undefined, so every entry is type-checked.
      const style = r.style;
      if (style && typeof style.length === "number") {
        for (let j = 0; j < style.length; j++) {
          const p = style[j];
          if (typeof p !== "string" || !p.startsWith("--")) continue;
          for (const pre of prefixes) if (p.startsWith(pre)) found.add(pre);
        }
      }
      let inner = null;
      try { inner = r.cssRules; } catch (e) { inner = null; }
      if (inner && inner.length) visit(inner);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    let rules = null;
    try { rules = sheet.cssRules; } catch (e) { continue; } // cross-origin
    try { if (rules) visit(rules); } catch (e) { /* unreadable sheet: skip it */ }
  }
  return found;
}

export function detectTechnologies(globals = {}) {
  const scripts = Array.from(document.scripts).map((s) => s.src).filter(Boolean);
  const links = Array.from(document.querySelectorAll("link[href]")).map((l) => l.href);
  const generator = (document.querySelector('meta[name="generator"]')?.content || "").trim();
  const cssPrefixes = [];
  for (const s of SIGNATURES) for (const c of s.checks) if (c.cssVar) cssPrefixes.push(c.cssVar);
  const vars = cssVarPrefixes(cssPrefixes);
  const has = (sel) => { try { return document.querySelector(sel); } catch (e) { return null; } };

  const results = [];
  for (const sig of SIGNATURES) {
    const signals = [];
    let version = "";
    const takeVersion = (v) => { if (!version && v && /\d/.test(v)) version = String(v).slice(0, 32); };
    for (const c of sig.checks) {
      if (c.script || c.link) {
        const list = c.script ? scripts : links;
        const rx = c.script || c.link;
        for (const u of list) {
          const m = rx.exec(u);
          if (m) { signals.push(c.script ? "script URL" : "stylesheet URL"); takeVersion(m[1]); break; }
        }
      } else if (c.meta) {
        if (!generator) continue;
        const m = c.meta.exec(generator);
        if (m) { signals.push("generator meta"); takeVersion(m[1]); }
      } else if (c.dom) {
        const el = has(c.dom);
        if (!el) continue;
        if (c.classRe && !Array.from(document.querySelectorAll(c.dom)).slice(0, 200).some((e) => Array.from(e.classList).some((k) => c.classRe.test(k)))) continue;
        signals.push("DOM marker");
        if (c.attr) takeVersion(el.getAttribute(c.attr));
      } else if (c.global) {
        const gv = globals[c.global];
        // "false", "0" and "" mean the global exists but says "not in use".
        if (gv === undefined || gv === "false" || gv === "0" || gv === "") continue;
        signals.push(c.global.startsWith("@") ? "runtime marker" : "JS global");
        if (c.version && globals[c.version] !== undefined) takeVersion(globals[c.version]);
      } else if (c.cssVar) {
        if (vars.has(c.cssVar)) signals.push("CSS variables");
      }
    }
    const unique = Array.from(new Set(signals));
    if (!unique.length || unique.length < (sig.minSignals || 1)) continue;
    results.push({
      name: sig.name,
      category: sig.category,
      icon: sig.icon || "🔹",
      version,
      signals: unique,
      confidence: signals.length >= 2 || version ? "confirmed" : "likely",
    });
  }

  // A detected technology implies the ones it is built on (Next.js runs on
  // React, VitePress on Vue), the way Wappalyzer reports them.
  const byName = new Map(results.map((r) => [r.name, r]));
  for (let i = 0; i < results.length; i++) {
    const sig = SIGNATURES.find((s) => s.name === results[i].name);
    for (const impliedName of (sig && sig.implies) || []) {
      const signal = `implied by ${results[i].name}`;
      const existing = byName.get(impliedName);
      if (existing) {
        if (!existing.signals.includes(signal)) existing.signals.push(signal);
        existing.confidence = "confirmed";
        continue;
      }
      const target = SIGNATURES.find((s) => s.name === impliedName);
      if (!target) continue;
      const r = { name: target.name, category: target.category, icon: target.icon || "🔹", version: "", signals: [signal], confidence: results[i].confidence };
      byName.set(r.name, r);
      results.push(r);
    }
  }
  return { results, generator };
}

export function setupTechStack() {
  const render = (data, probing) => {
    const { results, generator } = data;
    const byCat = new Map();
    for (const r of results) {
      if (!byCat.has(r.category)) byCat.set(r.category, []);
      byCat.get(r.category).push(r);
    }
    const cats = Array.from(byCat.keys()).sort();
    let html = `
      <div class="sdp-row" style="justify-content:space-between; margin-bottom:12px;">
        <div style="font-size: 12px; color:var(--text-secondary);">Identified web technologies (${results.length})</div>
        <button type="button" class="hud-btn" id="ts-copy-list" ${results.length ? "" : "disabled"}>Copy as list</button>
      </div>
      <div id="ts-probe-status" class="sdp-muted" style="margin-bottom:8px;">${probing ? "Reading page scripts…" : ""}</div>`;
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
            <div class="audit-card-desc" style="font-size:12px;">Signals: ${escapeHTML(t.signals.join(", "))}</div>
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
          <div class="audit-card-title">⚙️ Generator meta tag</div>
          <div class="audit-card-desc" style="font-family:monospace;">${escapeHTML(generator)}</div>
        </div>`;
    }
    html += `<div class="sdp-muted" style="margin-top:8px;">"Confirmed" means two or more independent signals or a detected version; "likely" means one signal.</div>`;

    openDrawer("Tech Stack", "Frameworks, libraries and services on this page", html, (slot) => {
      const btn = slot.querySelector("#ts-copy-list");
      if (btn) btn.onclick = () => {
        const text = cats.map((c) => `${c}:\n${byCat.get(c).map((t) => `- ${t.name}${t.version ? " " + t.version : ""} (${t.confidence})`).join("\n")}`).join("\n\n");
        copyText(`Tech stack for ${location.hostname || location.href}\n\n${text}`, showToast, "Copied technology list");
      };
    });
  };

  // Show DOM/URL results right away, then refine with page globals.
  const first = detectTechnologies({});
  render(first, true);
  probeGlobals(globalPaths()).then((globals) => {
    if (state.activeTool !== "tech-stack") return;
    let data = first;
    try {
      if (Object.keys(globals).length) data = detectTechnologies(globals);
    } catch (e) {
      data = first; // keep the DOM/URL results rather than showing nothing
    }
    render(data, false);
  });
}
