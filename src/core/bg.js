// Content-side helper for talking to the service worker.
//
//   import { sendBg } from "../core/bg.js";
//   const result = await sendBg("dev:listCookies", { url: location.href });
//
// action is either a core action ("hasPermission", "openPermissionPage",
// "ping") or "<group>:<name>", routed to background/handlers/<group>.js.
// Resolves with the handler's return value; rejects with an Error carrying
// the handler's message (or "Unknown action ...", or a runtime error when the
// extension was reloaded under the page).
export function sendBg(action, payload = {}) {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage({ action, payload }, (res) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) { reject(new Error(lastError.message || "Background unavailable")); return; }
        if (!res || typeof res !== "object") { reject(new Error(`No response for ${action}`)); return; }
        if (res.ok === false) { reject(new Error(res.error || `${action} failed`)); return; }
        resolve(res.result);
      });
    } catch (e) {
      // "Extension context invalidated" after an update/reload.
      reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
}
