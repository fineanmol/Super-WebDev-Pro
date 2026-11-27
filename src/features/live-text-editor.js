import { state } from '../state.js';
import { openDrawer } from '../ui/drawer.js';
import { showToast } from '../ui/toast.js';
import { isHUDElement } from '../ui/highlight.js';
import { trackListener, registerCleanup } from '../core/tool-manager.js';
import { escapeHTML } from '../utils.js';

// Live Text Editor.
//
// The page <body> is made contentEditable. Edits are recorded with a
// MutationObserver (only mutations caused by user input), grouped per block
// element, and undone by reverting exactly those DOM mutations in reverse
// order. Nothing is ever rebuilt from an HTML string, so the page's own nodes,
// event listeners and the toolbar host survive Undo and Reset.

const BLOCK_DISPLAYS = /^(block|flex|grid|list-item|table|table-cell|table-row|flow-root|inline-block)$/;

function blockOf(node) {
  let el = node && node.nodeType === 1 ? node : node && node.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    if (BLOCK_DISPLAYS.test(getComputedStyle(el).display)) return el;
    el = el.parentElement;
  }
  return el || document.body;
}

function snippet(el) {
  const t = (el.textContent || "").replace(/\s+/g, " ").trim();
  return t.length > 40 ? t.slice(0, 40) + "…" : t;
}

// Revert one MutationRecord. Records of an edit are reverted newest first.
function revertRecord(rec) {
  if (rec.type === "characterData") {
    rec.target.data = rec.oldValue == null ? "" : rec.oldValue;
    return;
  }
  if (rec.type !== "childList") return;
  for (const n of Array.from(rec.addedNodes)) {
    if (n.parentNode === rec.target) rec.target.removeChild(n);
  }
  const removed = Array.from(rec.removedNodes);
  let ref = rec.nextSibling && rec.nextSibling.parentNode === rec.target ? rec.nextSibling : null;
  if (!ref && rec.previousSibling && rec.previousSibling.parentNode === rec.target) {
    ref = rec.previousSibling.nextSibling;
  }
  for (const n of removed) rec.target.insertBefore(n, ref);
}

export function setupLiveTextEditor() {
  const body = document.body;
  if (!body) {
    openDrawer("Text Editor", "Modify webpage text content",
      `<div class="audit-card">This document has no &lt;body&gt; to edit.</div>`);
    return;
  }

  const edits = state.undoStacks.textEdits;
  let userInputPending = false;
  let breakGroup = true;

  const observer = new MutationObserver((records) => ingest(records));

  function ingest(records) {
    if (!userInputPending || !records.length) return;
    let changed = false;
    for (const rec of records) {
      if (isHUDElement(rec.target)) continue;
      const block = blockOf(rec.target);
      let entry = edits[edits.length - 1];
      if (breakGroup || !entry || entry.element !== block) {
        entry = { element: block, records: [] };
        edits.push(entry);
        breakGroup = false;
      }
      entry.records.push(rec);
      changed = true;
    }
    if (changed) drawTextEditorDrawer();
  }

  // Apply DOM changes ourselves without them being logged as user edits.
  function withoutRecording(fn) {
    ingest(observer.takeRecords());
    fn();
    observer.takeRecords();
    breakGroup = true;
  }

  function undoEntry(entry) {
    for (let i = entry.records.length - 1; i >= 0; i--) {
      try { revertRecord(entry.records[i]); } catch (e) { /* node gone; skip */ }
    }
  }

  function drawTextEditorDrawer() {
    const logsHTML = edits.map((edit, i) => `
      <div class="drawer-history-item">
        <span class="drawer-history-name" title="${escapeHTML(snippet(edit.element))}">&lt;${escapeHTML(edit.element.tagName.toLowerCase())}&gt; modified</span>
        <button class="hud-btn te-single-restore" data-idx="${i}" style="padding:2px 6px; font-size:12px;">Undo</button>
      </div>
    `).join("");

    const contentHTML = `
      <div class="audit-card">
        <div style="font-size: 13px; font-weight: 600; margin-bottom: 6px; display:flex; align-items:center; gap:6px;">
          <span>📝</span> Live Text Editor Active
        </div>
        <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.4; margin: 0 0 10px 0;">
          Click on any heading, paragraph, or text on the page to change it live. Press Esc when you are done.
        </p>
        <button id="te-reset-all-btn" class="hud-btn danger" style="width:100%; justify-content:center;" ${edits.length === 0 ? "disabled" : ""}>Reset Webpage Text</button>
      </div>
      <div style="margin-top: 16px;">
        <span style="font-size: 12px; color: var(--text-secondary); display: block; margin-bottom: 8px;">Edits History (${edits.length}):</span>
        <div class="custom-scroll" style="display:flex; flex-direction:column; gap:6px; max-height:180px; overflow-y:auto;">
          ${logsHTML || `<div style="font-size:12px; color:var(--text-secondary); text-align:center; padding:10px;">No edits logged.</div>`}
        </div>
      </div>
    `;

    openDrawer("Text Editor", "Modify webpage text content", contentHTML, (slot) => {
      slot.querySelector("#te-reset-all-btn").onclick = () => {
        withoutRecording(() => {
          while (edits.length) undoEntry(edits.pop());
        });
        showToast("Webpage text reset completed!");
        drawTextEditorDrawer();
      };

      slot.querySelectorAll(".te-single-restore").forEach(btn => {
        btn.onclick = () => {
          const idx = parseInt(btn.getAttribute("data-idx"), 10);
          if (!edits[idx]) return;
          withoutRecording(() => {
            // Later edits inside the same block (or a nested one) build on this
            // one, so they are reverted with it, newest first. Edits elsewhere
            // touch other nodes and are left alone.
            const target = edits[idx].element;
            const related = (el) => el === target || target.contains(el) || el.contains(target);
            for (let i = edits.length - 1; i >= idx; i--) {
              if (i === idx || related(edits[i].element)) {
                undoEntry(edits[i]);
                edits.splice(i, 1);
              }
            }
          });
          showToast("Edit reverted");
          drawTextEditorDrawer();
        };
      });
    });
  }

  // Remember the page's own setting (a rich-text page may already be
  // editable) and put exactly that back when the editor is turned off.
  const hadEditableAttr = body.hasAttribute("contenteditable");
  const prevEditableAttr = body.getAttribute("contenteditable");
  body.contentEditable = "true";
  registerCleanup(() => {
    if (hadEditableAttr) body.setAttribute("contenteditable", prevEditableAttr);
    else body.removeAttribute("contenteditable");
  });
  drawTextEditorDrawer();

  observer.observe(body, { subtree: true, childList: true, characterData: true, characterDataOldValue: true });

  // Only mutations caused by the user typing/pasting/deleting are edits; the
  // page's own scripts may also change the DOM while the editor is on.
  trackListener(document, "beforeinput", (e) => {
    if (isHUDElement(e.target)) return;
    ingest(observer.takeRecords());
    userInputPending = true;
  }, true);
  trackListener(document, "input", (e) => {
    if (isHUDElement(e.target)) return;
    ingest(observer.takeRecords());
    userInputPending = false;
  }, true);
  // A click starts a new history entry, even inside the same paragraph.
  trackListener(document, "mousedown", (e) => {
    if (isHUDElement(e.target)) return;
    breakGroup = true;
  }, true);

  registerCleanup(() => {
    ingest(observer.takeRecords());
    observer.disconnect();
  });
}
