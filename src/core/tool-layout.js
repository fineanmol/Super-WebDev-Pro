// Sidebar layout persistence for the content script: chrome.storage.local
// "toolLayout" (see the layout model in tool-catalog.js). Every open tab
// re-renders when another tab, the popup or Settings changes the layout.
import { LAYOUT_KEY, normalizeLayout, defaultLayout } from "./tool-catalog.js";

let current = defaultLayout();
let loaded = false;
const listeners = new Set();

function emit() {
  for (const fn of listeners) {
    try { fn(current); } catch (e) { /* a listener's failure must not stop the rest */ }
  }
}

export function getLayout() {
  return current;
}

// Calls back once the stored layout is known (immediately if already loaded).
export function loadLayout(cb) {
  if (loaded) { cb(current); return; }
  try {
    chrome.storage.local.get([LAYOUT_KEY], (res) => {
      if (!chrome.runtime.lastError && res) current = normalizeLayout(res[LAYOUT_KEY]);
      loaded = true;
      cb(current);
    });
  } catch (e) {
    loaded = true;
    cb(current);
  }
}

export function saveLayout(layout) {
  current = normalizeLayout(layout);
  emit();
  try { chrome.storage.local.set({ [LAYOUT_KEY]: current }); } catch (e) { /* context gone */ }
}

// Apply a pure update from tool-catalog.js (togglePin, setHidden, ...).
export function updateLayout(fn, ...args) {
  saveLayout(fn(current, ...args));
}

export function resetLayout() {
  current = defaultLayout();
  emit();
  try { chrome.storage.local.remove(LAYOUT_KEY); } catch (e) { /* context gone */ }
}

export function onLayoutChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

try {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !(LAYOUT_KEY in changes)) return;
    const next = normalizeLayout(changes[LAYOUT_KEY].newValue);
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    loaded = true;
    emit();
  });
} catch (e) { /* context gone */ }
