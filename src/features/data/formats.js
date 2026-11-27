// Export formats for tabular data: rows is an array of arrays of strings,
// the first row being the header when `header` is true.
//
// Everything is built locally; the .xlsx writer below produces a real Office
// Open XML workbook (a stored ZIP), so Excel, Numbers, LibreOffice and Google
// Sheets open it without the "file format does not match" warning that .xls
// (SpreadsheetML) files trigger.

// Cells that a spreadsheet would run as a formula (=, +, -, @, tab, CR)
// unless they are plain numbers. Exports from untrusted pages neutralise
// them with a leading apostrophe when `safe` is on.
const FORMULA_START = /^[=+\-@\t\r]/;
const NUMBERISH = /^[-+]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?%?$/;

export function neutralise(v, safe) {
  const s = v == null ? "" : String(v);
  if (safe && FORMULA_START.test(s) && !NUMBERISH.test(s.trim())) return "'" + s;
  return s;
}

export function toDelimited(rows, delim = ",", { safe = true } = {}) {
  const needsQuote = delim === "\t" ? /["\t\n\r]/ : /[",\n\r]|^\s|\s$/;
  return rows.map((r) => r.map((cell) => {
    let s = neutralise(cell, safe);
    if (delim === "\t" && !/["\n\r]/.test(s)) return s.replace(/\t/g, " ");
    if (needsQuote.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  }).join(delim)).join("\r\n") + "\r\n";
}

export function toCSV(rows, opts) { return toDelimited(rows, ",", opts); }
export function toTSV(rows, opts) { return toDelimited(rows, "\t", opts); }

// Column names: the header row, made unique and non-empty.
export function columnNames(rows, header) {
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const first = header && rows[0] ? rows[0] : [];
  const seen = new Map();
  const out = [];
  for (let i = 0; i < width; i++) {
    let name = String(first[i] || "").replace(/\s+/g, " ").trim() || `Column ${i + 1}`;
    const n = seen.get(name) || 0;
    seen.set(name, n + 1);
    if (n) name = `${name} (${n + 1})`;
    out.push(name);
  }
  return out;
}

export function toJSON(rows, header) {
  if (!header) return JSON.stringify(rows, null, 2) + "\n";
  const cols = columnNames(rows, true);
  const objs = rows.slice(1).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i] == null ? "" : r[i]])));
  return JSON.stringify(objs, null, 2) + "\n";
}

const mdCell = (s) => String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim();

export function toMarkdownTable(rows, header, align = []) {
  if (!rows.length) return "";
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const head = header ? rows[0] : columnNames(rows, false);
  const body = header ? rows.slice(1) : rows;
  const pad = (r) => Array.from({ length: width }, (_, i) => mdCell(r[i]));
  const sep = Array.from({ length: width }, (_, i) => {
    const a = align[i];
    if (a === "center") return ":---:";
    if (a === "right") return "---:";
    return "---";
  });
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(pad(head)), line(sep), ...body.map((r) => line(pad(r)))].join("\n") + "\n";
}

const htmlEsc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// An HTML table for the clipboard's text/html flavour.
export function toHTMLTable(rows, header) {
  const tr = (r, tag) => `<tr>${r.map((c) => `<${tag}>${htmlEsc(c).replace(/\r?\n/g, "<br>")}</${tag}>`).join("")}</tr>`;
  const head = header && rows.length ? `<thead>${tr(rows[0], "th")}</thead>` : "";
  const body = (header ? rows.slice(1) : rows).map((r) => tr(r, "td")).join("");
  return `<meta charset="utf-8"><table>${head}<tbody>${body}</tbody></table>`;
}

// ---------------------------------------------------------------------------
// XLSX
// ---------------------------------------------------------------------------
// Characters XML 1.0 forbids. Built from a string so the bundle stays plain
// ASCII (Chrome refuses content scripts containing raw noncharacters).
const XML_INVALID = new RegExp("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\ufffe\\uffff]", "g");
const xmlEsc = (s) => String(s == null ? "" : s)
  .replace(XML_INVALID, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function colRef(i) {
  let s = "";
  i += 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

const PLAIN_NUMBER = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/;

export function sheetName(s) {
  const n = String(s || "Sheet1").replace(/[\[\]:*?\/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31);
  return n || "Sheet1";
}

export function toXLSX(rows, { header = true, name = "Sheet1" } = {}) {
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const widths = Array.from({ length: width }, (_, c) => Math.min(60, Math.max(8, ...rows.slice(0, 200).map((r) => String(r[c] == null ? "" : r[c]).split("\n")[0].length + 2))));
  const cols = width ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
  const sheetRows = rows.map((r, ri) => {
    const isHead = header && ri === 0;
    const cells = r.map((v, ci) => {
      const ref = `${colRef(ci)}${ri + 1}`;
      const s = v == null ? "" : String(v);
      if (s === "") return "";
      const style = isHead ? ' s="1"' : "";
      if (!isHead && PLAIN_NUMBER.test(s.trim())) return `<c r="${ref}"${style}><v>${s.trim()}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEsc(s)}</t></is></c>`;
    }).join("");
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join("");
  const pane = header && rows.length > 1 ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : "";
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${sheetRows}</sheetData></worksheet>`;
  const files = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheetName(name))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`],
    ["xl/worksheets/sheet1.xml", sheet],
  ];
  return zipStore(files);
}

// ---------------------------------------------------------------------------
// Minimal ZIP writer (stored, no compression).
// ---------------------------------------------------------------------------
let CRC_TABLE = null;
function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function zipStore(files) {
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBytes = enc.encode(name);
    const data = typeof content === "string" ? enc.encode(content) : content;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, dosTime, true);
    cd.setUint16(14, dosDate, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

export const MIME = {
  csv: "text/csv;charset=utf-8",
  tsv: "text/tab-separated-values;charset=utf-8",
  json: "application/json",
  md: "text/markdown;charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

// Builds the file for a format: { data, ext, mime }.
export function buildExport(fmt, rows, { header = true, safe = true, name = "Sheet1", align } = {}) {
  switch (fmt) {
    case "csv": return { data: "\uFEFF" + toCSV(rows, { safe }), ext: "csv", mime: MIME.csv };
    case "tsv": return { data: toTSV(rows, { safe }), ext: "tsv", mime: MIME.tsv };
    case "json": return { data: toJSON(rows, header), ext: "json", mime: MIME.json };
    case "md": return { data: toMarkdownTable(rows, header, align), ext: "md", mime: MIME.md };
    case "xlsx": return { data: toXLSX(rows, { header, name }), ext: "xlsx", mime: MIME.xlsx };
    default: throw new Error(`Unknown format ${fmt}`);
  }
}
