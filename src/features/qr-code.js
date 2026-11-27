// QR Code: make a QR code for this page, any text, a Wi-Fi network, a contact
// card or an email, with size, quiet zone, error correction and colours.
// Download as PNG or SVG, or copy the image or its text. Encoding is done by
// the bundled MIT "qrcode-generator" library; nothing leaves the browser.
import qrcode from "qrcode-generator";
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { parseAnyColor, contrastRatio } from "../utils.js";
import { utShell, h, copy, downloadFile, segKeys, selectSeg, debounce, storageGet, storageSet } from "./util/ui.js";

// Encode text as UTF-8 bytes (the library's default is Latin-1 only).
qrcode.stringToBytes = (s) => Array.from(new TextEncoder().encode(s));

const MODES = [
  ["url", "URL"], ["text", "Text"], ["wifi", "Wi-Fi"], ["vcard", "Contact"], ["email", "Email"],
];
const ECC = [["L", "Low 7%"], ["M", "Medium 15%"], ["Q", "Quartile 25%"], ["H", "High 30%"]];
const PREFS_KEY = "qrCodePrefs";

// Wi-Fi and MECARD style escaping: \ ; , : " are backslash-escaped.
const wifiEsc = (s) => String(s).replace(/([\\;,:"])/g, "\\$1");
// vCard 3.0 text escaping.
const vcEsc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");

export function buildPayload(mode, f) {
  switch (mode) {
    case "url": return f.url.trim();
    case "text": return f.text;
    case "wifi": {
      if (!f.ssid) return "";
      const t = f.sec === "nopass" ? "nopass" : f.sec;
      let s = `WIFI:T:${t};S:${wifiEsc(f.ssid)};`;
      if (t !== "nopass" && f.pass) s += `P:${wifiEsc(f.pass)};`;
      if (f.hidden) s += "H:true;";
      return s + ";";
    }
    case "vcard": {
      if (!f.vname && !f.vphone && !f.vemail) return "";
      const parts = f.vname.trim().split(/\s+/);
      const last = parts.length > 1 ? parts.pop() : "";
      const first = parts.join(" ");
      const lines = ["BEGIN:VCARD", "VERSION:3.0", `N:${vcEsc(last)};${vcEsc(first)};;;`, `FN:${vcEsc(f.vname.trim())}`];
      if (f.vorg) lines.push(`ORG:${vcEsc(f.vorg)}`);
      if (f.vtitle) lines.push(`TITLE:${vcEsc(f.vtitle)}`);
      if (f.vphone) lines.push(`TEL;TYPE=CELL:${vcEsc(f.vphone)}`);
      if (f.vemail) lines.push(`EMAIL:${vcEsc(f.vemail)}`);
      if (f.vurl) lines.push(`URL:${vcEsc(f.vurl)}`);
      lines.push("END:VCARD");
      return lines.join("\r\n");
    }
    case "email": {
      if (!f.eto) return "";
      const q = [];
      if (f.esub) q.push(`subject=${encodeURIComponent(f.esub)}`);
      if (f.ebody) q.push(`body=${encodeURIComponent(f.ebody)}`);
      return `mailto:${f.eto.trim().split(/[\s,;]+/).map(encodeURIComponent).join(",")}${q.length ? "?" + q.join("&") : ""}`;
    }
  }
  return "";
}

function makeQr(payload, ecc) {
  const qr = qrcode(0, ecc);
  qr.addData(payload, "Byte");
  qr.make();
  return qr;
}

function svgOf(qr, { margin, fg, bg, size }) {
  const n = qr.getModuleCount();
  const total = n + margin * 2;
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${bg}"/><path fill="${fg}" d="${d}"/></svg>\n`;
}

function drawCanvas(canvas, qr, { margin, fg, bg, size }) {
  const n = qr.getModuleCount();
  const total = n + margin * 2;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = fg;
  const cell = size / total;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue;
      // Snap to whole pixels so neighbouring modules never leave hairlines.
      const x0 = Math.round((c + margin) * cell), y0 = Math.round((r + margin) * cell);
      const x1 = Math.round((c + margin + 1) * cell), y1 = Math.round((r + margin + 1) * cell);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }
}

const CSS = `
  .qr-preview { display: flex; justify-content: center; align-items: center; padding: 10px; border-radius: 12px; background: repeating-conic-gradient(rgba(255,255,255,0.05) 0 25%, transparent 0 50%) 0 0/16px 16px; min-height: 120px; }
  .qr-preview canvas { width: 200px; height: 200px; image-rendering: pixelated; border-radius: 4px; box-shadow: 0 4px 18px rgba(0,0,0,0.35); }
  .qr-preview.empty canvas { display: none; }
  .qr-colors input[type="color"] { width: 34px; height: 28px; padding: 0; border: 1px solid rgba(255,255,255,0.2); border-radius: 6px; background: none; cursor: pointer; }
  .qr-range { display: flex; align-items: center; gap: 8px; }
  .qr-range input[type="range"] { flex: 1; accent-color: #5eead4; }
  .qr-range output { min-width: 52px; text-align: right; font-variant-numeric: tabular-nums; }
  .qr-fields[hidden] { display: none; }
`;

export async function setupQrCode() {
  const saved = await storageGet(PREFS_KEY, {}) || {};
  if (state.activeTool !== "qr-code") return;
  const hex = (v, d) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
  const prefs = {
    size: num(saved.size, 128, 1024, 512), margin: num(saved.margin, 0, 10, 4),
    ecc: ["L", "M", "Q", "H"].includes(saved.ecc) ? saved.ecc : "M",
    fg: hex(saved.fg, "#000000"), bg: hex(saved.bg, "#ffffff"),
  };
  const page = location.href;
  const modeBtns = MODES.map(([id, label], i) => `<button type="button" role="tab" id="qr-mode-${id}" data-mode="${id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${label}</button>`).join("");

  const html = utShell(`
    <div class="ut-seg" role="tablist" aria-label="What to encode" id="qr-modes">${modeBtns}</div>

    <div class="ut-card">
      <div class="qr-fields" data-for="url">
        <label class="ut-label">Link
          <input class="ut-input mono" id="qr-url" type="url" spellcheck="false" value="${h(page)}">
        </label>
        <div class="ut-row"><button type="button" class="ut-btn small" id="qr-use-page">Use this page</button><span class="ut-muted">or paste any link</span></div>
      </div>
      <div class="qr-fields" data-for="text" hidden>
        <label class="ut-label">Text
          <textarea class="ut-textarea" id="qr-text" rows="4" placeholder="Anything: a code, a note, a phone number…"></textarea>
        </label>
      </div>
      <div class="qr-fields" data-for="wifi" hidden>
        <label class="ut-label">Network name (SSID)<input class="ut-input" id="qr-ssid" autocomplete="off"></label>
        <label class="ut-label">Password<input class="ut-input" id="qr-pass" type="text" autocomplete="off" spellcheck="false"></label>
        <div class="ut-row">
          <label class="ut-label grow">Security
            <select class="ut-select" id="qr-sec"><option value="WPA">WPA / WPA2 / WPA3</option><option value="WEP">WEP</option><option value="nopass">Open (no password)</option></select>
          </label>
        </div>
        <label class="ut-label inline"><input type="checkbox" id="qr-hidden"> Hidden network</label>
      </div>
      <div class="qr-fields" data-for="vcard" hidden>
        <label class="ut-label">Full name<input class="ut-input" id="qr-vname" autocomplete="off"></label>
        <div class="ut-grid2">
          <label class="ut-label">Phone<input class="ut-input" id="qr-vphone" type="tel"></label>
          <label class="ut-label">Email<input class="ut-input" id="qr-vemail" type="email"></label>
          <label class="ut-label">Company<input class="ut-input" id="qr-vorg"></label>
          <label class="ut-label">Job title<input class="ut-input" id="qr-vtitle"></label>
        </div>
        <label class="ut-label">Website<input class="ut-input" id="qr-vurl" type="url"></label>
      </div>
      <div class="qr-fields" data-for="email" hidden>
        <label class="ut-label">To<input class="ut-input" id="qr-eto" type="email" placeholder="name@example.com"></label>
        <label class="ut-label">Subject<input class="ut-input" id="qr-esub"></label>
        <label class="ut-label">Message<textarea class="ut-textarea" id="qr-ebody" rows="2"></textarea></label>
      </div>
    </div>

    <div class="qr-preview" id="qr-preview"><canvas id="qr-canvas" role="img" aria-label="QR code preview"></canvas><div class="ut-empty" id="qr-empty" hidden></div></div>
    <div class="ut-error" id="qr-error" role="alert"></div>
    <div class="ut-warn" id="qr-warn" role="status"></div>
    <div class="ut-row" style="justify-content:space-between"><span class="ut-muted" id="qr-info" aria-live="polite"></span></div>

    <div class="ut-grid2">
      <button type="button" class="ut-btn primary" id="qr-dl-png">Download PNG</button>
      <button type="button" class="ut-btn" id="qr-dl-svg">Download SVG</button>
      <button type="button" class="ut-btn" id="qr-copy-img">Copy image</button>
      <button type="button" class="ut-btn" id="qr-copy-text">Copy text</button>
    </div>

    <details class="ut-card" id="qr-options" open>
      <summary>Options</summary>
      <label class="ut-label">Image size
        <span class="qr-range"><input type="range" id="qr-size" min="128" max="1024" step="32" value="${prefs.size}"><output id="qr-size-out">${prefs.size}px</output></span>
      </label>
      <label class="ut-label">Quiet zone (margin)
        <span class="qr-range"><input type="range" id="qr-margin" min="0" max="10" step="1" value="${prefs.margin}"><output id="qr-margin-out">${prefs.margin}</output></span>
      </label>
      <label class="ut-label">Error correction
        <select class="ut-select" id="qr-ecc">${ECC.map(([v, l]) => `<option value="${v}"${v === prefs.ecc ? " selected" : ""}>${l}</option>`).join("")}</select>
      </label>
      <div class="ut-row qr-colors">
        <label class="ut-label inline"><input type="color" id="qr-fg" value="${h(prefs.fg)}"> Foreground</label>
        <label class="ut-label inline"><input type="color" id="qr-bg" value="${h(prefs.bg)}"> Background</label>
        <button type="button" class="ut-btn small" id="qr-swap" title="Swap colours">Swap</button>
        <button type="button" class="ut-btn small" id="qr-reset">Reset</button>
      </div>
      <div class="ut-muted">Higher error correction survives smudges and logos but makes the code denser.</div>
    </details>
  `, CSS);

  openDrawer(toolName("qr-code"), "Share anything as a scannable code", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    let mode = "url";
    let current = null; // { qr, payload, opts }

    const fields = () => ({
      url: $("#qr-url").value, text: $("#qr-text").value,
      ssid: $("#qr-ssid").value, pass: $("#qr-pass").value, sec: $("#qr-sec").value, hidden: $("#qr-hidden").checked,
      vname: $("#qr-vname").value, vphone: $("#qr-vphone").value, vemail: $("#qr-vemail").value,
      vorg: $("#qr-vorg").value, vtitle: $("#qr-vtitle").value, vurl: $("#qr-vurl").value,
      eto: $("#qr-eto").value, esub: $("#qr-esub").value, ebody: $("#qr-ebody").value,
    });
    const opts = () => ({
      size: Number($("#qr-size").value), margin: Number($("#qr-margin").value), ecc: $("#qr-ecc").value,
      fg: $("#qr-fg").value, bg: $("#qr-bg").value,
    });
    const EMPTY_HINT = {
      url: "Enter a link to make a code.", text: "Type some text to make a code.", wifi: "Enter the network name.",
      vcard: "Add a name, phone or email.", email: "Enter an email address.",
    };
    const actions = ["#qr-dl-png", "#qr-dl-svg", "#qr-copy-img", "#qr-copy-text"];

    function render() {
      const o = opts();
      $("#qr-size-out").textContent = `${o.size}px`;
      $("#qr-margin-out").textContent = String(o.margin);
      const payload = buildPayload(mode, fields());
      const err = $("#qr-error"), warn = $("#qr-warn"), info = $("#qr-info"), prev = $("#qr-preview"), empty = $("#qr-empty");
      err.textContent = ""; warn.textContent = ""; info.textContent = "";
      current = null;
      if (!payload) {
        prev.classList.add("empty");
        empty.hidden = false;
        empty.textContent = EMPTY_HINT[mode];
      } else {
        try {
          const qr = makeQr(payload, o.ecc);
          drawCanvas($("#qr-canvas"), qr, o);
          prev.classList.remove("empty");
          empty.hidden = true;
          current = { qr, payload, opts: o };
          const n = qr.getModuleCount();
          const bytes = new TextEncoder().encode(payload).length;
          info.textContent = `Version ${(n - 17) / 4} · ${n}×${n} modules · ${bytes} byte${bytes === 1 ? "" : "s"} · level ${o.ecc}`;
        } catch (e) {
          prev.classList.add("empty");
          empty.hidden = true;
          const bytes = new TextEncoder().encode(payload).length;
          err.textContent = `Too long for a QR code at this error correction level (${bytes} bytes). Shorten it or choose a lower level.`;
        }
      }
      if (mode === "url" && payload && !/^[a-z][a-z0-9+.-]*:/i.test(payload)) warn.textContent = "This link has no scheme (https://), so phones may read it as plain text.";
      const fg = parseAnyColor(o.fg), bg = parseAnyColor(o.bg);
      if (fg && bg) {
        const ratio = contrastRatio(fg, bg);
        if (ratio < 3) warn.textContent = `Low contrast between the colours (${ratio.toFixed(1)}:1). Many scanners need a dark code on a light background.`;
        else if ((fg.r + fg.g + fg.b) > (bg.r + bg.g + bg.b)) warn.textContent = "Light-on-dark codes are not read by every scanner app.";
      }
      actions.forEach((id) => { $(id).disabled = !current; });
    }
    const renderSoon = debounce(render, 120);
    const savePrefs = debounce(() => { const o = opts(); storageSet(PREFS_KEY, { size: o.size, margin: o.margin, ecc: o.ecc, fg: o.fg, bg: o.bg }); }, 300);

    const seg = $("#qr-modes");
    const pick = (btn) => {
      mode = btn.dataset.mode;
      selectSeg(seg, btn);
      slot.querySelectorAll(".qr-fields").forEach((f) => { f.hidden = f.dataset.for !== mode; });
      render();
    };
    seg.addEventListener("click", (e) => { const b = e.target.closest("button[data-mode]"); if (b) pick(b); });
    segKeys(seg, pick);

    slot.querySelectorAll(".qr-fields input, .qr-fields textarea, .qr-fields select").forEach((el) => {
      el.addEventListener("input", renderSoon);
      el.addEventListener("change", renderSoon);
    });
    ["#qr-size", "#qr-margin", "#qr-ecc", "#qr-fg", "#qr-bg"].forEach((id) => {
      $(id).addEventListener("input", () => { render(); savePrefs(); });
      $(id).addEventListener("change", () => { render(); savePrefs(); });
    });
    $("#qr-use-page").addEventListener("click", () => { $("#qr-url").value = location.href; render(); });
    $("#qr-swap").addEventListener("click", () => {
      const a = $("#qr-fg").value; $("#qr-fg").value = $("#qr-bg").value; $("#qr-bg").value = a; render(); savePrefs();
    });
    $("#qr-reset").addEventListener("click", () => {
      $("#qr-size").value = 512; $("#qr-margin").value = 4; $("#qr-ecc").value = "M"; $("#qr-fg").value = "#000000"; $("#qr-bg").value = "#ffffff";
      render(); savePrefs();
    });

    const fileBase = () => {
      if (mode === "url") {
        try { return `qr-${new URL(current.payload).hostname.replace(/[^a-z0-9.-]/gi, "") || "link"}`; } catch (e) { return "qr-link"; }
      }
      return `qr-${mode}`;
    };
    const pngBlob = () => new Promise((resolve) => {
      const c = document.createElement("canvas");
      drawCanvas(c, current.qr, current.opts);
      c.toBlob((b) => resolve(b), "image/png");
    });
    $("#qr-dl-png").addEventListener("click", async () => {
      if (!current) return;
      downloadFile(await pngBlob(), `${fileBase()}.png`);
      showToast("QR code saved as PNG");
    });
    $("#qr-dl-svg").addEventListener("click", () => {
      if (!current) return;
      downloadFile(svgOf(current.qr, current.opts), `${fileBase()}.svg`, "image/svg+xml");
      showToast("QR code saved as SVG");
    });
    $("#qr-copy-img").addEventListener("click", async () => {
      if (!current) return;
      try {
        const blob = await pngBlob();
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        showToast("QR image copied");
      } catch (e) {
        showToast("Clipboard access was blocked on this page", "error");
      }
    });
    $("#qr-copy-text").addEventListener("click", () => { if (current) copy(current.payload, "Encoded text copied"); });

    registerCleanup(() => { renderSoon.cancel(); savePrefs.cancel(); });
    render();
  });
}
