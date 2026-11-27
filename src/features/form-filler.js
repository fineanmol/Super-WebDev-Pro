// Form Filler: fills every form on the page with realistic, clearly fictional
// test data chosen by each field's autocomplete token, type, name and label;
// respects min/max/step/maxlength; fires input and change events so
// frameworks notice; saves the current values as reusable profiles; clears
// forms and undoes the last fill.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { showToast } from "../ui/toast.js";
import { showOutlines, hideOutlines } from "../ui/multi-outline.js";
import { toolName } from "../core/tool-catalog.js";
import { registerCleanup } from "../core/tool-manager.js";
import { utShell, h, storageGet, storageSet, uid } from "./util/ui.js";
import { makePersona, classify, valueFor, typedValue } from "./util/fake-data.js";

const PROFILES_KEY = "formFillerProfiles";
const PREFS_KEY = "formFillerPrefs";
const SKIP_TYPES = new Set(["hidden", "submit", "button", "reset", "image", "file"]);
const TYPED = new Set(["date", "datetime-local", "time", "month", "week", "color", "number", "range"]);

function labelOf(el) {
  try {
    if (el.labels && el.labels.length) {
      // A label that wraps its control would also read the control's own
      // text (a select's options); leave the controls out.
      const clone = el.labels[0].cloneNode(true);
      clone.querySelectorAll("input, select, textarea, button, datalist").forEach((n) => n.remove());
      const t = clone.textContent.replace(/\s+/g, " ").trim();
      if (t) return t;
    }
  } catch (e) {}
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const t = by.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((n) => n.textContent).join(" ").trim();
    if (t) return t;
  }
  return (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.name || el.id || "").trim();
}

function isShown(el) {
  if (el.closest("[hidden], [inert]")) return false;
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 || r.height > 0;
}

// Every fillable control on the page, grouped by form.
function scan() {
  const els = Array.from(document.querySelectorAll("input, textarea, select")).filter((el) => {
    if (el.disabled || el.readOnly) return false;
    if (el.tagName === "INPUT" && SKIP_TYPES.has((el.type || "").toLowerCase())) return false;
    return isShown(el);
  });
  const groups = new Map();
  for (const el of els) {
    const form = el.form || null;
    if (!groups.has(form)) groups.set(form, []);
    groups.get(form).push(el);
  }
  return Array.from(groups, ([form, fields], i) => ({ form, fields, index: i }));
}

function formLabel(form, i) {
  if (!form) return "Fields outside a form";
  const heading = form.querySelector("legend, h1, h2, h3, h4");
  const name = form.getAttribute("aria-label") || (heading && heading.textContent.trim()) || form.id || form.getAttribute("name");
  return name ? name.slice(0, 60) : `Form ${i + 1}`;
}

const nativeSetter = (el) => {
  const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const d = Object.getOwnPropertyDescriptor(proto, "value");
  return d && d.set;
};

function fire(el) {
  el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function setValue(el, v) {
  const set = nativeSetter(el);
  if (set) set.call(el, v); else el.value = v;
  fire(el);
}

function setChecked(el, on) {
  if (el.checked === on) return;
  // A click runs the page's own handlers the way a user would.
  el.click();
  if (el.checked !== on) { el.checked = on; fire(el); }
}

function snapshot(el) {
  if (el.tagName === "SELECT") return { el, selected: Array.from(el.options).map((o) => o.selected) };
  if (el.type === "checkbox" || el.type === "radio") return { el, checked: el.checked };
  return { el, value: el.value };
}

function restore(s) {
  const el = s.el;
  if (!el.isConnected) return;
  if (s.selected) {
    Array.from(el.options).forEach((o, i) => { o.selected = !!s.selected[i]; });
    fire(el);
  } else if (s.checked !== undefined) {
    if (el.checked !== s.checked) { el.checked = s.checked; fire(el); }
  } else {
    setValue(el, s.value);
  }
}

const isPlaceholderOption = (o, i) => !o.value || (i === 0 && /^(select|choose|pick|please|--|—|\s*$)/i.test(o.textContent.trim()));

function fieldKey(el) {
  return (el.name || el.id || labelOf(el) || "").slice(0, 80);
}

function fillField(el, persona, opts, profile, radiosDone) {
  const tag = el.tagName;
  const type = (el.type || "").toLowerCase();
  const key = fieldKey(el);
  const fromProfile = profile && Object.prototype.hasOwnProperty.call(profile.values, key) ? profile.values[key] : undefined;

  if (type === "radio") {
    const groupKey = `${el.form ? "f" : "d"}:${el.name}`;
    if (!el.name || radiosDone.has(groupKey)) return null;
    radiosDone.add(groupKey);
    const scope = el.form || document;
    const group = Array.from(scope.querySelectorAll(`input[type="radio"]`)).filter((r) => r.name === el.name && !r.disabled && isShown(r));
    if (!group.length) return null;
    if (opts.onlyEmpty && group.some((r) => r.checked)) return null;
    const choice = (fromProfile !== undefined && group.find((r) => r.value === fromProfile)) || group[Math.floor(Math.random() * group.length)];
    setChecked(choice, true);
    return { el: choice, label: labelOf(choice) || el.name, value: choice.value };
  }
  if (type === "checkbox") {
    if (opts.onlyEmpty && el.checked) return null;
    let on;
    if (fromProfile !== undefined) on = fromProfile === true || fromProfile === "true";
    else if (opts.checkboxes === "all") on = true;
    else if (opts.checkboxes === "none") on = false;
    else on = el.required || Math.random() < 0.5;
    setChecked(el, on);
    return { el, label: labelOf(el), value: on ? "checked" : "unchecked" };
  }
  if (tag === "SELECT") {
    const options = Array.from(el.options).map((o, i) => ({ o, i })).filter(({ o, i }) => !o.disabled && !isPlaceholderOption(o, i));
    if (!options.length) return null;
    if (opts.onlyEmpty && el.selectedIndex > 0 && !isPlaceholderOption(el.options[el.selectedIndex], el.selectedIndex)) return null;
    let chosen = null;
    if (fromProfile !== undefined) chosen = options.find(({ o }) => o.value === fromProfile);
    if (!chosen) {
      const kind = classify(el, labelOf(el));
      if (kind === "country") chosen = options.find(({ o }) => o.value.toUpperCase() === persona.countryCode || o.textContent.trim() === persona.country);
      if (kind === "state") chosen = options.find(({ o }) => o.value.toUpperCase() === persona.state.toUpperCase() || o.textContent.trim() === persona.state);
    }
    if (!chosen) chosen = options[Math.floor(Math.random() * options.length)];
    if (el.multiple) Array.from(el.options).forEach((o) => { o.selected = false; });
    chosen.o.selected = true;
    el.selectedIndex = el.multiple ? el.selectedIndex : chosen.i;
    fire(el);
    return { el, label: labelOf(el), value: chosen.o.textContent.trim() };
  }

  if (opts.onlyEmpty && el.value) return null;
  let v;
  if (fromProfile !== undefined) v = String(fromProfile);
  else if (type === "date" && classify(el, labelOf(el)) === "birth") v = typedValue(el, persona.birth);
  else if (TYPED.has(type)) v = typedValue(el);
  else {
    const kind = classify(el, labelOf(el));
    v = valueFor(kind, persona);
    if (kind === "phone" && el.pattern && /^\[?\\d|^\[0-9\]/.test(el.pattern)) v = persona.phoneDigits;
  }
  if (v === null || v === undefined) return null;
  if (el.maxLength > 0 && v.length > el.maxLength) v = v.slice(0, el.maxLength);
  setValue(el, v);
  return { el, label: labelOf(el), value: v };
}

const CSS = `
  .ff-forms .ut-item { cursor: default; }
  .ff-forms .count { color: var(--text-secondary); }
  .ff-result { max-height: 240px; overflow: auto; }
  .ff-result .ut-item { padding: 5px 8px; cursor: pointer; }
  .ff-result .lbl { color: var(--text-secondary); }
  .ff-result .val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #e6fffa; }
`;

export async function setupFormFiller() {
  const [profiles0, prefs0] = await Promise.all([storageGet(PROFILES_KEY, []), storageGet(PREFS_KEY, {})]);
  if (state.activeTool !== "form-filler") return;
  let profiles = Array.isArray(profiles0) ? profiles0.filter((p) => p && typeof p.name === "string" && p.values && typeof p.values === "object") : [];
  const prefs = Object.assign({ onlyEmpty: false, checkboxes: "random" }, prefs0 || {});

  const html = utShell(`
    <div class="ut-card">
      <div class="ut-card-title"><span id="ff-summary">Scanning…</span><button type="button" class="ut-btn small" id="ff-rescan">Rescan</button></div>
      <div class="ut-list ff-forms" id="ff-forms"></div>
    </div>

    <div class="ut-card">
      <label class="ut-label">Data
        <select class="ut-select" id="ff-source"></select>
      </label>
      <label class="ut-label inline"><input type="checkbox" id="ff-only-empty"${prefs.onlyEmpty ? " checked" : ""}> Only fill empty fields</label>
      <label class="ut-label">Checkboxes
        <select class="ut-select" id="ff-checkboxes">
          <option value="random"${prefs.checkboxes === "random" ? " selected" : ""}>Required ones, plus some at random</option>
          <option value="all"${prefs.checkboxes === "all" ? " selected" : ""}>Check all</option>
          <option value="none"${prefs.checkboxes === "none" ? " selected" : ""}>Leave unchecked</option>
        </select>
      </label>
      <div class="ut-grid2">
        <button type="button" class="ut-btn primary" id="ff-fill">Fill all forms</button>
        <button type="button" class="ut-btn" id="ff-clear">Clear all</button>
      </div>
      <button type="button" class="ut-btn" id="ff-undo" disabled>Undo last fill</button>
    </div>

    <div class="ut-ok" id="ff-status" role="status"></div>
    <div class="ut-list ff-result" id="ff-result"></div>

    <details class="ut-card" id="ff-profiles-box">
      <summary>Profiles</summary>
      <div class="ut-muted">Save what is in the fields now (for example a test account you typed in) and reuse it on any site.</div>
      <div class="ut-row"><input class="ut-input grow" id="ff-profile-name" placeholder="Profile name" maxlength="60"><button type="button" class="ut-btn" id="ff-profile-save">Save current values</button></div>
      <div class="ut-list" id="ff-profile-list"></div>
    </details>
  `, CSS);

  openDrawer(toolName("form-filler"), "Realistic test data for every form", html, (slot) => {
    const $ = (s) => slot.querySelector(s);
    let groups = [];
    let undo = null;

    const opts = () => ({ onlyEmpty: $("#ff-only-empty").checked, checkboxes: $("#ff-checkboxes").value });
    const savePrefs = () => storageSet(PREFS_KEY, opts());

    function renderSources() {
      const cur = $("#ff-source").value;
      $("#ff-source").innerHTML = `<option value="">A new random person each fill</option>` + profiles.map((p) => `<option value="${h(p.id)}">Profile: ${h(p.name)}</option>`).join("");
      if (profiles.some((p) => p.id === cur)) $("#ff-source").value = cur;
      $("#ff-profile-list").innerHTML = profiles.length
        ? profiles.map((p) => `<div class="ut-item"><div class="main"><span class="ut-ellipsis">${h(p.name)}</span><span class="ut-muted">${Object.keys(p.values).length} fields</span></div><button type="button" class="ut-btn small" data-use="${h(p.id)}">Use</button><button type="button" class="ut-btn small danger" data-del="${h(p.id)}" aria-label="Delete profile ${h(p.name)}">Delete</button></div>`).join("")
        : `<div class="ut-empty">No profiles yet.</div>`;
    }

    function rescan() {
      groups = scan();
      const total = groups.reduce((n, g) => n + g.fields.length, 0);
      const formCount = groups.filter((g) => g.form).length;
      $("#ff-summary").textContent = total ? `${total} field${total === 1 ? "" : "s"} in ${formCount} form${formCount === 1 ? "" : "s"}${groups.some((g) => !g.form) ? " + loose fields" : ""}` : "No fillable fields";
      const box = $("#ff-forms");
      box.innerHTML = total ? groups.map((g, i) => `
        <div class="ut-item" data-group="${i}">
          <div class="main"><span class="ut-ellipsis">${h(formLabel(g.form, i))}</span><span class="count">${g.fields.length} field${g.fields.length === 1 ? "" : "s"}</span></div>
          <button type="button" class="ut-btn small" data-fill="${i}" aria-label="Fill ${h(formLabel(g.form, i))}">Fill</button>
          <button type="button" class="ut-btn small" data-clear="${i}" aria-label="Clear ${h(formLabel(g.form, i))}">Clear</button>
        </div>`).join("")
        : `<div class="ut-empty">This page has no visible, editable form fields. Open a page with a form, or reveal it, then press Rescan.</div>`;
      $("#ff-fill").disabled = !total;
      $("#ff-clear").disabled = !total;
    }

    function fill(targetGroups) {
      rescan();
      const list = targetGroups ? targetGroups.map((i) => groups[i]).filter(Boolean) : groups;
      const src = $("#ff-source").value;
      const profile = profiles.find((p) => p.id === src) || null;
      const persona = makePersona();
      const o = opts();
      const snap = [];
      const filled = [];
      const radiosDone = new Set();
      for (const g of list) {
        for (const el of g.fields) {
          if (el.type === "radio") {
            const scope = el.form || document;
            Array.from(scope.querySelectorAll('input[type="radio"]')).filter((r) => r.name === el.name).forEach((r) => { if (!snap.some((s) => s.el === r)) snap.push(snapshot(r)); });
          } else {
            snap.push(snapshot(el));
          }
          try {
            const r = fillField(el, persona, o, profile, radiosDone);
            if (r) filled.push(r);
          } catch (e) { /* one odd field never stops the rest */ }
        }
      }
      undo = snap;
      $("#ff-undo").disabled = !snap.length;
      const forms = new Set(filled.map((f) => f.el.form).filter(Boolean)).size;
      $("#ff-status").textContent = filled.length ? `Filled ${filled.length} field${filled.length === 1 ? "" : "s"}${forms ? ` in ${forms} form${forms === 1 ? "" : "s"}` : ""}${profile ? ` from "${profile.name}"` : ` as ${persona.full}`}.` : "Nothing to fill (all fields already have values?).";
      renderResult(filled);
      showOutlines(filled.map((f) => ({ el: f.el })), { color: "#5eead4" });
      setTimeout(() => { if (state.activeTool === "form-filler") hideOutlines(); }, 1500);
      showToast(filled.length ? `Filled ${filled.length} fields` : "No empty fields to fill");
    }

    function renderResult(filled) {
      const box = $("#ff-result");
      box.innerHTML = filled.slice(0, 200).map((f, i) => `<div class="ut-item" tabindex="0" role="button" data-res="${i}" aria-label="Show ${h(f.label)} on the page"><div class="main"><span class="lbl ut-ellipsis">${h(f.label || "(unlabelled)")}</span><span class="val ut-ellipsis">${h(f.value)}</span></div></div>`).join("");
      box.onclick = box.onkeydown = (e) => {
        if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
        const row = e.target.closest("[data-res]");
        if (!row) return;
        e.preventDefault();
        const el = filled[+row.dataset.res].el;
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        setTimeout(() => showOutlines([{ el }], { color: "#5eead4" }), 350);
      };
    }

    function clear(targetGroups) {
      rescan();
      const list = targetGroups ? targetGroups.map((i) => groups[i]).filter(Boolean) : groups;
      const snap = [];
      let n = 0;
      for (const g of list) {
        for (const el of g.fields) {
          snap.push(snapshot(el));
          if (el.tagName === "SELECT") {
            if (el.multiple) Array.from(el.options).forEach((o) => { o.selected = false; });
            else el.selectedIndex = 0;
            fire(el); n++;
          } else if (el.type === "checkbox" || el.type === "radio") {
            if (el.checked) { el.checked = false; fire(el); n++; }
          } else if (el.value) {
            setValue(el, ""); n++;
          }
        }
      }
      undo = snap;
      $("#ff-undo").disabled = !snap.length;
      $("#ff-status").textContent = `Cleared ${n} field${n === 1 ? "" : "s"}.`;
      $("#ff-result").innerHTML = "";
      showToast(`Cleared ${n} fields`);
    }

    $("#ff-rescan").addEventListener("click", rescan);
    $("#ff-fill").addEventListener("click", () => fill(null));
    $("#ff-clear").addEventListener("click", () => clear(null));
    $("#ff-undo").addEventListener("click", () => {
      if (!undo) return;
      undo.forEach(restore);
      undo = null;
      $("#ff-undo").disabled = true;
      $("#ff-status").textContent = "Restored the previous values.";
      $("#ff-result").innerHTML = "";
      showToast("Undone");
    });
    $("#ff-forms").addEventListener("click", (e) => {
      const f = e.target.closest("[data-fill]"), c = e.target.closest("[data-clear]");
      if (f) fill([+f.dataset.fill]);
      if (c) clear([+c.dataset.clear]);
    });
    $("#ff-forms").addEventListener("mouseover", (e) => {
      const row = e.target.closest("[data-group]");
      const g = row && groups[+row.dataset.group];
      if (g) showOutlines(g.form ? [{ el: g.form }] : g.fields.map((el) => ({ el })), { color: "#0ea5e9" });
    });
    $("#ff-forms").addEventListener("mouseleave", () => hideOutlines());
    $("#ff-only-empty").addEventListener("change", savePrefs);
    $("#ff-checkboxes").addEventListener("change", savePrefs);

    $("#ff-profile-save").addEventListener("click", async () => {
      rescan();
      const values = {};
      for (const g of groups) {
        for (const el of g.fields) {
          const key = fieldKey(el);
          if (!key || el.type === "password") continue;
          if (el.type === "radio") { if (el.checked) values[key] = el.value; continue; }
          if (el.type === "checkbox") { values[key] = el.checked; continue; }
          if (el.value) values[key] = el.value.slice(0, 2000);
        }
      }
      if (!Object.keys(values).length) { $("#ff-status").textContent = ""; showToast("Type some values into the form first", "error"); return; }
      const name = $("#ff-profile-name").value.trim() || `${location.hostname || "Profile"} ${new Date().toLocaleDateString()}`;
      const p = { id: uid(), name: name.slice(0, 60), values, created: Date.now() };
      profiles = [p, ...profiles.filter((x) => x.name !== p.name)].slice(0, 30);
      await storageSet(PROFILES_KEY, profiles);
      $("#ff-profile-name").value = "";
      renderSources();
      $("#ff-source").value = p.id;
      showToast(`Profile "${p.name}" saved (passwords are never stored)`);
    });
    $("#ff-profile-name").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#ff-profile-save").click(); });
    $("#ff-profile-list").addEventListener("click", async (e) => {
      const use = e.target.closest("[data-use]"), del = e.target.closest("[data-del]");
      if (use) { $("#ff-source").value = use.dataset.use; fill(null); }
      if (del) {
        profiles = profiles.filter((p) => p.id !== del.dataset.del);
        await storageSet(PROFILES_KEY, profiles);
        renderSources();
        showToast("Profile deleted");
      }
    });

    renderSources();
    rescan();
    registerCleanup(() => hideOutlines());
  });
}
