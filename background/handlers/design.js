// Background handlers for the "design" tool group.
//
// Content scripts call these with sendBg("design:<actionName>", payload) from
// src/core/bg.js. Each handler receives (request, sender), where request is
// the payload object, and returns (or resolves to) a JSON-serialisable
// result; throw an Error to reject the caller's promise with its message.
// The router in background.js has already checked that the sender is one of
// our own content scripts in a real tab (sender.tab.id is set). Validate
// every field of request yourself: it comes from a page we do not control.

const MAX_TEXT_BYTES = 2 * 1024 * 1024;
// Text formats the design tools export (Design Prompt briefs, CSS snippets,
// design tokens). Nothing executable.
const TEXT_TYPES = {
  md: "text/markdown",
  css: "text/css",
  txt: "text/plain",
  json: "application/json",
};

// A safe basename inside our download folder with one of TEXT_TYPES'
// extensions.
function textFilename(value) {
  let name = typeof value === "string" ? value : "";
  name = name.split(/[\\/]/).pop() || "";
  name = name
    .replace(/[\u0000-\u001f\u007f<>:"|?*~]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+/, "")
    .trim()
    .slice(0, 100);
  const m = name.match(/\.([a-z0-9]+)$/i);
  const ext = m ? m[1].toLowerCase() : "";
  if (!TEXT_TYPES[ext]) throw new Error("Only .md, .css, .txt and .json files can be saved.");
  if (name.length <= ext.length + 1) name = `design.${ext}`;
  return { path: `Inspectr/${name}`, ext };
}

// UTF-8 safe base64 for a data: URL (btoa only takes Latin-1).
function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export const handlers = {
  // { text, filename } -> { downloadId, filename }
  async downloadText(request) {
    if (!request || typeof request.text !== "string") throw new Error("Nothing to save.");
    if (request.text.length === 0) throw new Error("Nothing to save.");
    if (new TextEncoder().encode(request.text).length > MAX_TEXT_BYTES) throw new Error("File is too large to save.");
    const { path, ext } = textFilename(request.filename);
    const url = `data:${TEXT_TYPES[ext]};charset=utf-8;base64,${toBase64(request.text)}`;
    const downloadId = await new Promise((resolve, reject) => {
      chrome.downloads.download({ url, filename: path, conflictAction: "uniquify", saveAs: false }, (id) => {
        if (chrome.runtime.lastError || id === undefined) {
          reject(new Error(chrome.runtime.lastError ? chrome.runtime.lastError.message : "Download failed."));
        } else {
          resolve(id);
        }
      });
    });
    return { downloadId, filename: path };
  },
};
