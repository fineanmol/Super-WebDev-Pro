const CONTENT_SCRIPT = "dist/content.js";
const HUD_HOST_ID = "super-webdev-hud-host";

document.addEventListener("DOMContentLoaded", () => {
  const statusAlert = document.getElementById("status-alert");
  const toolsEl = document.getElementById("content-tools");
  const searchInput = document.getElementById("tool-search");
  const Catalog = window.InspectrCatalog;
  let activeTab = null;
  let statusTimer = null;
  let toolsDisabled = false;
  let activeToolId = null;
  let layout = Catalog.defaultLayout();

  const toolButtons = () => Array.from(toolsEl.querySelectorAll(".feature-button"));

  // Tool grid: Favorites, then a section per category, in the same order as
  // the sidebar (both come from the catalog and the saved "toolLayout").
  // With a search query, one flat list of matches (hidden tools included).
  function buttonFor(tool) {
    const b = document.createElement("button");
    b.type = "button";
    b.id = tool.id;
    b.className = "feature-button";
    b.title = tool.description || tool.name;
    const icon = document.createElement("span");
    icon.className = "icon";
    icon.innerHTML = tool.icon; // static SVG from our own catalog
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = tool.name;
    b.append(icon, name);
    b.disabled = toolsDisabled;
    b.classList.toggle("active-tool", tool.id === activeToolId);
    return b;
  }

  function section(title, tools) {
    const sec = document.createElement("div");
    sec.className = "category-section";
    const h = document.createElement("h2");
    h.className = "category-title";
    h.textContent = title;
    const grid = document.createElement("div");
    grid.className = "features-grid";
    tools.forEach((t) => grid.appendChild(buttonFor(t)));
    sec.append(h, grid);
    return sec;
  }

  function renderTools() {
    const q = searchInput ? searchInput.value.trim() : "";
    toolsEl.textContent = "";
    if (q) {
      const hits = Catalog.searchTools(q, Catalog.LISTED_TOOLS);
      if (!hits.length) {
        const empty = document.createElement("div");
        empty.className = "tool-empty";
        empty.textContent = "No tools match your search.";
        toolsEl.appendChild(empty);
        return;
      }
      toolsEl.appendChild(section(`${hits.length} result${hits.length === 1 ? "" : "s"}`, hits));
      return;
    }
    const view = Catalog.computeLayout(layout);
    const meta = (id) => Catalog.getToolMeta(id);
    if (view.favorites.length) toolsEl.appendChild(section("Favorites", view.favorites.map(meta)));
    view.groups.forEach((g) => toolsEl.appendChild(section(g.category, g.ids.map(meta))));
  }

  chrome.storage.local.get([Catalog.LAYOUT_KEY], (res) => {
    layout = Catalog.normalizeLayout(res && res[Catalog.LAYOUT_KEY]);
    renderTools();
  });
  renderTools();

  if (searchInput) {
    searchInput.addEventListener("input", renderTools);
    // Enter runs the first match.
    searchInput.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      const first = toolsEl.querySelector(".feature-button:not([disabled])");
      if (first) { e.preventDefault(); first.click(); }
    });
    searchInput.focus();
  }

  // Version and shortcut come from the manifest / browser, never hard-coded.
  const versionEl = document.getElementById("ext-version");
  if (versionEl) versionEl.textContent = `v${chrome.runtime.getManifest().version}`;

  chrome.commands.getAll((commands) => {
    const find = (name) => (commands || []).find((c) => c.name === name);
    const toggle = find("toggle-sidebar");
    const palette = find("open-command-palette");
    const tip = document.getElementById("shortcut-tip");
    const kbd = document.getElementById("shortcut-toggle");
    if (!tip || !kbd) return;
    if (toggle && toggle.shortcut) {
      kbd.textContent = toggle.shortcut;
      const paletteKbd = document.getElementById("shortcut-palette");
      const paletteWrap = document.getElementById("shortcut-palette-wrap");
      if (palette && palette.shortcut && paletteKbd) paletteKbd.textContent = palette.shortcut;
      else if (paletteWrap) paletteWrap.remove();
    } else {
      tip.textContent = "Set a keyboard shortcut to open the sidebar under Shortcuts.";
    }
  });

  const shortcutsLink = document.getElementById("open-shortcuts");
  if (shortcutsLink) {
    shortcutsLink.addEventListener("click", (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
      window.close();
    });
  }

  function showStatus(msg, type, sticky = false) {
    clearTimeout(statusTimer);
    statusAlert.textContent = msg;
    statusAlert.style.display = "";
    statusAlert.className = `status-msg ${type}`;
    if (!sticky) {
      statusTimer = setTimeout(() => {
        statusAlert.style.display = "none";
      }, 5000);
    }
  }

  // Pages where no extension can run. Host permissions expose the URL of every
  // http(s)/file page, so a missing URL means a browser-internal page.
  function restrictionFor(tab) {
    const url = tab && tab.url;
    if (!url) return "Inspectr can't run on browser pages. Open a website to use the tools.";
    if (/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url)) {
      return "Chrome doesn't let extensions run on the Web Store. Open another website to use the tools.";
    }
    if (/^file:/i.test(url)) return null;
    if (!/^https?:/i.test(url)) return "Inspectr can't run on this kind of page. Open a website to use the tools.";
    return null;
  }

  function sendToTab(tabId, message) {
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        if (chrome.runtime.lastError) resolve({ ok: false });
        else resolve({ ok: true, response });
      });
    });
  }

  // Add the content script to a tab that predates the install. Returns false
  // when an older copy of the HUD is still on the page (it needs a reload).
  async function injectContentScript(tabId) {
    const [probe] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (hostId) => Boolean(document.getElementById(hostId)),
      args: [HUD_HOST_ID],
    });
    if (probe && probe.result) return false;
    await chrome.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT] });
    return true;
  }

  async function sendWithFallback(tab, message) {
    const first = await sendToTab(tab.id, message);
    if (first.ok) return first;

    if (/^file:/i.test(tab.url || "")) {
      const allowed = await new Promise((r) => chrome.extension.isAllowedFileSchemeAccess(r));
      if (!allowed) {
        showStatus("To use Inspectr on local files, turn on \"Allow access to file URLs\" in the extension's details page.", "info", true);
        return first;
      }
    }

    try {
      const injected = await injectContentScript(tab.id);
      if (!injected) {
        showStatus("Inspectr was updated. Reload this page to use the tools.", "info", true);
        return first;
      }
      return await sendToTab(tab.id, message);
    } catch (e) {
      showStatus("Inspectr can't access this page. Reload it and try again.", "error", true);
      return first;
    }
  }

  const openSidebarBtn = document.getElementById("open-sidebar");
  const openSidebarLabel = document.getElementById("open-sidebar-label");
  let sidebarShown = false;
  function setSidebarShown(shown) {
    sidebarShown = shown;
    if (openSidebarLabel) openSidebarLabel.textContent = shown ? "Hide sidebar" : "Open sidebar";
    if (openSidebarBtn) openSidebarBtn.title = shown ? "Hide the Inspectr sidebar on this page" : "Show the Inspectr sidebar on this page";
  }

  function markActive(toolId) {
    activeToolId = toolId;
    toolButtons().forEach((b) => b.classList.toggle("active-tool", b.id === toolId));
  }

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    activeTab = tabs && tabs[0] ? tabs[0] : null;
    const restriction = restrictionFor(activeTab);
    if (restriction) {
      showStatus(restriction, "info", true);
      toolsDisabled = true;
      toolButtons().forEach((b) => (b.disabled = true));
      if (openSidebarBtn) openSidebarBtn.disabled = true;
      return;
    }
    // Ask the content script (if present) which tool is active and whether
    // the sidebar is showing. Silence is fine.
    sendToTab(activeTab.id, { action: "getActiveTool" }).then(({ ok, response }) => {
      if (!ok || !response) return;
      if (response.activeTool) markActive(response.activeTool);
      setSidebarShown(!!response.sidebarVisible);
    });
  });

  if (openSidebarBtn) {
    openSidebarBtn.addEventListener("click", async () => {
      if (!activeTab || restrictionFor(activeTab)) return;
      const { ok, response } = await sendWithFallback(activeTab, { action: sidebarShown ? "hide-sidebar" : "show-sidebar" });
      if (!ok || !response) return;
      if (response.status === "unsupported") {
        showStatus("The sidebar can't be shown on this kind of document.", "info", true);
        return;
      }
      window.close();
    });
  }

  toolsEl.addEventListener("click", async (e) => {
    const button = e.target.closest(".feature-button");
    if (!button || button.disabled) return;
    if (!activeTab || restrictionFor(activeTab)) return;
    const { ok, response } = await sendWithFallback(activeTab, { action: "toggleTool", tool: button.id });
    if (!ok || !response || !response.status) return;
    markActive(response.isActive ? button.id : null);
    // Close the popup so the user can interact with the tool on the page.
    window.close();
  });
});
