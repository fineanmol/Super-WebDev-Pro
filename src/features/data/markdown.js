// HTML -> Markdown (CommonMark + GFM tables / strikethrough) for trees made
// by cleanClone() in extract.js.
//
//   htmlToMarkdown(node, { images: true, links: "inline" | "reference" | "text", bullet: "-" })

const BLOCK = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "dd", "dt", "figure", "figcaption", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "ol", "p", "pre", "section", "summary", "table", "ul", "video", "audio"]);

function escapeText(s) {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/([*_`\[\]])/g, "\\$1")
    .replace(/<(?=[a-zA-Z/!])/g, "&lt;");
}

// Escapes characters that would start a block construct at a line start.
function escapeLineStarts(s) {
  return s.split("\n").map((line) => line
    .replace(/^(\s*)(#{1,6}\s)/, "$1\\$2")
    .replace(/^(\s*)([>+])(\s)/, "$1\\$2$3")
    .replace(/^(\s*)-(\s)/, "$1\\-$2")
    .replace(/^(\s*\d+)([.)])(\s)/, "$1\\$2$3")
  ).join("\n");
}

function longestRun(s, ch) {
  let max = 0;
  const re = new RegExp(`\\${ch}+`, "g");
  let m;
  while ((m = re.exec(s))) max = Math.max(max, m[0].length);
  return max;
}

export function htmlToMarkdown(root, opts = {}) {
  const o = { images: true, links: "inline", bullet: "-", ...opts };
  const refs = [];
  const refIndex = new Map();

  const linkRef = (url, title) => {
    const key = url + "\u0000" + (title || "");
    if (!refIndex.has(key)) {
      refs.push({ url, title });
      refIndex.set(key, refs.length);
    }
    return refIndex.get(key);
  };

  const wrapInline = (inner, mark) => {
    const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!m[2]) return inner;
    return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
  };

  // Inline content of a node, as one string (may contain "  \n" line breaks).
  const inline = (node, ctx = {}) => {
    let out = "";
    for (let n = node.firstChild; n; n = n.nextSibling) out += inlineNode(n, ctx);
    return out;
  };

  const inlineNode = (n, ctx) => {
    if (n.nodeType === 3) {
      const t = n.data.replace(/[\t\n\r ]+/g, " ");
      return ctx.code ? t : escapeText(t);
    }
    if (n.nodeType !== 1) return "";
    const tag = n.localName;
    switch (tag) {
      case "br": return "  \n";
      case "strong": case "b": return wrapInline(inline(n, ctx), "**");
      case "em": case "i": case "cite": case "dfn": case "var": return wrapInline(inline(n, ctx), "_");
      case "del": case "s": case "strike": return wrapInline(inline(n, ctx), "~~");
      case "mark": return wrapInline(inline(n, ctx), "**");
      case "code": case "kbd": case "samp": {
        const t = n.textContent.replace(/\s+/g, " ");
        if (!t.trim()) return "";
        const ticks = "`".repeat(longestRun(t, "`") + 1);
        const pad = t.startsWith("`") || t.endsWith("`") ? " " : "";
        return `${ticks}${pad}${t}${pad}${ticks}`;
      }
      case "img": {
        if (!o.images) return "";
        const src = n.getAttribute("src");
        if (!src) return "";
        const alt = (n.getAttribute("alt") || "").replace(/[\[\]\\]/g, "\\$&").replace(/\s+/g, " ").trim();
        const title = n.getAttribute("title");
        return `![${alt}](${mdUrl(src)}${title ? ` "${title.replace(/"/g, '\\"')}"` : ""})`;
      }
      case "a": {
        const text = inline(n, ctx).trim();
        const href = n.getAttribute("href");
        if (!href || o.links === "text") return text;
        if (!text) return "";
        const title = n.getAttribute("title");
        if (o.links === "reference") return `[${text}][${linkRef(href, title)}]`;
        if (text === escapeText(href) && /^https?:/.test(href)) return `<${href}>`;
        return `[${text}](${mdUrl(href)}${title ? ` "${title.replace(/"/g, '\\"')}"` : ""})`;
      }
      case "sub": return `<sub>${inline(n, ctx)}</sub>`;
      case "sup": return `<sup>${inline(n, ctx)}</sup>`;
      case "q": return `“${inline(n, ctx)}”`;
      default:
        if (BLOCK.has(tag)) return " " + inline(n, ctx) + " ";
        return inline(n, ctx);
    }
  };

  const mdUrl = (u) => (/[\s()<>]/.test(u) ? `<${u.replace(/>/g, "%3E")}>` : u);

  // Blocks: returns an array of block strings.
  const blocks = (node, ctx = {}) => {
    const out = [];
    let buf = "";
    const flush = () => {
      const text = buf.replace(/^\s+|\s+$/g, "").replace(/ *\n */g, "  \n");
      if (text) out.push(escapeLineStarts(text));
      buf = "";
    };
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1 && BLOCK.has(n.localName)) {
        flush();
        const b = block(n, ctx);
        if (b && b.trim()) out.push(b);
      } else {
        buf += inlineNode(n, ctx);
      }
    }
    flush();
    return out;
  };

  const joinBlocks = (arr) => arr.join("\n\n");

  const block = (n, ctx) => {
    const tag = n.localName;
    if (/^h[1-6]$/.test(tag)) {
      const text = inline(n, ctx).replace(/\s*\n\s*/g, " ").trim();
      return text ? `${"#".repeat(+tag[1])} ${text}` : "";
    }
    switch (tag) {
      case "p": case "summary": case "dt": case "address": {
        const text = escapeLineStarts(inline(n, ctx).replace(/^\s+|\s+$/g, "").replace(/ *\n */g, "  \n"));
        if (tag === "dt") return text ? `**${text}**` : "";
        return text;
      }
      case "dd": return joinBlocks(blocks(n, ctx)).split("\n").map((l) => (l ? `: ${l}` : l)).join("\n");
      case "hr": return "---";
      case "pre": {
        const code = n.querySelector("code");
        const cls = `${n.getAttribute("class") || ""} ${code ? code.getAttribute("class") || "" : ""}`;
        const lang = (cls.match(/(?:language|lang|highlight-source)-([\w+#-]+)/) || [])[1] || "";
        const text = n.textContent.replace(/\n$/, "");
        const fence = "`".repeat(Math.max(3, longestRun(text, "`") + 1));
        return `${fence}${lang}\n${text}\n${fence}`;
      }
      case "blockquote": {
        const inner = joinBlocks(blocks(n, ctx));
        return inner.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
      }
      case "ul": case "ol": return list(n, ctx);
      case "li": return joinBlocks(blocks(n, ctx));
      case "table": return table(n, ctx);
      case "figure": {
        return joinBlocks(blocks(n, ctx));
      }
      case "figcaption": {
        const t = inline(n, ctx).trim();
        return t ? `_${t.replace(/_/g, "\\_")}_` : "";
      }
      case "video": case "audio": {
        const src = n.getAttribute("src") || (n.querySelector("source[src]") || { getAttribute: () => "" }).getAttribute("src");
        return src && o.links !== "text" ? `[${tag === "video" ? "Video" : "Audio"}](${mdUrl(src)})` : "";
      }
      default:
        return joinBlocks(blocks(n, ctx));
    }
  };

  const list = (n, ctx) => {
    const ordered = n.localName === "ol";
    let num = parseInt(n.getAttribute("start") || "1", 10);
    if (!Number.isFinite(num)) num = 1;
    const items = [];
    for (const li of n.children) {
      if (li.localName !== "li") {
        const b = block(li, ctx);
        if (b) items.push(b);
        continue;
      }
      const marker = ordered ? `${num++}. ` : `${o.bullet} `;
      // A nested list hugs the text of its item ("tight" list).
      const body = blocks(li, ctx).reduce((acc, b, i) => (i === 0 ? b : acc + (/^([-*+]|\d+\.) /.test(b) ? "\n" : "\n\n") + b), "");
      const indent = " ".repeat(marker.length);
      const lines = body.split("\n");
      items.push(marker + lines.map((l, i) => (i === 0 || !l ? l : indent + l)).join("\n"));
    }
    // Loose list when any item spans several paragraphs.
    const loose = items.some((it) => /\n\n/.test(it));
    return items.join(loose ? "\n\n" : "\n");
  };

  const table = (t, ctx) => {
    const rows = [];
    const aligns = [];
    const grid = [];
    Array.from(t.querySelectorAll("tr")).filter((tr) => tr.closest("table") === t).forEach((tr, r) => {
      grid[r] = grid[r] || [];
      let c = 0;
      for (const cell of tr.children) {
        if (cell.localName !== "td" && cell.localName !== "th") continue;
        while (grid[r][c] !== undefined) c++;
        const text = inline(cell, ctx).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|").trim();
        const cs = Math.min(50, parseInt(cell.getAttribute("colspan") || "1", 10) || 1);
        const rs = Math.min(500, parseInt(cell.getAttribute("rowspan") || "1", 10) || 1);
        const align = cell.getAttribute("align");
        if (r === 0 && align && !aligns[c]) aligns[c] = align;
        for (let dr = 0; dr < rs; dr++) {
          grid[r + dr] = grid[r + dr] || [];
          for (let dc = 0; dc < cs; dc++) grid[r + dr][c + dc] = dr === 0 && dc === 0 ? text : "";
        }
        c += cs;
      }
    });
    for (const r of grid) if (r) rows.push(r);
    if (!rows.length) return "";
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const fill = (r) => Array.from({ length: width }, (_, i) => (r[i] == null ? "" : r[i]));
    const head = fill(rows[0]);
    const sep = Array.from({ length: width }, (_, i) => (aligns[i] === "center" ? ":---:" : aligns[i] === "right" ? "---:" : "---"));
    const line = (cells) => `| ${cells.join(" | ")} |`;
    const caption = t.querySelector(":scope > caption");
    const capText = caption ? inline(caption, ctx).trim() : "";
    return (capText ? `**${capText}**\n\n` : "") + [line(head), line(sep), ...rows.slice(1).map((r) => line(fill(r)))].join("\n");
  };

  let md = joinBlocks(blocks(root, {}));
  if (o.links === "reference" && refs.length) {
    md += "\n\n" + refs.map((r, i) => `[${i + 1}]: ${mdUrl(r.url)}${r.title ? ` "${r.title.replace(/"/g, '\\"')}"` : ""}`).join("\n");
  }
  return md.replace(/\n{3,}/g, "\n\n").replace(/[ \t]+$/gm, (m) => (m === "  " ? m : "")).trim() + "\n";
}

export function frontMatter(meta) {
  const q = (s) => JSON.stringify(String(s || ""));
  const lines = ["---", `title: ${q(meta.title)}`, `source: ${q(meta.url)}`];
  if (meta.byline) lines.push(`author: ${q(meta.byline)}`);
  if (meta.published) lines.push(`published: ${q(meta.published)}`);
  lines.push(`captured: ${q(new Date().toISOString().slice(0, 10))}`);
  if (meta.description) lines.push(`description: ${q(meta.description)}`);
  lines.push("---", "");
  return lines.join("\n");
}
