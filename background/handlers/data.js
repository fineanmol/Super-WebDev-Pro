// Background handlers for the "data" tool group.
//
// Content scripts call these with sendBg("data:<actionName>", payload) from
// src/core/bg.js. Each handler receives (request, sender), where request is
// the payload object, and returns (or resolves to) a JSON-serialisable
// result; throw an Error to reject the caller's promise with its message.
// The router in background.js has already checked that the sender is one of
// our own content scripts in a real tab (sender.tab.id is set). Validate
// every field of request yourself: it comes from a page we do not control.
//
// Example:
//   export const handlers = {
//     async echo(request, sender) {
//       return { text: String(request.text || "").slice(0, 200), tabId: sender.tab.id };
//     },
//   };
export const handlers = {};
