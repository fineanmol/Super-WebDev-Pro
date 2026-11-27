// The sidebar's tool list, rendered from the tool registry and the user's
// layout ("toolLayout"): Favorites at the top, then one collapsible group per
// category. Customization lives here too: right-click or long-press a button
// for the tool menu, drag buttons to reorder or to pin/unpin, click a
// category header to open or close it. Settings > Sidebar edits the same
// layout.
import { state } from "../state.js";
import { TOOL_REGISTRY } from "../core/tool-registry.js";
import {
  computeLayout, togglePin, setHidden, moveTool, placeTool, setExpanded, sectionIds, sectionOf,
  CATEGORIES, getToolMeta,
} from "../core/tool-catalog.js";
import { getLayout, loadLayout, updateLayout, resetLayout, onLayoutChange } from "../core/tool-layout.js";
import { activateTool, deactivateCurrentTool, markKeyHandled } from "../core/tool-manager.js";
import { escapeHTML } from "../utils.js";
import { showToast } from "./toast.js";

const LONG_PRESS_MS = 550;
// Category headers carry no chevron: at the HUD's 12px minimum the label
// needs the whole rail width. Open groups are tinted instead (hud.js).
const OVERLAY_TOOLS = new Set(["settings", "responsive-viewer"]);

const slug = (category) => category.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const listEl = () => (state.sidebarEl ? state.sidebarEl.querySelector(".sidebar-pinned") : null);

// Categories opened for this page only, because the active tool lives there.
const peeked = new Set();

function toolButtonHTML(tool, section, collapsed) {
  const name = escapeHTML(tool.name);
  return `<button class="sidebar-btn${collapsed ? " collapsed-item" : ""}" id="sbtn-${tool.id}" type="button" data-tool="${tool.id}" data-section="${escapeHTML(section)}" draggable="true" title="${name}" aria-label="${name}">${tool.icon}<div class="sidebar-tip">${name}</div></button>`;
}

export function renderToolList() {
  const list = listEl();
  if (!list) return;
  const scrollTop = list.scrollTop;
  const { favorites, groups } = computeLayout(getLayout());
  const byId = new Map(TOOL_REGISTRY.map((t) => [t.id, t]));
  const parts = [];
  for (const id of favorites) parts.push(toolButtonHTML(byId.get(id), "favorites", false));
  if (favorites.length && groups.length) parts.push('<div class="sidebar-divider sidebar-fav-divider" aria-hidden="true"></div>');
  for (const g of groups) {
    const open = g.expanded || peeked.has(g.category);
    const label = `${g.category} (${g.ids.length} tool${g.ids.length === 1 ? "" : "s"})`;
    parts.push(`<button class="sidebar-cat" id="scat-${slug(g.category)}" type="button" data-category="${escapeHTML(g.category)}" aria-expanded="${open}" title="${escapeHTML(label)}" aria-label="${escapeHTML(label)}"><span>${escapeHTML(g.short)}</span></button>`);
    for (const id of g.ids) parts.push(toolButtonHTML(byId.get(id), g.category, !open));
  }
  list.innerHTML = parts.join("");
  list.scrollTop = scrollTop;
  markActiveButton();
  if (typeof state.refreshToolListOverflow === "function") state.refreshToolListOverflow();
}

// Mark the active tool's button; open its category if it is collapsed and
// keep the button fully visible in the scrolling list.
export function markActiveButton() {
  if (!state.sidebarEl) return;
  state.sidebarEl.querySelectorAll(".sidebar-btn.active-tool").forEach((b) => b.classList.remove("active-tool"));
  if (state.activeTool) {
    const btnId = state.activeTool === "settings" ? "sbtn-settings-drawer" : `sbtn-${state.activeTool}`;
    const activeBtn = state.shadowRoot.getElementById(btnId);
    if (activeBtn) {
      if (activeBtn.classList.contains("collapsed-item")) {
        const cat = activeBtn.dataset.section;
        peeked.add(cat);
        setGroupOpen(cat, true);
      }
      activeBtn.classList.add("active-tool");
      const list = activeBtn.closest(".sidebar-pinned");
      if (list) {
        const top = activeBtn.offsetTop - list.offsetTop;
        const bottom = top + activeBtn.offsetHeight;
        if (top < list.scrollTop + 6) list.scrollTop = Math.max(0, top - 6);
        else if (bottom > list.scrollTop + list.clientHeight - 6) list.scrollTop = bottom - list.clientHeight + 6;
      }
    }
  }
  state.sidebarEl.querySelectorAll(".sidebar-btn").forEach((btn) => {
    btn.setAttribute("aria-pressed", btn.classList.contains("active-tool") ? "true" : "false");
  });
}

// Show/hide one group's buttons without a full re-render.
function setGroupOpen(category, open) {
  const list = listEl();
  if (!list) return;
  const header = list.querySelector(`.sidebar-cat[data-category="${CSS.escape(category)}"]`);
  if (header) header.setAttribute("aria-expanded", String(open));
  list.querySelectorAll(`.sidebar-btn[data-section="${CSS.escape(category)}"]`).forEach((b) => b.classList.toggle("collapsed-item", !open));
  if (typeof state.refreshToolListOverflow === "function") state.refreshToolListOverflow();
}

function toggleCategory(category) {
  const open = !(getLayout().expanded.includes(category) || peeked.has(category));
  peeked.delete(category);
  updateLayout(setExpanded, category, open);
}

function onToolClick(id) {
  if (state.activeTool === id) {
    if (!OVERLAY_TOOLS.has(id) && state.drawerEl && !state.drawerEl.classList.contains("visible")) {
      state.drawerEl.classList.add("visible");
    } else {
      deactivateCurrentTool();
    }
  } else {
    activateTool(id);
  }
}

// ---------------------------------------------------------------------------
// Context menu (right-click, long-press, or the keyboard's menu key)
// ---------------------------------------------------------------------------
let menuEl = null;
let menuCleanup = null;

export function closeToolMenu({ restoreFocus = false } = {}) {
  if (!menuEl) return false;
  const anchor = menuEl.__anchor;
  menuEl.remove();
  menuEl = null;
  if (menuCleanup) { menuCleanup(); menuCleanup = null; }
  if (restoreFocus && anchor && anchor.isConnected) {
    try { anchor.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  return true;
}

function toolMenuItems(id) {
  const layout = getLayout();
  const section = sectionOf(layout, id);
  const ids = sectionIds(layout, section);
  const i = ids.indexOf(id);
  const pinned = section === "favorites";
  return [
    { cmd: "pin", label: pinned ? "Remove from Favorites" : "Add to Favorites" },
    { cmd: "up", label: "Move up", disabled: i <= 0 },
    { cmd: "down", label: "Move down", disabled: i < 0 || i >= ids.length - 1 },
    { cmd: "hide", label: "Hide from sidebar" },
    { sep: true },
    { cmd: "customize", label: "Customize sidebar…" },
    { cmd: "reset", label: "Reset sidebar layout" },
  ];
}

function categoryMenuItems(category) {
  const open = getLayout().expanded.includes(category) || peeked.has(category);
  return [
    { cmd: "toggle", label: open ? "Collapse group" : "Expand group" },
    { cmd: "expand-all", label: "Expand all groups" },
    { cmd: "collapse-all", label: "Collapse all groups" },
    { sep: true },
    { cmd: "customize", label: "Customize sidebar…" },
    { cmd: "reset", label: "Reset sidebar layout" },
  ];
}

export function openSidebarCustomizer() {
  activateTool("settings");
  import("../features/settings.js").then((m) => m.showSettingsTab && m.showSettingsTab("sidebar"));
}

function runMenuCommand(cmd, target) {
  const { tool, category } = target;
  switch (cmd) {
    case "pin": {
      const was = getLayout().favorites.includes(tool);
      updateLayout(togglePin, tool);
      showToast(was ? `${getToolMeta(tool).name} removed from Favorites` : `${getToolMeta(tool).name} added to Favorites`);
      break;
    }
    case "up": updateLayout(moveTool, tool, -1); break;
    case "down": updateLayout(moveTool, tool, 1); break;
    case "hide":
      if (state.activeTool === tool) deactivateCurrentTool({ quiet: true });
      updateLayout(setHidden, tool, true);
      showToast(`${getToolMeta(tool).name} hidden. Find it in the command palette or Settings > Sidebar`);
      break;
    case "toggle": toggleCategory(category); break;
    case "expand-all": peeked.clear(); updateLayout((l) => ({ ...l, expanded: CATEGORIES.map((c) => c.id) })); break;
    case "collapse-all": peeked.clear(); updateLayout((l) => ({ ...l, expanded: [] })); break;
    case "customize": openSidebarCustomizer(); break;
    case "reset": peeked.clear(); resetLayout(); showToast("Sidebar layout reset"); break;
    default: break;
  }
}

function openMenu(anchor, target, items, point = null) {
  closeToolMenu();
  menuEl = document.createElement("div");
  menuEl.className = "sidebar-menu";
  menuEl.setAttribute("role", "menu");
  menuEl.setAttribute("aria-label", target.tool ? `${getToolMeta(target.tool).name} options` : `${target.category} group options`);
  menuEl.__anchor = anchor;
  menuEl.innerHTML = items.map((it) => it.sep
    ? '<div class="sidebar-menu-sep" role="separator"></div>'
    : `<button type="button" role="menuitem" class="sidebar-menu-item" data-cmd="${it.cmd}"${it.disabled ? " disabled" : ""}>${escapeHTML(it.label)}</button>`).join("");
  state.shadowRoot.appendChild(menuEl);

  // Open on the page side of the toolbar, next to the button.
  const r = anchor.getBoundingClientRect();
  const m = menuEl.getBoundingClientRect();
  const left = state.sidebarPosition === "left" ? r.right + 10 : r.left - m.width - 10;
  let top = point ? point.y - 12 : r.top;
  top = Math.max(8, Math.min(top, window.innerHeight - m.height - 8));
  menuEl.style.left = `${Math.max(8, Math.min(left, window.innerWidth - m.width - 8))}px`;
  menuEl.style.top = `${top}px`;

  const enabled = () => Array.from(menuEl.querySelectorAll(".sidebar-menu-item:not([disabled])"));
  menuEl.addEventListener("click", (e) => {
    const item = e.target.closest(".sidebar-menu-item");
    if (!item || item.disabled) return;
    const cmd = item.dataset.cmd;
    closeToolMenu();
    runMenuCommand(cmd, target);
  });
  menuEl.addEventListener("keydown", (e) => {
    const items = enabled();
    const at = items.indexOf(state.shadowRoot.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      markKeyHandled(e);
      closeToolMenu({ restoreFocus: true });
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    } else if (e.key === "Tab") {
      closeToolMenu();
    }
  });
  // Any press outside the menu closes it.
  const outside = (e) => {
    if (!menuEl) return;
    const path = e.composedPath ? e.composedPath() : [];
    if (path.includes(menuEl)) return;
    // The HUD's shadow root is closed, so from window the path stops at our
    // host: hit-test the menu itself instead.
    if (state.shadowRoot && path[0] === state.hostEl && typeof e.clientX === "number") {
      const hit = state.shadowRoot.elementFromPoint(e.clientX, e.clientY);
      if (hit && menuEl.contains(hit)) return;
    }
    closeToolMenu();
  };
  const onScrollOrResize = () => closeToolMenu();
  window.addEventListener("pointerdown", outside, true);
  window.addEventListener("resize", onScrollOrResize);
  menuCleanup = () => {
    window.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("resize", onScrollOrResize);
  };
  const first = enabled()[0];
  if (first) first.focus({ preventScroll: true });
}

function openMenuFor(el, point) {
  if (el.classList.contains("sidebar-cat")) {
    openMenu(el, { category: el.dataset.category }, categoryMenuItems(el.dataset.category), point);
  } else if (el.dataset.tool) {
    openMenu(el, { tool: el.dataset.tool }, toolMenuItems(el.dataset.tool), point);
  }
}

// ---------------------------------------------------------------------------
// Drag to reorder (HTML5 drag and drop inside the shadow root)
// ---------------------------------------------------------------------------
let dragId = null;

function clearDropMarks(list) {
  list.querySelectorAll(".drop-before, .drop-after").forEach((el) => el.classList.remove("drop-before", "drop-after"));
}

// Where a drop at this point would land: { section, beforeId, el, after }.
function dropTarget(e) {
  const el = e.target.closest && e.target.closest(".sidebar-btn[data-tool], .sidebar-cat, .sidebar-fav-divider");
  if (!el || !dragId) return null;
  const meta = getToolMeta(dragId);
  if (el.classList.contains("sidebar-cat")) {
    const section = el.dataset.category;
    return section === meta.category ? { section, beforeId: null, el, after: true } : null;
  }
  if (el.classList.contains("sidebar-fav-divider")) return { section: "favorites", beforeId: null, el, after: false };
  const section = el.dataset.section;
  if (section !== "favorites" && section !== meta.category) return null;
  const r = el.getBoundingClientRect();
  const after = e.clientY > r.top + r.height / 2;
  const list = listEl();
  const ids = Array.from(list.querySelectorAll(`.sidebar-btn[data-section="${CSS.escape(section)}"]`)).map((b) => b.dataset.tool);
  const idx = ids.indexOf(el.dataset.tool);
  const beforeId = after ? (ids[idx + 1] || null) : el.dataset.tool;
  if (beforeId === dragId || (el.dataset.tool === dragId)) return { section, beforeId, el, after, noop: true };
  return { section, beforeId, el, after };
}

// ---------------------------------------------------------------------------
// Wiring (once per HUD)
// ---------------------------------------------------------------------------
export function setupToolList() {
  const list = listEl();
  if (!list) return;

  let pressTimer = null;
  let pressStart = null;
  let suppressClick = false;
  const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; pressStart = null; };

  list.addEventListener("click", (e) => {
    if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
    const cat = e.target.closest(".sidebar-cat");
    if (cat) { toggleCategory(cat.dataset.category); return; }
    const btn = e.target.closest(".sidebar-btn[data-tool]");
    if (btn) onToolClick(btn.dataset.tool);
  });

  list.addEventListener("contextmenu", (e) => {
    const el = e.target.closest(".sidebar-btn[data-tool], .sidebar-cat");
    if (!el) return;
    e.preventDefault();
    cancelPress();
    const point = e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : null;
    openMenuFor(el, point);
  });

  // Long-press (touch, pen or a held mouse button) opens the same menu.
  list.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const el = e.target.closest(".sidebar-btn[data-tool], .sidebar-cat");
    if (!el) return;
    cancelPress();
    pressStart = { x: e.clientX, y: e.clientY };
    pressTimer = setTimeout(() => {
      pressTimer = null;
      suppressClick = true;
      openMenuFor(el, pressStart);
      // A click that never comes (pointer released elsewhere) must not eat
      // the next real one.
      setTimeout(() => { suppressClick = false; }, 1500);
    }, LONG_PRESS_MS);
  });
  list.addEventListener("pointermove", (e) => {
    if (pressStart && Math.abs(e.clientX - pressStart.x) + Math.abs(e.clientY - pressStart.y) > 8) cancelPress();
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach((type) => list.addEventListener(type, () => { if (pressTimer) cancelPress(); }));

  list.addEventListener("dragstart", (e) => {
    const btn = e.target.closest && e.target.closest(".sidebar-btn[data-tool]");
    if (!btn) return;
    cancelPress();
    closeToolMenu();
    dragId = btn.dataset.tool;
    btn.classList.add("dragging");
    try {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", dragId);
    } catch (err) { /* ignore */ }
  });
  list.addEventListener("dragover", (e) => {
    const t = dropTarget(e);
    clearDropMarks(list);
    if (!t) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = "move"; } catch (err) { /* ignore */ }
    if (!t.noop) t.el.classList.add(t.after ? "drop-after" : "drop-before");
  });
  list.addEventListener("dragleave", (e) => {
    if (!list.contains(e.relatedTarget)) clearDropMarks(list);
  });
  list.addEventListener("drop", (e) => {
    const t = dropTarget(e);
    clearDropMarks(list);
    if (!t) return;
    e.preventDefault();
    const id = dragId;
    dragId = null;
    if (t.noop) return;
    updateLayout(placeTool, id, t.section, t.beforeId);
  });
  list.addEventListener("dragend", () => {
    dragId = null;
    clearDropMarks(list);
    list.querySelectorAll(".dragging").forEach((el) => el.classList.remove("dragging"));
  });

  renderToolList();
  loadLayout(() => renderToolList());
  if (!subscribed) {
    subscribed = true;
    onLayoutChange(() => renderToolList());
  }
}

let subscribed = false;
