// Pure text codecs for the Encoder / Decoder. Every function takes and
// returns strings and throws an Error with a readable message on bad input.
const enc = new TextEncoder();

export function utf8Bytes(s) { return enc.encode(s); }

function bytesToBinary(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return out;
}

// Decodes bytes as UTF-8; when they are not valid UTF-8 the result says so.
function bytesToText(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (e) {
    const err = new Error("The decoded bytes are not UTF-8 text. Hex: " + toHex(bytes).slice(0, 600));
    err.partial = true;
    throw err;
  }
}

export function toHex(bytes, sep = "") {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(sep);
}

export function base64Encode(s, urlSafe = false) {
  const b64 = btoa(bytesToBinary(utf8Bytes(s)));
  return urlSafe ? b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : b64;
}

export function base64ToBytes(s) {
  let t = String(s).replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (/[^A-Za-z0-9+/=]/.test(t)) throw new Error("Not Base64: only A-Z, a-z, 0-9, + / (or - _) and = are allowed.");
  t = t.replace(/=+$/, "");
  if (t.length % 4 === 1) throw new Error("Not Base64: the length is off by one character.");
  t += "=".repeat((4 - (t.length % 4)) % 4);
  const bin = atob(t);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function base64Decode(s) { return bytesToText(base64ToBytes(s)); }

export function urlEncode(s, full = false) { return full ? encodeURI(s) : encodeURIComponent(s); }
export function urlDecode(s, full = false) {
  try {
    const t = full ? s : s.replace(/\+/g, " ");
    return full ? decodeURI(t) : decodeURIComponent(t);
  } catch (e) {
    throw new Error("Malformed percent-encoding (a % must be followed by two hex digits forming valid UTF-8).");
  }
}

const HTML_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function htmlEncode(s, nonAscii = false) {
  let out = s.replace(/[&<>"']/g, (c) => HTML_MAP[c]);
  if (nonAscii) out = out.replace(/[^\x00-\x7e]/gu, (c) => `&#x${c.codePointAt(0).toString(16).toUpperCase()};`);
  return out;
}
export function htmlDecode(s) {
  // A detached <textarea> parses its content as RCDATA: entities are decoded
  // and nothing else is created or run.
  const ta = document.createElement("textarea");
  ta.innerHTML = s;
  return ta.value;
}

export function hexEncode(s, spaced = false) { return toHex(utf8Bytes(s), spaced ? " " : ""); }
export function hexDecode(s) {
  const t = String(s).replace(/0x|\\x|[\s,:]/gi, "");
  if (/[^0-9a-f]/i.test(t)) throw new Error("Not hex: only 0-9 and a-f are allowed (spaces, 0x and \\x are ignored).");
  if (t.length % 2) throw new Error("Not hex: odd number of digits.");
  const bytes = new Uint8Array(t.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(t.substr(i * 2, 2), 16);
  return bytesToText(bytes);
}

export function unicodeEncode(s, all = false) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out += all || c > 0x7e || c < 0x20 ? "\\u" + c.toString(16).padStart(4, "0") : s[i];
  }
  return out;
}
export function unicodeDecode(s) {
  return s
    .replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (m, hx) => {
      const cp = parseInt(hx, 16);
      if (cp > 0x10ffff) throw new Error(`Code point ${m} is out of range.`);
      return String.fromCodePoint(cp);
    })
    .replace(/\\u([0-9a-fA-F]{4})/g, (m, hx) => String.fromCharCode(parseInt(hx, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (m, hx) => String.fromCharCode(parseInt(hx, 16)));
}

export const CODECS = {
  base64: { label: "Base64", enc: (s) => base64Encode(s), dec: base64Decode },
  base64url: { label: "Base64 URL-safe", enc: (s) => base64Encode(s, true), dec: base64Decode },
  url: { label: "URL component", enc: (s) => urlEncode(s), dec: (s) => urlDecode(s) },
  urlfull: { label: "Full URL", enc: (s) => urlEncode(s, true), dec: (s) => urlDecode(s, true) },
  html: { label: "HTML entities", enc: (s) => htmlEncode(s), dec: htmlDecode },
  htmlall: { label: "HTML entities (all non-ASCII)", enc: (s) => htmlEncode(s, true), dec: htmlDecode },
  hex: { label: "Hex (UTF-8 bytes)", enc: (s) => hexEncode(s), dec: hexDecode },
  unicode: { label: "Unicode escapes (\\uXXXX)", enc: (s) => unicodeEncode(s), dec: unicodeDecode },
};

// JWT: header and payload decoded; the signature is NOT verified.
export function decodeJwt(token) {
  const t = String(token).trim().replace(/^Bearer\s+/i, "");
  const parts = t.split(".");
  if (parts.length !== 3 && parts.length !== 5) throw new Error("A JWT has three parts separated by dots (header.payload.signature).");
  if (parts.length === 5) throw new Error("This is an encrypted JWT (JWE); only its header can be read without the key.");
  const part = (p, name) => {
    let text;
    try { text = bytesToText(base64ToBytes(p)); } catch (e) { throw new Error(`The ${name} is not valid Base64URL.`); }
    try { return JSON.parse(text); } catch (e) { throw new Error(`The ${name} is not JSON.`); }
  };
  const header = part(parts[0], "header");
  const payload = part(parts[1], "payload");
  return { header, payload, signature: parts[2] };
}

// Accepts Unix seconds, Unix milliseconds or any date string Date can parse.
export function parseTimestamp(input) {
  const s = String(input).trim();
  if (!s) return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    const ms = Math.abs(n) >= 1e11 ? n : n * 1000;
    return { ms, unit: Math.abs(n) >= 1e11 ? "milliseconds" : "seconds" };
  }
  const ms = Date.parse(s);
  if (Number.isNaN(ms)) throw new Error("Not a date: try 1700000000, 1700000000000 or 2024-05-01T12:00:00Z.");
  return { ms, unit: "date" };
}

export function uuidV4() {
  if (typeof crypto.randomUUID === "function") {
    try { return crypto.randomUUID(); } catch (e) { /* insecure context */ }
  }
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const x = toHex(b);
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
