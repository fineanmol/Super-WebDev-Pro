import { state } from '../state.js';
import { openDrawer, closeDrawer } from '../ui/drawer.js';
import { ensureHUD } from '../ui/hud.js';
import { showToast } from '../ui/toast.js';
import { showHighlight, hideHighlight, updateInspectorTooltip, isHUDElement } from '../ui/highlight.js';
import { deactivateCurrentTool, trackListener } from '../core/tool-manager.js';
import { formatElementSelector, getFirstFontFamily, hexToRgb, rgbToHsl, extractColor, escapeHTML } from '../utils.js';

export   function setupSeoMeta() {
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

    // Heading outlines
    const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6"));
    const h1Count = headings.filter(h => h.tagName.toLowerCase() === "h1").length;

    let hOutlineHTML = `<div style="max-height: 200px; overflow-y:auto; padding:6px; background:rgba(0,0,0,0.2); border-radius:6px; font-family:monospace; font-size:12px;">`;
    headings.forEach(h => {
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

    // Social preview tags (Open Graph + Twitter cards).
    const metaVal = (sel) => (document.querySelector(sel)?.getAttribute("content") || "").trim();
    const resolveUrl = (v) => { try { return v ? new URL(v, document.baseURI).href : ""; } catch (e) { return v; } };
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
    const missingCore = ["og:title", "og:description", "og:image"].filter(k => !social.find(([n, v]) => n === k && v));
    const socialHTML = `
      <div class="audit-card ${missingCore.length ? 'audit-warning' : 'audit-success'}">
        <div class="audit-card-title">🔗 Open Graph &amp; Twitter Cards (${socialFound.length} tags)</div>
        <div class="audit-card-desc" style="margin-top:4px;">
          ${missingCore.length ? `Missing: ${missingCore.map(escapeHTML).join(", ")}. Shared links will show a generic preview.` : "Core social preview tags are present."}
        </div>
        ${socialFound.length ? `<div style="margin-top:8px; font-family:monospace; font-size:12px; display:flex; flex-direction:column; gap:4px; word-break:break-all;">
          ${socialFound.map(([n, v]) => `<div><span style="color:var(--accent-purple);">${escapeHTML(n)}</span>: ${escapeHTML(v)}</div>`).join("")}
        </div>` : ""}
      </div>
    `;
    const noindex = /noindex|none/i.test(rawRobots);
    const robotsHTML = `
      <div class="audit-card ${noindex ? 'audit-warning' : 'audit-success'}">
        <div class="audit-card-title">🤖 Robots</div>
        <div class="audit-card-desc" style="margin-top:4px; font-family:monospace;">${robots}${robotsTag ? "" : " (no robots meta tag; this is the default)"}</div>
        ${noindex ? `<div class="audit-card-desc" style="margin-top:4px;">Search engines are asked not to index this page.</div>` : ""}
      </div>
    `;
    const canonicalTag = document.querySelector('link[rel="canonical"]');
    const canonicalHTML = `
      <div class="audit-card ${canonicalTag ? 'audit-success' : 'audit-warning'}">
        <div class="audit-card-title">🧭 Canonical URL</div>
        <div class="audit-card-desc" style="margin-top:4px; font-family:monospace; word-break:break-all;">${canonicalTag ? canonical : "No canonical link tag (search engines will pick one)."}</div>
      </div>
    `;
    const htmlLang = document.documentElement.getAttribute("lang") || "";

    const seoHTML = `
      <div style="font-size:12px; color:var(--text-secondary); margin-bottom:14px;">Webpage SEO diagnostics audit:</div>
      
      <!-- Title Card -->
      <div class="audit-card ${hasTitle && rawTitle.length <= 60 ? 'audit-success' : 'audit-warning'}">
        <div class="audit-card-title">📝 Page Title (${hasTitle ? rawTitle.length : 0} chars)</div>
        <div class="audit-card-desc" style="font-weight:600; color:var(--text-primary); margin-top:4px;">${title}</div>
      </div>

      <!-- Description Card -->
      <div class="audit-card ${rawDesc.startsWith("No") ? 'audit-warning' : 'audit-success'}">
        <div class="audit-card-title">🏷️ Meta Description (${rawDesc.length} chars)</div>
        <div class="audit-card-desc" style="margin-top:4px;">${desc}</div>
      </div>

      <!-- Link visual mock preview -->
      <div style="margin-bottom:16px;">
        <span style="font-size:12px; color:var(--text-secondary);">Google Search Preview:</span>
        <div class="seo-preview-box">
          <div class="seo-preview-url">${canonical}</div>
          <h3 class="seo-preview-title">${title}</h3>
          <p class="seo-preview-desc">${rawDesc.length > 150 ? desc.slice(0,147)+'...' : desc}</p>
        </div>
      </div>

      <!-- Headings Count Warnings -->
      <div class="audit-card ${h1Count === 1 ? 'audit-success' : 'audit-warning'}">
        <div class="audit-card-title">📐 Heading Hierarchy</div>
        <div class="audit-card-desc" style="margin-top:4px;">
          Detected <b>${h1Count}</b> H1 tag(s). ${h1Count === 0 ? "Warning: Page needs exactly one H1 tag!" : h1Count > 1 ? "Warning: Page has multiple H1 tags." : "Heading configuration is healthy."}
        </div>
        <div style="margin-top:8px;">Outline Tree:</div>
        ${hOutlineHTML}
      </div>

      ${canonicalHTML}
      ${robotsHTML}
      ${socialHTML}

      <div class="audit-card ${htmlLang ? 'audit-success' : 'audit-warning'}">
        <div class="audit-card-title">🌐 Document language</div>
        <div class="audit-card-desc" style="margin-top:4px;">${htmlLang ? `&lt;html lang="${escapeHTML(htmlLang)}"&gt;` : "Missing lang attribute on &lt;html&gt;."}</div>
      </div>
    `;

    openDrawer("SEO Meta", "SEO tags diagnostics", seoHTML);
  }

  // ==========================================
  // NEW FEATURE 3: ACCESSIBILITY (a11y) AUDIT
  // ==========================================

