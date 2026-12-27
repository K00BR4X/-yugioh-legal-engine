import { OCG_DUEL_STATUS, normalizeOcgcoreBatch } from "./ocgcore-protocol.mjs";
import { encodeOcgcoreSelectionResponse } from "./ocgcore-response-encoder.mjs";

/**
 * Lifecycle guard around a native/WASM bridge implementing the documented
 * OCGCore C API. This is not itself a native bridge or a duel simulator.
 */
export function createOcgcoreSessionAdapter(bridge) {
  const required = ["addCard", "start", "process", "respond", "destroy"];
  for (const method of required) {
    if (typeof bridge?.[method] !== "function") {
      throw new TypeError(`OCGCore bridge must implement ${method}()`);
    }
  }
  let lifecycle = "created";
  let lastBatch = null;
  let inCall = false;

  function invoke(action, fn) {
    if (inCall) throw new Error("Concurrent or re-entrant OCGCore calls are not allowed");
    inCall = true;
    try { return fn(); } finally { inCall = false; }
  }

  return Object.freeze({
    get lifecycle() { return lifecycle; },
    get lastBatch() { return lastBatch; },

    addCard(card) {
      if (lifecycle !== "created") throw new Error("Cards can only be added before the duel starts");
      return invoke("addCard", () => bridge.addCard(card));
    },

    start() {
      if (lifecycle !== "created") throw new Error("Duel can only be started once");
      const result = invoke("start", () => bridge.start());
      lifecycle = "running";
      return result;
    },

    process() {
      if (lifecycle !== "running" && lifecycle !== "awaiting_response") {
        throw new Error("Duel must be running before process()");
      }
      if (lifecycle === "awaiting_response") {
        throw new Error("A response is required before processing can continue");
      }
      const raw = invoke("process", () => bridge.process());
      const batch = normalizeOcgcoreBatch(raw);
      lastBatch = batch;
      if (raw.status === OCG_DUEL_STATUS.END) lifecycle = "ended";
      else if (raw.status === OCG_DUEL_STATUS.AWAITING) lifecycle = "awaiting_response";
      return batch;
    },

    respond(response) {
      if (lifecycle !== "awaiting_response") throw new Error("A response is accepted only while the core is awaiting one");
      if (!(response instanceof Uint8Array) && !ArrayBuffer.isView(response) && !(response instanceof ArrayBuffer)) {
        throw new TypeError("Response must be binary data");
      }
      const bytes = response instanceof ArrayBuffer
        ? new Uint8Array(response.slice(0))
        : new Uint8Array(response.buffer, response.byteOffset, response.byteLength).slice();
      const result = invoke("respond", () => bridge.respond(bytes));
      lifecycle = "running";
      return result;
    },

    respondToPrompt(request, choice) {
      if (lifecycle !== "awaiting_response") throw new Error("A prompt response is accepted only while the core is awaiting one");
      if (!lastBatch || !lastBatch.selectionRequests.includes(request)) {
        throw new Error("Prompt does not belong to the current awaiting batch");
      }
      if (typeof bridge.respondToPrompt === "function") {
        const result = invoke("respondToPrompt", () => bridge.respondToPrompt(request, choice));
        lifecycle = "running";
        return result;
      }
      const response = encodeOcgcoreSelectionResponse(request, choice);
      return this.respond(response);
    },

    queryField() {
      if (lifecycle === "created" || lifecycle === "destroyed") throw new Error("Field query is unavailable in this lifecycle state");
      if (typeof bridge.queryField !== "function") throw new Error("Bridge does not implement queryField()");
      return invoke("queryField", () => bridge.queryField());
    },

    destroy() {
      if (lifecycle === "destroyed") return;
      invoke("destroy", () => bridge.destroy());
      lifecycle = "destroyed";
      lastBatch = null;
    },
  });
}
