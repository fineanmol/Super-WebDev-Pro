import { state } from '../state.js';

let toastTimer = null;

// Shows a transient status message. Never creates the HUD: a toast fired
// after the HUD was turned off (or on a document without a HUD) is dropped.
// kind: "ok" (default), "off" (a tool was turned off) or "error".
export function showToast(msg, kind = "ok") {
  if (!state.hostEl || !state.shadowRoot || !state.toastEl) return;
  const txt = state.shadowRoot.getElementById("toast-text-slot");
  if (!txt) return;
  txt.textContent = msg;
  state.toastEl.dataset.kind = kind === "off" || kind === "error" ? kind : "ok";
  state.toastEl.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastTimer = null;
    if (state.toastEl) state.toastEl.classList.remove("visible");
  }, 2500);
}

export function clearToastTimer() {
  clearTimeout(toastTimer);
  toastTimer = null;
}
