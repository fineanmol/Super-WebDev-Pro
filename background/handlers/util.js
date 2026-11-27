// Background handlers for the "util" tool group (QR Code, Encoder / Decoder,
// Regex Tester, Form Filler, UTM Builder, Todo Tasks, Sticky Notes, Tab
// Manager, Open Multiple URLs, Clear Browsing Data).
//
// Content scripts call these with sendBg("util:<actionName>", payload). The
// router has already checked that the sender is one of our content scripts in
// a real tab (sender.tab.id is set). Every field of the payload is validated
// here: the page around the content script is not trusted.

const MAX_URL = 4096;
const SESSIONS_KEY = "tabSessions";
const MAX_SESSIONS = 50;
const MAX_SESSION_TABS = 500;

function str(v, max = 200) {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function httpUrl(v) {
  if (typeof v !== "string" || !v || v.length > MAX_URL) return null;
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch (e) {
    return null;
  }
}

function tabIdList(v, max = 500) {
  if (!Array.isArray(v) || !v.length || v.length > max) throw new Error("Give a list of tab ids.");
  const ids = v.filter((x) => Number.isInteger(x) && x >= 0);
  if (ids.length !== v.length) throw new Error("Invalid tab id.");
  return [...new Set(ids)];
}

async function requirePermission(permission) {
  const ok = await chrome.permissions.contains({ permissions: [permission] });
  if (!ok) throw new Error(`The "${permission}" permission has not been granted.`);
}

// Session URLs we can reopen: web pages only (no chrome://, file:, etc.).
function restorableUrl(u) {
  return httpUrl(u);
}

function tabSummary(t) {
  return {
    id: t.id, windowId: t.windowId, index: t.index, title: str(t.title, 300), url: str(t.url, MAX_URL),
    active: !!t.active, pinned: !!t.pinned, audible: !!t.audible, muted: !!(t.mutedInfo && t.mutedInfo.muted),
    discarded: !!t.discarded, lastAccessed: typeof t.lastAccessed === "number" ? t.lastAccessed : 0,
  };
}

function getSessions() {
  return chrome.storage.local.get(SESSIONS_KEY).then((r) => (Array.isArray(r[SESSIONS_KEY]) ? r[SESSIONS_KEY] : []));
}

const BROWSING_TYPES = new Set(["cache", "cacheStorage", "cookies", "localStorage", "indexedDB", "serviceWorkers", "fileSystems", "webSQL", "history", "downloads", "formData"]);
// Only these can be limited to one site (browsingData "origins" filter).
const ORIGIN_TYPES = new Set(["cache", "cacheStorage", "cookies", "localStorage", "indexedDB", "serviceWorkers", "fileSystems", "webSQL"]);

export const handlers = {
  // { algo: "sha1"|"sha256"|"sha512", text } -> hex digest. Used on plain
  // http pages, where SubtleCrypto is unavailable to the content script.
  async hash(request) {
    const algos = { sha1: "SHA-1", sha256: "SHA-256", sha512: "SHA-512" };
    const algo = algos[request.algo];
    if (!algo) throw new Error("Unknown hash algorithm.");
    if (typeof request.text !== "string" || request.text.length > 5_000_000) throw new Error("Text missing or too long.");
    const buf = await crypto.subtle.digest(algo, new TextEncoder().encode(request.text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  },

  // Open Multiple URLs: { url, active } -> opens one http(s) tab after the
  // sender's tab. No "tabs" permission is needed for chrome.tabs.create.
  async openTab(request, sender) {
    const url = httpUrl(request.url);
    if (!url) throw new Error("Only http and https links can be opened.");
    const offset = Number.isInteger(request.offset) && request.offset >= 0 && request.offset < 1000 ? request.offset : 0;
    const tab = await chrome.tabs.create({
      url,
      active: request.active === true,
      windowId: sender.tab.windowId,
      index: typeof sender.tab.index === "number" ? sender.tab.index + 1 + offset : undefined,
      openerTabId: sender.tab.id,
    });
    return { tabId: tab.id };
  },

  // ---- Tab Manager (optional "tabs" permission) --------------------------
  async tabsList(request, sender) {
    await requirePermission("tabs");
    const tabs = await chrome.tabs.query({});
    const wins = await chrome.windows.getAll({});
    return {
      currentTabId: sender.tab.id,
      currentWindowId: sender.tab.windowId,
      windows: wins.map((w) => ({ id: w.id, focused: !!w.focused, incognito: !!w.incognito })),
      tabs: tabs.map(tabSummary),
    };
  },

  async tabsActivate(request) {
    await requirePermission("tabs");
    const [id] = tabIdList([request.tabId], 1);
    const tab = await chrome.tabs.update(id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    return { ok: true };
  },

  async tabsClose(request, sender) {
    await requirePermission("tabs");
    // Never close the tab the request came from: the user would lose the
    // panel they are working in.
    const ids = tabIdList(request.tabIds).filter((id) => id !== sender.tab.id);
    if (ids.length) await chrome.tabs.remove(ids);
    return { closed: ids.length };
  },

  // { tabIds, target: "new" | windowId } -> moves tabs to a window.
  async tabsMove(request, sender) {
    await requirePermission("tabs");
    const ids = tabIdList(request.tabIds);
    if (request.target === "new") {
      const [first, ...rest] = ids;
      const win = await chrome.windows.create({ tabId: first, focused: false });
      if (rest.length) await chrome.tabs.move(rest, { windowId: win.id, index: -1 });
      return { windowId: win.id, moved: ids.length };
    }
    if (!Number.isInteger(request.target)) throw new Error("Choose a window.");
    await chrome.tabs.move(ids, { windowId: request.target, index: -1 });
    return { windowId: request.target, moved: ids.length, current: sender.tab.windowId };
  },

  // { name, tabIds? } -> saves a session (all web tabs of every window, or
  // the given tabs) to chrome.storage.local.
  async sessionSave(request) {
    await requirePermission("tabs");
    let tabs = await chrome.tabs.query({});
    if (Array.isArray(request.tabIds) && request.tabIds.length) {
      const want = new Set(tabIdList(request.tabIds));
      tabs = tabs.filter((t) => want.has(t.id));
    }
    const kept = tabs.filter((t) => restorableUrl(t.url)).slice(0, MAX_SESSION_TABS);
    if (!kept.length) throw new Error("There are no web pages to save.");
    const name = str(request.name, 80).trim() || `Session ${new Date().toLocaleString()}`;
    const winIds = [...new Set(kept.map((t) => t.windowId))];
    const session = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      name,
      created: Date.now(),
      windows: winIds.map((w) => kept.filter((t) => t.windowId === w).map((t) => ({ url: t.url, title: str(t.title, 200), pinned: !!t.pinned }))),
    };
    const list = await getSessions();
    list.unshift(session);
    await chrome.storage.local.set({ [SESSIONS_KEY]: list.slice(0, MAX_SESSIONS) });
    return { id: session.id, tabs: kept.length, windows: winIds.length };
  },

  // { id, newWindow } -> reopens a saved session.
  async sessionRestore(request, sender) {
    await requirePermission("tabs");
    const s = (await getSessions()).find((x) => x.id === request.id);
    if (!s) throw new Error("That session no longer exists.");
    let opened = 0;
    for (const win of s.windows) {
      const urls = win.map((t) => restorableUrl(t.url)).filter(Boolean);
      if (!urls.length) continue;
      if (request.newWindow === false) {
        for (const url of urls) { await chrome.tabs.create({ url, active: false, windowId: sender.tab.windowId }); opened++; }
      } else {
        await chrome.windows.create({ url: urls, focused: false });
        opened += urls.length;
      }
    }
    return { opened };
  },

  async sessionDelete(request) {
    const list = await getSessions();
    const next = list.filter((x) => x.id !== request.id);
    await chrome.storage.local.set({ [SESSIONS_KEY]: next });
    return { deleted: list.length - next.length };
  },

  // ---- Clear Browsing Data (optional "browsingData" permission) ----------
  // { scope: "site" | "all", since: ms epoch (0 = all time), types: [..] }
  async clearData(request, sender) {
    await requirePermission("browsingData");
    if (!chrome.browsingData) throw new Error("Browsing data access is not available.");
    const types = Array.isArray(request.types) ? request.types.filter((t) => BROWSING_TYPES.has(t)) : [];
    if (!types.length || types.length !== request.types.length) throw new Error("Choose what to clear.");
    const since = Number.isFinite(request.since) && request.since >= 0 && request.since <= Date.now() ? request.since : 0;
    const options = { since };
    if (request.scope === "site") {
      // Only ever the site of the tab that asked.
      let origin;
      try { origin = new URL(sender.tab.url).origin; } catch (e) { origin = null; }
      if (!origin || !/^https?:/.test(origin)) throw new Error("This page has no web origin to clear.");
      const bad = types.filter((t) => !ORIGIN_TYPES.has(t));
      if (bad.length) throw new Error(`${bad.join(", ")} cannot be limited to one site.`);
      options.origins = [origin];
    } else if (request.scope !== "all") {
      throw new Error("Unknown scope.");
    }
    const dataTypes = Object.fromEntries(types.map((t) => [t, true]));
    const started = Date.now();
    await chrome.browsingData.remove(options, dataTypes);
    return { cleared: types, origins: options.origins || null, since, ms: Date.now() - started };
  },
};
