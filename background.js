// Pagewright service worker.
// Handles the few things a content script cannot do on its own: capturing the
// visible tab, saving files through the downloads API, reading page globals
// for the Tech Stack detector, letting the Responsive Viewer frame the page,
// the keyboard command, and the first-run experience. Everything stays on the
// user's machine.

const CONTENT_SCRIPT = "dist/content.js";
const HUD_HOST_ID = "super-webdev-hud-host";
const DOWNLOAD_FOLDER = "Pagewright";
const MAX_FILENAME_LENGTH = 120;
// The toolkit only saves images and text exports; anything else is refused so
// a compromised page cannot drop executables into the Downloads folder.
const ALLOWED_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "ico", "bmp", "tif", "tiff",
  "html", "htm", "css", "txt", "json", "md",
]);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Only our own content scripts, running in a real tab, may talk to us.
function isTrustedSender(sender) {
  return Boolean(
    sender &&
      sender.id === chrome.runtime.id &&
      sender.tab &&
      typeof sender.tab.id === "number" &&
      sender.tab.id >= 0
  );
}

function isAllowedDownloadUrl(value) {
  if (typeof value !== "string" || value.length === 0) return false;
  if (/^data:image\//i.test(value)) return true;
  let parsed;
  try {
    parsed = new URL(value);
  } catch (e) {
    return false;
  }
  return parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "blob:";
}

// Reduce a caller-supplied name to a safe basename inside our download folder.
function sanitizeFilename(value) {
  let name = typeof value === "string" ? value : "";
  name = name.split(/[\\/]/).pop() || "";
  name = name
    .replace(/[\u0000-\u001f\u007f<>:"|?*~]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "")
    .trim();
  if (!name) name = `download-${Date.now()}`;
  if (name.length > MAX_FILENAME_LENGTH) {
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : "";
    name = name.slice(0, MAX_FILENAME_LENGTH - ext.length) + ext;
  }
  return `${DOWNLOAD_FOLDER}/${name}`;
}

function hasAllowedExtension(path) {
  const base = path.split("/").pop();
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return true; // no extension: Chrome saves it as-is
  return ALLOWED_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

function isScriptableUrl(url) {
  if (typeof url !== "string") return false;
  if (!/^https?:\/\//i.test(url)) return false;
  // The Web Store is protected; injection there always fails.
  return !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url);
}

// Inject the content script into a tab that was open before the extension was
// installed. Skips tabs that still hold a HUD from a previous version, since a
// second copy would stack on top of it (those need a reload).
async function injectIntoTab(tabId) {
  const [probe] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (hostId) => Boolean(document.getElementById(hostId)),
    args: [HUD_HOST_ID],
  });
  if (probe && probe.result) return false;
  await chrome.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT] });
  return true;
}

function sendToTab(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) resolve({ ok: false });
      else resolve({ ok: true, response });
    });
  });
}

// Reads page JavaScript globals for the Tech Stack detector. Runs in the
// page's MAIN world (content scripts cannot see page globals) and returns only
// short primitive strings, never page objects. Paths starting with "@" are
// structural probes that cannot be expressed as a property path.
function readPageGlobals(paths) {
  const out = {};
  const describe = (v) => {
    if (v === undefined || v === null) return undefined;
    const t = typeof v;
    if (t === "string" || t === "number" || t === "boolean") return String(v).slice(0, 64);
    if (t === "function") return "[function]";
    if (t === "object") return "[object]";
    return undefined;
  };
  const special = {
    // React 16+ marks its root container and rendered nodes with expando keys.
    "@react": () => {
      const nodes = [document, document.documentElement, document.body];
      if (document.body) nodes.push(...Array.from(document.body.querySelectorAll("*")).slice(0, 400));
      for (const n of nodes) {
        if (!n) continue;
        if (n._reactRootContainer) return "root";
        for (const k of Object.keys(n)) if (k.startsWith("__reactContainer$") || k.startsWith("__reactFiber$")) return "root";
      }
      return undefined;
    },
    // Vue 3 stores the app on its mount element, Vue 2 the instance.
    "@vue": () => {
      const nodes = document.body ? [document.body, ...Array.from(document.body.querySelectorAll("*")).slice(0, 400)] : [];
      for (const n of nodes) {
        const app = n.__vue_app__;
        if (app) return typeof app.version === "string" ? app.version : "3";
        const inst = n.__vue__;
        if (inst) {
          const ctor = inst.$root && inst.$root.constructor;
          return ctor && typeof ctor.version === "string" ? ctor.version : "2";
        }
      }
      return undefined;
    },
    "@webpack": () => {
      if (window.webpackJsonp) return "webpackJsonp";
      for (const k of Object.keys(window)) if (k.startsWith("webpackChunk")) return k;
      return undefined;
    },
  };
  for (const path of paths) {
    try {
      let value;
      if (special[path]) {
        value = special[path]();
      } else {
        let cur = window;
        for (const seg of path.split(".")) {
          if (cur === undefined || cur === null) { cur = undefined; break; }
          cur = cur[seg];
        }
        value = describe(cur);
      }
      if (value !== undefined) out[path] = String(value).slice(0, 64);
    } catch (e) {
      // A throwing getter means "not readable", not a failure of the probe.
    }
  }
  return out;
}

const GLOBAL_PATH_RE = /^@?[A-Za-z_$][\w$-]*(?:\.[\w$-]+){0,5}$/;

// ---------------------------------------------------------------------------
// Responsive Viewer frame access
//
// Many sites (github.com, developer.mozilla.org, ...) send X-Frame-Options or a
// CSP frame-ancestors directive, so the Responsive Viewer's device frames show
// a browser error page. While the viewer is open we add one declarativeNetRequest
// session rule per tab that strips those headers, and only from sub-frame
// responses of the previewed page's own origin in that one tab. DNR cannot edit
// a single CSP directive, so the whole CSP header is dropped from those framed
// copies. The rule id is the tab id, and the rule goes away when the viewer
// closes, the tab navigates, or the tab closes.
// ---------------------------------------------------------------------------

const FRAME_HEADERS = ["x-frame-options", "content-security-policy"];

function frameOriginOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u;
  } catch (e) {
    return null;
  }
}

// The origin a rule was created for, read back from its urlFilter ("|origin/").
function ruleOrigin(rule) {
  const f = rule && rule.condition && rule.condition.urlFilter;
  return typeof f === "string" && f.startsWith("|") ? f.slice(1).replace(/\/$/, "") : null;
}

function getSessionRules() {
  if (!chrome.declarativeNetRequest) return Promise.resolve([]);
  return chrome.declarativeNetRequest.getSessionRules().catch(() => []);
}

async function allowFraming(tabId, pageUrl) {
  const u = frameOriginOf(pageUrl);
  if (!u || !chrome.declarativeNetRequest) return false;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [tabId],
    addRules: [{
      id: tabId,
      priority: 1,
      action: {
        type: "modifyHeaders",
        responseHeaders: FRAME_HEADERS.map((header) => ({ header, operation: "remove" })),
      },
      condition: {
        // Origin match (scheme, host and port) plus the host as a domain.
        urlFilter: `|${u.origin}/`,
        requestDomains: [u.hostname],
        resourceTypes: ["sub_frame"],
        tabIds: [tabId],
      },
    }],
  });
  return true;
}

function revokeFraming(tabId) {
  if (!chrome.declarativeNetRequest || typeof tabId !== "number") return Promise.resolve();
  return chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [tabId] }).catch(() => {});
}

// Session rules outlive the service worker, so on every start drop rules whose
// tab is gone or has moved to another origin.
async function pruneFramingRules() {
  const rules = await getSessionRules();
  const stale = [];
  for (const rule of rules) {
    try {
      const tab = await chrome.tabs.get(rule.id);
      const u = frameOriginOf(tab.url || tab.pendingUrl || "");
      if (!u || u.origin !== ruleOrigin(rule)) stale.push(rule.id);
    } catch (e) {
      stale.push(rule.id);
    }
  }
  if (stale.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: stale }).catch(() => {});
}

pruneFramingRules();

chrome.tabs.onRemoved.addListener((tabId) => {
  revokeFraming(tabId);
});

// Any top-level navigation (including same-document route changes) drops the
// rule; an open viewer asks again before it loads or reloads a frame.
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url && changeInfo.status !== "loading") return;
  const rules = await getSessionRules();
  if (rules.some((r) => r.id === tabId)) revokeFraming(tabId);
});

// ---------------------------------------------------------------------------
// First run
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason !== chrome.runtime.OnInstalledReason.INSTALL) return;

  // Make the toolkit usable in tabs that were already open, without a reload.
  try {
    const tabs = await chrome.tabs.query({});
    await Promise.all(
      tabs
        .filter((tab) => typeof tab.id === "number" && isScriptableUrl(tab.url) && !tab.discarded)
        .map((tab) => injectIntoTab(tab.id).catch(() => false))
    );
  } catch (e) {
    // Non-fatal: those tabs pick the script up on their next load.
  }

  chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
});

// ---------------------------------------------------------------------------
// Messages from the content script
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || typeof request.action !== "string") return false;
  if (!isTrustedSender(sender)) return false;

  if (request.action === "takeScreenshot") {
    // captureVisibleTab captures whatever is showing in the window, so only
    // honour the request when it comes from that window's active tab.
    if (!sender.tab.active) {
      sendResponse({ error: "Screenshots can only be taken of the tab you are viewing." });
      return false;
    }
    chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError || !dataUrl) {
        sendResponse({ error: chrome.runtime.lastError ? chrome.runtime.lastError.message : "Capture failed." });
      } else {
        sendResponse({ screenshotUrl: dataUrl });
      }
    });
    return true; // async response
  }

  if (request.action === "probePageGlobals") {
    const paths = Array.isArray(request.paths)
      ? request.paths.filter((p) => typeof p === "string" && p.length <= 80 && GLOBAL_PATH_RE.test(p)).slice(0, 400)
      : [];
    if (!paths.length) {
      sendResponse({ globals: {} });
      return false;
    }
    chrome.scripting.executeScript(
      {
        target: { tabId: sender.tab.id, frameIds: [typeof sender.frameId === "number" ? sender.frameId : 0] },
        world: "MAIN",
        func: readPageGlobals,
        args: [paths],
      },
      (results) => {
        if (chrome.runtime.lastError || !results || !results[0]) {
          sendResponse({ globals: {}, error: chrome.runtime.lastError ? chrome.runtime.lastError.message : "Probe failed." });
          return;
        }
        const raw = results[0].result;
        const globals = {};
        if (raw && typeof raw === "object") {
          for (const p of paths) if (typeof raw[p] === "string") globals[p] = raw[p].slice(0, 64);
        }
        sendResponse({ globals });
      }
    );
    return true;
  }

  if (request.action === "rvAllowFraming") {
    // Only for the sender's own top-level page, and only for its own origin.
    if (sender.frameId !== 0 || !frameOriginOf(sender.tab.url || sender.url)) {
      sendResponse({ ok: false });
      return false;
    }
    allowFraming(sender.tab.id, sender.tab.url || sender.url)
      .then((ok) => sendResponse({ ok }))
      .catch((e) => sendResponse({ ok: false, error: e && e.message }));
    return true;
  }

  if (request.action === "rvRevokeFraming") {
    revokeFraming(sender.tab.id).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (request.action === "downloadFile") {
    if (!isAllowedDownloadUrl(request.url)) {
      sendResponse({ error: "This file type cannot be downloaded." });
      return false;
    }
    const filename = sanitizeFilename(request.filename);
    if (!hasAllowedExtension(filename)) {
      sendResponse({ error: "This file type cannot be downloaded." });
      return false;
    }
    chrome.downloads.download(
      {
        url: request.url,
        filename,
        conflictAction: "uniquify",
        saveAs: false,
      },
      (downloadId) => {
        if (chrome.runtime.lastError || downloadId === undefined) {
          sendResponse({ error: chrome.runtime.lastError ? chrome.runtime.lastError.message : "Download failed." });
        } else {
          sendResponse({ success: true, downloadId });
        }
      }
    );
    return true;
  }

  return false;
});

// ---------------------------------------------------------------------------
// Keyboard command
// ---------------------------------------------------------------------------

// Each browser-level command is forwarded to the content script of the tab.
// The first message is what the command does on a tab that already has the
// script; the second is sent after injecting the script into a tab that
// predates the install (a fresh script has nothing to toggle, so it opens).
const COMMAND_MESSAGES = {
  "toggle-sidebar": { first: { action: "toggleSidebarShortcut" }, afterInject: { action: "show-sidebar" } },
  "open-command-palette": { first: { action: "open-command-palette" }, afterInject: { action: "open-command-palette" } },
};

// Top-level (not inline in the listener) so the E2E harness can drive the
// real command path through the service worker.
async function handleCommand(command, tab) {
  const route = COMMAND_MESSAGES[command];
  if (!route) return;

  let target = tab;
  if (!target || typeof target.id !== "number") {
    const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    target = active;
  }
  if (!target || typeof target.id !== "number") return;

  const first = await sendToTab(target.id, route.first);
  if (first.ok || !isScriptableUrl(target.url)) return;

  try {
    if (await injectIntoTab(target.id)) await sendToTab(target.id, route.afterInject);
  } catch (e) {
    // Protected page or the user revoked site access; nothing to do.
  }
}

chrome.commands.onCommand.addListener((command, tab) => {
  handleCommand(command, tab);
});
