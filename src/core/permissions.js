// Optional permissions from the content script.
//
// Content scripts cannot call chrome.permissions.request, so a tool that needs
// one of OPTIONAL_PERMISSIONS (declared in its catalog entry's `permissions`)
// asks the service worker to open permissions.html in a new tab. That page
// explains why and requests the permission on the user's click; when it is
// granted, the page tells this tab ("permission-granted") and the tool is
// started again.
//
// Typical use at the top of a tool's setup:
//
//   export async function setupCookieEditor() {
//     if (!(await requirePermissions("cookie-editor"))) return; // shows the gate
//     ...
//   }
import { sendBg } from "./bg.js";
import { getToolMeta, toolName, PERMISSION_INFO } from "./tool-catalog.js";
import { openDrawer } from "../ui/drawer.js";
import { escapeHTML } from "../utils.js";
import { state } from "../state.js";

// True when every permission in `permissions` is granted.
export async function hasPermissions(permissions) {
  try {
    return (await sendBg("hasPermission", { permissions })) === true;
  } catch (e) {
    return false;
  }
}

// Opens the permissions page for `toolId` (next to the current tab).
export function requestPermissions(toolId, permissions = null) {
  const meta = getToolMeta(toolId);
  const perms = permissions || (meta ? meta.permissions : []);
  return sendBg("openPermissionPage", { tool: toolId, permissions: perms });
}

// Resolves true when the tool's catalog permissions are granted. Otherwise
// renders the standard "Allow access" panel in the drawer and resolves false.
export async function requirePermissions(toolId) {
  const meta = getToolMeta(toolId);
  const perms = meta ? meta.permissions : [];
  if (!perms.length) return true;
  if (await hasPermissions(perms)) return true;
  if (state.activeTool !== toolId) return false; // user moved on meanwhile
  renderPermissionGate(toolId, perms);
  return false;
}

export function renderPermissionGate(toolId, perms) {
  const name = toolName(toolId);
  const items = perms.map((p) => {
    const info = PERMISSION_INFO[p] || { label: p, why: "" };
    return `<li><strong>${escapeHTML(info.label)}</strong>: ${escapeHTML(info.why)}</li>`;
  }).join("");
  openDrawer(name, "Permission needed", `
    <div class="audit-card perm-gate">
      <div class="audit-card-title">${escapeHTML(name)} needs your OK</div>
      <div class="audit-card-desc">Inspectr asks for this only now, when you open this tool. Nothing leaves your browser.</div>
      <ul class="perm-gate-list">${items}</ul>
      <button type="button" class="action-btn perm-gate-btn" id="perm-gate-allow">Allow access…</button>
      <div class="audit-card-desc perm-gate-note" id="perm-gate-note" role="status"></div>
    </div>
  `, (slot) => {
    const btn = slot.querySelector("#perm-gate-allow");
    const note = slot.querySelector("#perm-gate-note");
    btn.addEventListener("click", () => {
      requestPermissions(toolId, perms).then(() => {
        note.textContent = "A new tab explains the permission. Allow it there and the tool starts here.";
      }).catch((e) => {
        note.textContent = `Couldn't open the permission page: ${e.message}`;
      });
    });
  });
}
