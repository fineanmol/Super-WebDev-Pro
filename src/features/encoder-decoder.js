// Encoder / Decoder: Base64 (standard and URL-safe), URL, HTML entities, hex
// and Unicode escapes both ways; MD5 / SHA hashes; JWT inspection with
// expiry; UUID v4 and timestamp conversion. All local.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { sendBg } from "../core/bg.js";
import { utShell, h, copy, segKeys, selectSeg, debounce, relTime, storageGet, storageSet } from "./util/ui.js";
import { CODECS, decodeJwt, parseTimestamp, uuidV4, utf8Bytes, toHex } from "./util/codecs.js";
import { md5 } from "./util/md5.js";

const TABS = [["codec", "Encode"], ["hash", "Hash"], ["jwt", "JWT"], ["gen", "UUID & time"]];
const HASHES = [["md5", "MD5"], ["sha1", "SHA-1"], ["sha256", "SHA-256"], ["sha512", "SHA-512"]];
const SUBTLE = { sha1: "SHA-1", sha256: "SHA-256", sha512: "SHA-512" };
const PREFS_KEY = "encoderDecoderPrefs";

async function hashText(algo, text) {
  if (algo === "md5") return md5(utf8Bytes(text));
  // SubtleCrypto exists only in secure contexts; on plain http pages the
  // service worker computes it.
  if (globalThis.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest(SUBTLE[algo], utf8Bytes(text));
    return toHex(new Uint8Array(buf));
  }
  return sendBg("util:hash", { algo, text });
}

const CSS = `
  .ed-pane { display: flex; flex-direction: column; gap: 12px; }
  .ed-dir { max-width: 180px; }
  .ed-hash-row { display: grid; grid-template-columns: 64px 1fr auto; align-items: center; gap: 6px; }
  .ed-hash-row .ut-out { padding: 5px 7px; max-height: none; }
  .ed-claims td:first-child { color: var(--text-secondary); white-space: nowrap; word-break: normal; }
  .ed-ts-row { display: grid; grid-template-columns: 96px 1fr auto; gap: 6px; align-items: center; }
  .ed-ts-row .ut-out { padding: 5px 7px; }
  .ed-json { max-height: 180px; }
  .ed-json .k { color: #7dd3fc; } .ed-json .s { color: #bbf7d0; } .ed-json .n { color: #fde68a; } .ed-json .b { color: #f9a8d4; }
`;

// Pretty JSON with escaped, lightly coloured tokens.
function jsonHTML(obj) {
  const text = JSON.stringify(obj, null, 2);
  return h(text).replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)?|\b(true|false|null)\b|(?<![#\w&])(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi, (m, str, colon, bool, num) => {
    if (str) return colon ? `<span class="k">${str}</span>${colon}` : `<span class="s">${str}</span>`;
    if (bool) return `<span class="b">${bool}</span>`;
    return `<span class="n">${num}</span>`;
  });
}

export async function setupEncoderDecoder() {
  const prefs = (await storageGet(PREFS_KEY, {})) || {};
  if (state.activeTool !== "encoder-decoder") return;
  const codec = CODECS[prefs.codec] ? prefs.codec : "base64";
  const tab0 = TABS.some(([id]) => id === prefs.tab) ? prefs.tab : "codec";

  const html = utShell(`
    <div class="ut-seg" role="tablist" aria-label="Mode" id="ed-tabs">${TABS.map(([id, l]) => `<button type="button" role="tab" id="ed-tab-${id}" data-tab="${id}" aria-selected="${id === tab0}" tabindex="${id === tab0 ? 0 : -1}">${l}</button>`).join("")}</div>

    <section class="ed-pane" data-pane="codec">
      <div class="ut-card">
        <div class="ut-row">
          <select class="ut-select grow" id="ed-codec" aria-label="Format">${Object.entries(CODECS).map(([k, c]) => `<option value="${k}"${k === codec ? " selected" : ""}>${h(c.label)}</option>`).join("")}</select>
        </div>
        <div class="ut-seg ed-dir" role="group" aria-label="Direction" id="ed-dir">
          <button type="button" data-dir="enc" aria-pressed="${prefs.dir !== "dec"}" id="ed-dir-enc">Encode</button>
          <button type="button" data-dir="dec" aria-pressed="${prefs.dir === "dec"}" id="ed-dir-dec">Decode</button>
        </div>
        <label class="ut-label">Input<textarea class="ut-textarea mono" id="ed-input" rows="4" spellcheck="false" placeholder="Type or paste text…"></textarea></label>
        <div class="ut-error" id="ed-error" role="alert"></div>
        <label class="ut-label">Output<textarea class="ut-textarea mono" id="ed-output" rows="4" readonly spellcheck="false"></textarea></label>
        <div class="ut-row">
          <button type="button" class="ut-btn primary" id="ed-copy">Copy output</button>
          <button type="button" class="ut-btn" id="ed-swap" title="Use the output as input and flip direction (Ctrl+Enter)">⇅ Swap</button>
          <button type="button" class="ut-btn" id="ed-clear">Clear</button>
        </div>
        <div class="ut-muted" id="ed-stats" aria-live="polite"></div>
      </div>
    </section>

    <section class="ed-pane" data-pane="hash" hidden>
      <div class="ut-card">
        <label class="ut-label">Text to hash (UTF-8)<textarea class="ut-textarea mono" id="ed-hash-input" rows="3" spellcheck="false"></textarea></label>
        <label class="ut-label inline"><input type="checkbox" id="ed-hash-upper"> Uppercase hex</label>
        <div class="ut-list" id="ed-hash-list">${HASHES.map(([id, l]) => `<div class="ed-hash-row"><span class="ut-badge teal">${l}</span><div class="ut-out" id="ed-hash-${id}">–</div><button type="button" class="ut-btn small" data-copy-hash="${id}" aria-label="Copy ${l}">Copy</button></div>`).join("")}</div>
        <label class="ut-label">Compare with a known hash<input class="ut-input mono" id="ed-hash-compare" spellcheck="false" placeholder="Paste a hash to check it matches"></label>
        <div id="ed-hash-match" aria-live="polite"></div>
      </div>
    </section>

    <section class="ed-pane" data-pane="jwt" hidden>
      <div class="ut-card">
        <label class="ut-label">JSON Web Token<textarea class="ut-textarea mono" id="ed-jwt" rows="4" spellcheck="false" placeholder="eyJhbGciOi…"></textarea></label>
        <div class="ut-error" id="ed-jwt-error" role="alert"></div>
        <div id="ed-jwt-out"></div>
        <div class="ut-muted">Decoded locally. The signature is not verified: never trust a token's claims without checking it on the server.</div>
      </div>
    </section>

    <section class="ed-pane" data-pane="gen" hidden>
      <div class="ut-card">
        <div class="ut-card-title">UUID v4</div>
        <div class="ut-row">
          <label class="ut-label inline">How many <input class="ut-input" id="ed-uuid-count" type="number" min="1" max="100" value="1" style="width:64px"></label>
          <label class="ut-label inline"><input type="checkbox" id="ed-uuid-upper"> Uppercase</label>
          <label class="ut-label inline"><input type="checkbox" id="ed-uuid-nodash"> No dashes</label>
        </div>
        <div class="ut-out" id="ed-uuid-out"></div>
        <div class="ut-row"><button type="button" class="ut-btn primary" id="ed-uuid-gen">Generate</button><button type="button" class="ut-btn" id="ed-uuid-copy">Copy</button></div>
      </div>
      <div class="ut-card">
        <div class="ut-card-title">Timestamp converter</div>
        <div class="ut-row">
          <input class="ut-input mono grow" id="ed-ts-input" spellcheck="false" placeholder="1700000000, ms, or a date">
          <button type="button" class="ut-btn" id="ed-ts-now">Now</button>
        </div>
        <div class="ut-error" id="ed-ts-error" role="alert"></div>
        <div class="ut-list" id="ed-ts-out"></div>
      </div>
    </section>
  `, CSS);

  openDrawer(toolName("encoder-decoder"), "Base64, URL, hashes, JWT and more", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    let dir = prefs.dir === "dec" ? "dec" : "enc";
    const save = () => storageSet(PREFS_KEY, { codec: $("#ed-codec").value, dir, tab: currentTab });

    // Tabs
    let currentTab = tab0;
    const tabs = $("#ed-tabs");
    const showTab = (btn) => {
      currentTab = btn.dataset.tab;
      selectSeg(tabs, btn);
      slot.querySelectorAll(".ed-pane").forEach((p) => { p.hidden = p.dataset.pane !== currentTab; });
      save();
    };
    tabs.addEventListener("click", (e) => { const b = e.target.closest("button[data-tab]"); if (b) showTab(b); });
    segKeys(tabs, showTab);
    showTab($(`#ed-tab-${tab0}`));

    // Encode / decode
    const input = $("#ed-input"), output = $("#ed-output"), err = $("#ed-error");
    function runCodec() {
      const c = CODECS[$("#ed-codec").value];
      const text = input.value;
      err.textContent = "";
      input.removeAttribute("aria-invalid");
      if (!text) { output.value = ""; $("#ed-stats").textContent = ""; return; }
      try {
        output.value = dir === "enc" ? c.enc(text) : c.dec(text);
      } catch (e) {
        output.value = "";
        err.textContent = e.message;
        input.setAttribute("aria-invalid", "true");
      }
      $("#ed-stats").textContent = `${text.length} → ${output.value.length} characters`;
    }
    const setDir = (d) => {
      dir = d;
      $("#ed-dir").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.dir === d)));
      runCodec(); save();
    };
    $("#ed-dir").addEventListener("click", (e) => { const b = e.target.closest("button[data-dir]"); if (b) setDir(b.dataset.dir); });
    $("#ed-codec").addEventListener("change", () => { runCodec(); save(); });
    input.addEventListener("input", runCodec);
    const swap = () => {
      if (!output.value) return;
      input.value = output.value;
      setDir(dir === "enc" ? "dec" : "enc");
    };
    $("#ed-swap").addEventListener("click", swap);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); swap(); } });
    $("#ed-clear").addEventListener("click", () => { input.value = ""; runCodec(); input.focus(); });
    $("#ed-copy").addEventListener("click", () => { if (output.value) copy(output.value, "Output copied"); });

    // Hashes
    let hashSeq = 0;
    const hashes = {};
    async function runHashes() {
      const seq = ++hashSeq;
      const text = $("#ed-hash-input").value;
      const upper = $("#ed-hash-upper").checked;
      for (const [id] of HASHES) {
        let v;
        try { v = await hashText(id, text); } catch (e) { v = `Error: ${e.message}`; }
        if (seq !== hashSeq) return;
        hashes[id] = upper && !v.startsWith("Error") ? v.toUpperCase() : v;
        $(`#ed-hash-${id}`).textContent = hashes[id];
      }
      compareHash();
    }
    function compareHash() {
      const want = $("#ed-hash-compare").value.trim().toLowerCase();
      const box = $("#ed-hash-match");
      if (!want) { box.innerHTML = ""; return; }
      const hit = HASHES.find(([id]) => (hashes[id] || "").toLowerCase() === want);
      box.innerHTML = hit ? `<div class="ut-ok">Matches the ${h(hit[1])} hash.</div>` : `<div class="ut-error">No match with any of the hashes above.</div>`;
    }
    const runHashesSoon = debounce(runHashes, 150);
    $("#ed-hash-input").addEventListener("input", runHashesSoon);
    $("#ed-hash-upper").addEventListener("change", runHashes);
    $("#ed-hash-compare").addEventListener("input", compareHash);
    $("#ed-hash-list").addEventListener("click", (e) => {
      const b = e.target.closest("[data-copy-hash]");
      if (b && hashes[b.dataset.copyHash]) copy(hashes[b.dataset.copyHash], `${b.getAttribute("aria-label").replace("Copy ", "")} copied`);
    });
    runHashes();

    // JWT
    function runJwt() {
      const raw = $("#ed-jwt").value.trim();
      const out = $("#ed-jwt-out"), jerr = $("#ed-jwt-error");
      jerr.textContent = ""; out.innerHTML = "";
      if (!raw) { out.innerHTML = `<div class="ut-empty">Paste a token to see its header, claims and expiry.</div>`; return; }
      let jwt;
      try { jwt = decodeJwt(raw); } catch (e) { jerr.textContent = e.message; return; }
      const p = jwt.payload || {};
      const now = Date.now();
      let status = "";
      if (typeof p.exp === "number") {
        status = p.exp * 1000 < now
          ? `<span class="ut-badge rose" id="ed-jwt-status">Expired ${h(relTime(p.exp * 1000))}</span>`
          : `<span class="ut-badge teal" id="ed-jwt-status">Valid, expires ${h(relTime(p.exp * 1000))}</span>`;
      } else {
        status = `<span class="ut-badge amber" id="ed-jwt-status">No expiry (exp) claim</span>`;
      }
      if (typeof p.nbf === "number" && p.nbf * 1000 > now) status += ` <span class="ut-badge amber">Not valid until ${h(relTime(p.nbf * 1000))}</span>`;
      const timeClaims = ["exp", "iat", "nbf", "auth_time"].filter((k) => typeof p[k] === "number");
      const known = { iss: "Issuer", sub: "Subject", aud: "Audience", jti: "Token ID", scope: "Scope" };
      const rows = [
        ...Object.keys(known).filter((k) => p[k] !== undefined).map((k) => [`${k} · ${known[k]}`, Array.isArray(p[k]) ? p[k].join(", ") : String(p[k])]),
        ...timeClaims.map((k) => [k, `${new Date(p[k] * 1000).toISOString().replace(".000Z", "Z")} (${relTime(p[k] * 1000)})`]),
      ];
      out.innerHTML = `
        <div class="ut-row" style="margin-bottom:8px">${status}<span class="ut-badge blue">${h(jwt.header.alg || "no alg")}</span>${jwt.header.typ ? `<span class="ut-badge">${h(jwt.header.typ)}</span>` : ""}</div>
        ${rows.length ? `<table class="ut-table ed-claims" id="ed-jwt-claims"><tbody>${rows.map(([k, v]) => `<tr><td>${h(k)}</td><td>${h(v)}</td></tr>`).join("")}</tbody></table>` : ""}
        <div class="ut-card-title" style="margin-top:8px">Header <button type="button" class="ut-btn small" data-copy-json="header">Copy</button></div>
        <pre class="ut-out ed-json" id="ed-jwt-header">${jsonHTML(jwt.header)}</pre>
        <div class="ut-card-title" style="margin-top:8px">Payload <button type="button" class="ut-btn small" data-copy-json="payload">Copy</button></div>
        <pre class="ut-out ed-json" id="ed-jwt-payload">${jsonHTML(jwt.payload)}</pre>
      `;
      out.querySelectorAll("[data-copy-json]").forEach((b) => b.addEventListener("click", () => copy(JSON.stringify(jwt[b.dataset.copyJson], null, 2), `${b.dataset.copyJson === "header" ? "Header" : "Payload"} copied`)));
    }
    $("#ed-jwt").addEventListener("input", runJwt);
    runJwt();

    // UUIDs
    const genUuids = () => {
      const n = Math.min(100, Math.max(1, parseInt($("#ed-uuid-count").value, 10) || 1));
      const list = Array.from({ length: n }, () => {
        let u = uuidV4();
        if ($("#ed-uuid-nodash").checked) u = u.replace(/-/g, "");
        return $("#ed-uuid-upper").checked ? u.toUpperCase() : u;
      });
      $("#ed-uuid-out").textContent = list.join("\n");
    };
    $("#ed-uuid-gen").addEventListener("click", genUuids);
    ["#ed-uuid-upper", "#ed-uuid-nodash"].forEach((id) => $(id).addEventListener("change", genUuids));
    $("#ed-uuid-count").addEventListener("keydown", (e) => { if (e.key === "Enter") genUuids(); });
    $("#ed-uuid-copy").addEventListener("click", () => { const t = $("#ed-uuid-out").textContent; if (t) copy(t, "UUID copied"); });
    genUuids();

    // Timestamps
    function runTs() {
      const box = $("#ed-ts-out"), terr = $("#ed-ts-error");
      terr.textContent = ""; box.innerHTML = "";
      let r;
      try { r = parseTimestamp($("#ed-ts-input").value); } catch (e) { terr.textContent = e.message; return; }
      if (!r) { box.innerHTML = `<div class="ut-empty">Enter a Unix time (seconds or ms) or a date.</div>`; return; }
      const d = new Date(r.ms);
      if (Number.isNaN(d.getTime())) { terr.textContent = "That time is out of range."; return; }
      const rows = [
        ["ISO 8601", d.toISOString()],
        ["UTC", d.toUTCString()],
        ["Local", d.toLocaleString(undefined, { dateStyle: "full", timeStyle: "long" })],
        ["Unix (s)", String(Math.floor(r.ms / 1000))],
        ["Unix (ms)", String(Math.round(r.ms))],
        ["Relative", relTime(r.ms)],
      ];
      box.innerHTML = `<div class="ut-muted">Read as ${h(r.unit)}.</div>` + rows.map(([k, v], i) => `<div class="ed-ts-row"><span class="ut-muted">${h(k)}</span><div class="ut-out" data-ts="${i}">${h(v)}</div><button type="button" class="ut-btn small" data-copy-ts="${i}" aria-label="Copy ${h(k)}">Copy</button></div>`).join("");
      box.querySelectorAll("[data-copy-ts]").forEach((b) => b.addEventListener("click", () => copy(rows[+b.dataset.copyTs][1], `${rows[+b.dataset.copyTs][0]} copied`)));
    }
    $("#ed-ts-input").addEventListener("input", runTs);
    $("#ed-ts-now").addEventListener("click", () => { $("#ed-ts-input").value = String(Math.floor(Date.now() / 1000)); runTs(); });
    runTs();

    registerCleanup(() => { runHashesSoon.cancel(); hashSeq++; });
  });
}
