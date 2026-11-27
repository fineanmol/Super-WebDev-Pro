// Page to Markdown: converts the page's main content (Readability-style
// extraction), the whole page, or a picked element to clean Markdown with
// headings, lists, links, images, code blocks and GFM tables.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { showOutlines, hideOutlines } from "../ui/multi-outline.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { escapeHTML } from "../utils.js";
import { styleTag, downloadBlob, copyWithToast, slug, plural, createPicker, storageGet, storageSet, describeEl } from "./data/common.js";
import { extractArticle } from "./data/extract.js";
import { htmlToMarkdown, frontMatter } from "./data/markdown.js";

const ID = "page-to-markdown";
const PREF_KEY = "pageToMarkdownPrefs";
const DEFAULTS = { source: "main", images: true, links: "inline", frontMatter: false, title: true, bullet: "-" };

export async function setupPageToMarkdown() {
  const saved = await storageGet(PREF_KEY, {});
  if (state.activeTool !== ID) return;
  const o = { ...DEFAULTS, ...(saved && typeof saved === "object" ? saved : {}) };
  if (o.source === "element") o.source = "main";
  let picked = null;
  let result = null;
  let root = null;
  const picker = createPicker();

  const html = `${styleTag()}
    <div class="dt" id="md-root">
      <div class="dt-seg" role="group" aria-label="Convert">
        <button data-src="main" title="The article or main text, without navigation and clutter">Main content</button>
        <button data-src="page" title="Everything readable on the page">Whole page</button>
        <button data-src="element" title="Click an element on the page">Pick element</button>
      </div>
      <div class="dt-row">
        <div class="dt-grow dt-muted" id="md-source" role="status" aria-live="polite"></div>
        <button class="dt-btn" id="md-show" title="Outline the converted part of the page">Show</button>
      </div>
      <textarea class="dt-textarea" id="md-out" spellcheck="false" aria-label="Markdown output (editable)"></textarea>
      <div class="dt-item-meta" id="md-stats"></div>
      <div class="dt-btns two">
        <button class="dt-btn primary" id="md-copy" title="Ctrl+Enter in the text box">Copy Markdown</button>
        <button class="dt-btn" id="md-download">Download .md</button>
      </div>
      <section class="dt-section" aria-label="Options">
        <div class="dt-h">Options</div>
        <label class="dt-check"><input type="checkbox" id="md-opt-title"> Start with the page title as # heading</label>
        <label class="dt-check"><input type="checkbox" id="md-opt-front"> YAML front matter (title, source URL, author, date)</label>
        <label class="dt-check"><input type="checkbox" id="md-opt-images"> Include images</label>
        <label class="dt-label">Links
          <select class="dt-select" id="md-opt-links">
            <option value="inline">Inline [text](url)</option>
            <option value="reference">Reference [text][1]</option>
            <option value="text">Plain text only</option>
          </select>
        </label>
        <label class="dt-label">List bullet
          <select class="dt-select" id="md-opt-bullet"><option value="-">- dash</option><option value="*">* asterisk</option><option value="+">+ plus</option></select>
        </label>
      </section>
    </div>`;

  openDrawer(toolName(ID), "Clean Markdown from any page", html, (slot) => { root = slot.querySelector("#md-root"); });
  if (!root) return;
  const $ = (sel) => root.querySelector(sel);
  const out = $("#md-out");

  const convert = () => {
    if (o.source === "element" && !(picked && picked.isConnected)) {
      result = null;
      out.value = "";
      out.placeholder = "Click an element on the page to convert it. Arrow Up selects its parent, Esc cancels.";
      $("#md-source").textContent = "Waiting for you to pick an element…";
      $("#md-stats").textContent = "";
      setButtons(false);
      return;
    }
    let a;
    try {
      a = extractArticle({ element: o.source === "element" ? picked : null, whole: o.source === "page" });
    } catch (e) {
      $("#md-source").textContent = `Could not read this page: ${e.message}`;
      setButtons(false);
      return;
    }
    let md = htmlToMarkdown(a.content, { images: o.images, links: o.links, bullet: o.bullet });
    if (o.title && o.source === "main" && a.meta.title) md = `# ${a.meta.title.replace(/[\\`*_[\]#]/g, "\\$&")}\n\n${md}`;
    if (o.frontMatter) md = frontMatter(a.meta) + "\n" + md;
    result = { ...a, md };
    out.value = md.trim() ? md : "";
    out.placeholder = "Nothing readable was found here. Try Whole page, or pick an element.";
    const label = o.source === "page" ? "the whole page" : describeEl(a.source);
    $("#md-source").innerHTML = `From <strong>${escapeHTML(label)}</strong>`;
    updateStats();
    setButtons(!!md.trim());
  };

  const updateStats = () => {
    const md = out.value;
    const words = (md.replace(/```[\s\S]*?```/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
    const headings = (md.match(/^#{1,6} /gm) || []).length;
    const links = (md.match(/(?<!!)\[[^\]]*\]\(|(?<!!)\[[^\]]*\]\[\d+\]/g) || []).length;
    const images = (md.match(/!\[[^\]]*\]\(/g) || []).length;
    const tables = (md.match(/^\| ?-{3}/gm) || []).length;
    $("#md-stats").innerHTML = [plural(words, "word"), plural(headings, "heading"), plural(links, "link"), plural(images, "image"), tables ? plural(tables, "table") : ""]
      .filter(Boolean).map((s) => `<span>${escapeHTML(s)}</span>`).join("<span aria-hidden=\"true\">·</span>");
  };

  const setButtons = (on) => {
    $("#md-copy").disabled = !on;
    $("#md-download").disabled = !on;
    $("#md-show").disabled = !on || o.source === "page";
  };

  const savePrefs = () => storageSet(PREF_KEY, { ...o, source: o.source === "element" ? "main" : o.source });

  const setSource = (src) => {
    o.source = src;
    root.querySelectorAll("[data-src]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.src === src)));
    hideOutlines();
    if (src === "element") {
      picked = null;
      picker.start({
        label: (el) => `Convert ${describeEl(el)}`,
        onPick(el) { picked = el; convert(); flash(); },
        onCancel() { if (!picked) setSource("main"); },
      });
    } else {
      picker.stop();
    }
    savePrefs();
    convert();
  };

  const flash = () => {
    if (!result || o.source === "page") return;
    showOutlines([{ el: result.source }], { color: "#5eead4" });
    clearTimeout(flashTimer);
    flashTimer = setTimeout(hideOutlines, 1600);
  };
  let flashTimer = 0;
  registerCleanup(() => { clearTimeout(flashTimer); hideOutlines(); });

  root.querySelectorAll("[data-src]").forEach((b) => { b.onclick = () => setSource(b.dataset.src); });
  $("#md-show").onclick = () => {
    if (!result) return;
    result.source.scrollIntoView({ block: "start", behavior: "instant" });
    flash();
  };
  const filename = () => `${slug(result && result.meta.title || document.title || location.hostname)}.md`;
  $("#md-copy").onclick = () => copyWithToast(out.value, null, `Copied ${plural(out.value.length, "character")} of Markdown`);
  $("#md-download").onclick = () => {
    const name = filename();
    downloadBlob(out.value, name, "text/markdown;charset=utf-8");
    showToast(`Saved ${name}`);
  };
  out.addEventListener("input", updateStats);
  out.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("#md-copy").click(); }
  });

  const bindCheck = (id, key) => {
    const el = $(id);
    el.checked = !!o[key];
    el.onchange = () => { o[key] = el.checked; savePrefs(); convert(); };
  };
  bindCheck("#md-opt-title", "title");
  bindCheck("#md-opt-front", "frontMatter");
  bindCheck("#md-opt-images", "images");
  for (const [id, key] of [["#md-opt-links", "links"], ["#md-opt-bullet", "bullet"]]) {
    const el = $(id);
    el.value = o[key];
    el.onchange = () => { o[key] = el.value; savePrefs(); convert(); };
  }

  setSource(o.source);
}
