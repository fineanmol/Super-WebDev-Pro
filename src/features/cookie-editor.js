// Cookie Editor: list, search, edit, add, duplicate and delete the current
// site's cookies with every attribute (domain, path, expiry, SameSite, Secure,
// HttpOnly, host-only), export them as JSON and import them back. JWT values
// are decoded in place. Needs the optional "cookies" permission; without it
// the standard "Allow access" panel is shown.
//
// HttpOnly values are hidden until you choose to show them (HttpOnly cookies
// are exactly the ones page scripts must not see; the HUD's closed shadow
// root already keeps the page out, this is defence in depth). Changes only
// run from real user clicks.
import { state } from "../state.js";
import { openDrawer } from "../ui/drawer.js";
import { toolName } from "../core/tool-catalog.js";
import { sendBg } from "../core/bg.js";
import { requirePermissions } from "../core/permissions.js";
import {
  DEV_CSS, el, copy, downloadText, pickTextFile, fmtBytes, byteLength, widenDrawer, isolateKeys,
  parseJSON, renderJsonTree, runGuard, toast,
} from "./dev/ui.js";

const ID = "cookie-editor";
const SAMESITE_LABEL = { no_restriction: "None", lax: "Lax", strict: "Strict", unspecified: "Default" };

function relTime(sec) {
  const ms = sec * 1000 - Date.now();
  const abs = Math.abs(ms);
  const units = [["year", 31536e6], ["month", 2592e6], ["day", 864e5], ["hour", 36e5], ["minute", 6e4]];
  for (const [u, n] of units) {
    if (abs >= n) {
      const v = Math.round(abs / n);
      return ms >= 0 ? `in ${v} ${u}${v === 1 ? "" : "s"}` : `${v} ${u}${v === 1 ? "" : "s"} ago`;
    }
  }
  return ms >= 0 ? "in under a minute" : "just now";
}

// datetime-local value <-> epoch seconds (local time).
function toLocalInput(sec) {
  const d = new Date(sec * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v) => { const t = new Date(v).getTime(); return Number.isFinite(t) ? Math.round(t / 1000) : null; };

function b64urlDecode(s) {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(pad);
  try { return decodeURIComponent(Array.from(bin, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`).join("")); } catch (e) { return bin; }
}

function decodeJwt(value) {
  const v = String(value || "").replace(/^Bearer\s+/i, "");
  if (!/^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/.test(v)) return null;
  try {
    const [h, p] = v.split(".");
    const header = JSON.parse(b64urlDecode(h));
    const payload = JSON.parse(b64urlDecode(p));
    if (!header || typeof header !== "object" || !header.alg) return null;
    return { header, payload };
  } catch (e) {
    return null;
  }
}

function urlDecoded(v) {
  if (!/%[0-9A-Fa-f]{2}/.test(v)) return null;
  try { const d = decodeURIComponent(v); return d !== v ? d : null; } catch (e) { return null; }
}

export async function setupCookieEditor() {
  if (!(await requirePermissions(ID))) return;
  if (state.activeTool !== ID) return; // the user moved on while we checked
  const alive = runGuard(ID);
  let data = null; // { host, protocol, cookies }
  let query = "";
  let showHttpOnly = false;
  let openId = null;

  const idOf = (c) => `${c.name}\u0001${c.domain}\u0001${c.path}`;
  const trusted = (e) => !e || e.isTrusted !== false;

  openDrawer(toolName(ID), location.host, `${DEV_CSS}<div class="dv" id="ce-root"><div class="dv-muted">Reading cookies…</div></div>`, (slot) => {
    widenDrawer(470);
    isolateKeys(slot);
    load(slot.querySelector("#ce-root"));
  });

  async function load(root) {
    try {
      data = await sendBg("dev:cookiesList", {});
    } catch (e) {
      if (!alive()) return;
      root.textContent = "";
      root.append(el("div", { class: "dv-empty", id: "ce-error", text: `Couldn't read cookies: ${e.message}` }));
      return;
    }
    if (!alive()) return;
    render(root);
  }

  function render(root) {
    root.textContent = "";
    const search = el("input", { type: "search", class: "dv-input dv-grow", id: "ce-search", placeholder: "Search names, values, domains", "aria-label": "Search cookies", value: query });
    const list = el("div", { class: "dv-list", id: "ce-list" });
    const summary = el("div", { class: "dv-muted", id: "ce-summary" });
    const reveal = el("input", { type: "checkbox", id: "ce-reveal", checked: showHttpOnly });
    reveal.addEventListener("change", () => { showHttpOnly = reveal.checked; draw(); });
    search.addEventListener("input", () => { query = search.value; draw(); });

    root.append(
      el("div", { class: "dv-row nowrap" }, search,
        el("button", { type: "button", class: "dv-btn small", id: "ce-refresh", text: "Refresh", title: "Reload the cookie list", onclick: () => load(root) }),
        el("button", { type: "button", class: "dv-btn small primary", id: "ce-add", text: "+ Add", onclick: (e) => { if (trusted(e)) openNew(); } })),
      el("div", { class: "dv-row" },
        el("label", { class: "dv-check" }, reveal, "Show HttpOnly values"),
        el("span", { class: "dv-grow" }),
        el("button", { type: "button", class: "dv-btn small", id: "ce-export", text: "Export", title: "Save as JSON", onclick: exportJson }),
        el("button", { type: "button", class: "dv-btn small", id: "ce-copy-all", text: "Copy JSON", onclick: () => copy(JSON.stringify(data.cookies, null, 2), "Cookies copied as JSON") }),
        el("button", { type: "button", class: "dv-btn small", id: "ce-import", text: "Import", onclick: (e) => { if (trusted(e)) importJson(root); } }),
        deleteAllButton(root)),
      summary,
      list);

    function draw() {
      const q = query.trim().toLowerCase();
      const all = data.cookies;
      const shown = q ? all.filter((c) => `${c.name}\n${c.value}\n${c.domain}\n${c.path}`.toLowerCase().includes(q)) : all;
      summary.textContent = `${all.length} cookie${all.length === 1 ? "" : "s"} for ${data.host} · ${fmtBytes(all.reduce((a, c) => a + byteLength(c.name) + byteLength(c.value), 0))}${q ? ` · ${shown.length} match` : ""}`;
      list.textContent = "";
      if (!all.length) {
        list.append(el("div", { class: "dv-empty", id: "ce-empty", text: `No cookies for ${data.host} yet. Use + Add to create one.` }));
        return;
      }
      if (!shown.length) {
        list.append(el("div", { class: "dv-empty", text: `No cookies match “${query.trim()}”.` }));
        return;
      }
      for (const c of shown) list.append(item(c));
    }

    function badges(c) {
      const out = [];
      if (c.secure) out.push(el("span", { class: "dv-badge ok", text: "Secure" }));
      if (c.httpOnly) out.push(el("span", { class: "dv-badge info", text: "HttpOnly" }));
      if (c.sameSite && c.sameSite !== "unspecified") out.push(el("span", { class: `dv-badge${c.sameSite === "no_restriction" ? " warn" : ""}`, text: `SameSite=${SAMESITE_LABEL[c.sameSite]}` }));
      if (c.partitioned) out.push(el("span", { class: "dv-badge", text: "Partitioned" }));
      out.push(c.session ? el("span", { class: "dv-badge", text: "Session" }) : el("span", { class: `dv-badge${c.expirationDate * 1000 < Date.now() + 864e5 ? " warn" : ""}`, title: new Date(c.expirationDate * 1000).toString(), text: `Expires ${relTime(c.expirationDate)}` }));
      if (decodeJwt(c.value)) out.push(el("span", { class: "dv-badge teal", text: "JWT" }));
      return out;
    }

    function item(c) {
      const id = idOf(c);
      const masked = c.httpOnly && !showHttpOnly;
      const box = el("div", { class: "dv-item ce-item", "data-name": c.name });
      const head = el("button", { type: "button", class: "dv-item-head", "aria-expanded": "false" },
        el("span", { class: "dv-key", text: c.name || "(no name)" }),
        el("span", { class: "dv-val", text: masked ? "•••••• (HttpOnly)" : (c.value || "(empty)") }));
      const meta = el("div", { class: "dv-row", style: "padding:0 9px 7px;gap:4px" },
        el("span", { class: "dv-muted dv-mono", text: `${c.hostOnly ? c.domain : c.domain.startsWith(".") ? c.domain : "." + c.domain}${c.path}` }), ...badges(c));
      box.append(head, meta);
      let body = null;
      const toggle = () => {
        if (body) { body.remove(); body = null; box.classList.remove("open"); head.setAttribute("aria-expanded", "false"); openId = null; return; }
        openId = id;
        box.classList.add("open");
        head.setAttribute("aria-expanded", "true");
        body = editor(c, false);
        box.append(body);
      };
      head.addEventListener("click", toggle);
      if (openId === id) toggle();
      return box;
    }

    function editor(c, isNew) {
      const f = {
        name: el("input", { class: "dv-input", value: c.name, "aria-label": "Name", "data-f": "name" }),
        value: el("textarea", { class: "dv-textarea", rows: "3", "aria-label": "Value", "data-f": "value", style: "min-height:60px;white-space:pre-wrap;word-break:break-all" }),
        hostOnly: el("input", { type: "checkbox", checked: c.hostOnly !== false, "data-f": "hostOnly" }),
        domain: el("input", { class: "dv-input", value: String(c.domain || data.host).replace(/^\./, ""), "aria-label": "Domain", "data-f": "domain" }),
        path: el("input", { class: "dv-input", value: c.path || "/", "aria-label": "Path", "data-f": "path" }),
        session: el("input", { type: "checkbox", checked: !!c.session, "data-f": "session" }),
        expires: el("input", { class: "dv-input", type: "datetime-local", "aria-label": "Expires", "data-f": "expires", value: toLocalInput(c.expirationDate || Date.now() / 1000 + 86400 * 30) }),
        sameSite: el("select", { class: "dv-select", "aria-label": "SameSite", "data-f": "sameSite" },
          el("option", { value: "unspecified", text: "Default (Lax)" }), el("option", { value: "lax", text: "Lax" }), el("option", { value: "strict", text: "Strict" }), el("option", { value: "no_restriction", text: "None (needs Secure)" })),
        secure: el("input", { type: "checkbox", checked: !!c.secure, "data-f": "secure" }),
        httpOnly: el("input", { type: "checkbox", checked: !!c.httpOnly, "data-f": "httpOnly" }),
      };
      f.value.value = c.value || "";
      const wasMasked = !isNew && c.httpOnly && !showHttpOnly;
      f.sameSite.value = c.sameSite || "unspecified";
      const syncDisabled = () => {
        f.domain.disabled = f.hostOnly.checked;
        f.expires.disabled = f.session.checked;
        if (f.sameSite.value === "no_restriction") f.secure.checked = true;
      };
      f.hostOnly.addEventListener("change", syncDisabled);
      f.session.addEventListener("change", syncDisabled);
      f.sameSite.addEventListener("change", syncDisabled);
      syncDisabled();
      const status = el("div", { class: "dv-status", role: "status" });
      const extra = el("div", {});
      const showDecoded = () => {
        extra.textContent = "";
        const jwt = decodeJwt(f.value.value);
        if (jwt) {
          const t = el("div");
          extra.append(el("div", { class: "dv-label", text: "Decoded JWT (not verified)" }), t);
          renderJsonTree(t, jwt, { expandDepth: 2, rootLabel: "jwt" });
          if (jwt.payload && typeof jwt.payload.exp === "number") extra.append(el("div", { class: "dv-muted", text: `Token ${jwt.payload.exp * 1000 < Date.now() ? "expired" : "expires"} ${relTime(jwt.payload.exp)}.` }));
          return;
        }
        const dec = urlDecoded(f.value.value);
        if (dec) extra.append(el("div", { class: "dv-label", text: "URL-decoded" }), el("pre", { class: "dv-pre", text: dec }));
      };
      f.value.addEventListener("input", showDecoded);
      if (!wasMasked) showDecoded();
      else { f.value.value = ""; f.value.placeholder = "HttpOnly value hidden. Tick “Show HttpOnly values” to edit it, or type a new value."; }

      const collect = () => ({
        name: f.name.value,
        value: wasMasked && !f.value.value ? c.value : f.value.value,
        hostOnly: f.hostOnly.checked,
        domain: f.hostOnly.checked ? data.host : f.domain.value.trim(),
        path: f.path.value.trim() || "/",
        session: f.session.checked,
        expirationDate: f.session.checked ? null : fromLocalInput(f.expires.value),
        sameSite: f.sameSite.value,
        secure: f.secure.checked,
        httpOnly: f.httpOnly.checked,
      });

      const save = async (e) => {
        if (!trusted(e)) return;
        const next = collect();
        if (!next.session && !next.expirationDate) { status.className = "dv-status err"; status.textContent = "Pick an expiry date or tick “Session cookie”."; return; }
        try {
          const saved = await sendBg("dev:cookieSet", { cookie: next, original: isNew ? null : { name: c.name, domain: c.domain, path: c.path, secure: c.secure, storeId: c.storeId } });
          if (!alive()) return;
          openId = idOf(saved);
          toast(isNew ? `Added cookie “${saved.name.slice(0, 40)}”` : `Saved cookie “${saved.name.slice(0, 40)}”`);
          if (next.expirationDate && next.expirationDate * 1000 < Date.now()) toast("Saved with a past expiry date, so Chrome deleted it");
          await load(root);
        } catch (err) {
          if (!alive()) return;
          status.className = "dv-status err";
          status.textContent = err.message;
        }
      };
      const remove = async (e) => {
        if (!trusted(e)) return;
        try {
          await sendBg("dev:cookiesRemove", { cookies: [c] });
          if (!alive()) return;
          openId = null;
          toast(`Deleted cookie “${c.name.slice(0, 40)}”`);
          await load(root);
        } catch (err) {
          status.className = "dv-status err";
          status.textContent = err.message;
        }
      };
      for (const inp of [f.name, f.domain, f.path, f.expires]) inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); save(e); } });
      f.value.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(e); } });

      const row = (label, input) => el("label", { class: "dv-field" }, el("span", { class: "dv-label", text: label }), input);
      const grid2 = (...kids) => el("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:8px" }, ...kids);
      return el("div", { class: "dv-item-body ce-editor" },
        row("Name", f.name),
        row("Value", f.value),
        extra,
        grid2(
          el("div", { class: "dv-field" }, el("span", { class: "dv-label", text: "Domain" }), f.domain, el("label", { class: "dv-check" }, f.hostOnly, "Host-only (this host exactly)")),
          row("Path", f.path)),
        grid2(
          el("div", { class: "dv-field" }, el("span", { class: "dv-label", text: "Expires" }), f.expires, el("label", { class: "dv-check" }, f.session, "Session cookie")),
          row("SameSite", f.sameSite)),
        el("div", { class: "dv-row", style: "gap:14px" }, el("label", { class: "dv-check" }, f.secure, "Secure"), el("label", { class: "dv-check" }, f.httpOnly, "HttpOnly")),
        status,
        el("div", { class: "dv-row" },
          el("button", { type: "button", class: "dv-btn small primary", "data-act": "save", text: isNew ? "Add cookie" : "Save", title: "Enter", onclick: save }),
          isNew ? el("button", { type: "button", class: "dv-btn small", text: "Cancel", onclick: () => { root.querySelector("#ce-new")?.remove(); } }) : el("button", { type: "button", class: "dv-btn small danger", "data-act": "delete", text: "Delete", onclick: remove }),
          isNew ? null : el("button", { type: "button", class: "dv-btn small", "data-act": "duplicate", text: "Duplicate", onclick: () => openNew({ ...c, name: `${c.name}_copy` }) }),
          isNew ? null : el("button", { type: "button", class: "dv-btn small", text: "Copy name=value", onclick: () => copy(`${c.name}=${c.value}`, "Cookie copied") })));
    }

    function openNew(template = null) {
      root.querySelector("#ce-new")?.remove();
      const c = template || { name: "", value: "", domain: data.host, path: "/", hostOnly: true, session: false, sameSite: "lax", secure: data.protocol === "https:", httpOnly: false };
      const box = el("div", { class: "dv-card", id: "ce-new" }, el("div", { class: "dv-label", text: template ? "Duplicate cookie" : "New cookie" }), editor(c, true));
      list.before(box);
      box.querySelector('[data-f="name"]').focus();
    }

    function exportJson() {
      const host = data.host.replace(/[^\w.-]+/g, "_");
      downloadText(`cookies-${host}.json`, JSON.stringify(data.cookies, null, 2));
    }

    draw();
  }

  async function importJson(root) {
    const text = await pickTextFile();
    if (text == null || !alive()) return;
    const p = parseJSON(text);
    const arr = p.ok ? (Array.isArray(p.value) ? p.value : p.value && Array.isArray(p.value.cookies) ? p.value.cookies : null) : null;
    if (!arr) { toast("Import needs a JSON array of cookies", "error"); return; }
    try {
      const r = await sendBg("dev:cookiesImport", { cookies: arr });
      if (!alive()) return;
      toast(`Imported ${r.imported} of ${arr.length} cookie${arr.length === 1 ? "" : "s"}`, r.errors.length ? "error" : "ok");
      await load(root);
      if (r.errors.length) {
        root.prepend(el("div", { class: "dv-status warn", id: "ce-import-errors", text: `Skipped:\n${r.errors.join("\n")}` }));
      }
    } catch (e) {
      toast(`Import failed: ${e.message}`, "error");
    }
  }

  function deleteAllButton(root) {
    let armed = 0;
    const b = el("button", { type: "button", class: "dv-btn small danger", id: "ce-delete-all", text: "Delete all" });
    b.addEventListener("click", async (e) => {
      if (!trusted(e)) return;
      const visible = query.trim() ? data.cookies.filter((c) => `${c.name}\n${c.value}\n${c.domain}\n${c.path}`.toLowerCase().includes(query.trim().toLowerCase())) : data.cookies;
      if (!visible.length) { toast("No cookies to delete"); return; }
      if (!armed) {
        b.textContent = query.trim() ? `Delete ${visible.length} shown?` : `Delete all ${visible.length}?`;
        armed = setTimeout(() => { armed = 0; b.textContent = "Delete all"; }, 3000);
        return;
      }
      clearTimeout(armed);
      armed = 0;
      try {
        const r = await sendBg("dev:cookiesRemove", { cookies: visible });
        if (!alive()) return;
        toast(`Deleted ${r.removed} cookie${r.removed === 1 ? "" : "s"}`);
        await load(root);
      } catch (err) {
        toast(err.message, "error");
      }
    });
    return b;
  }
}
