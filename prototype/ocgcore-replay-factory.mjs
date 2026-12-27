import { createOcgcoreSessionAdapter } from "./ocgcore-session-adapter.mjs";

function promptSignature(request) {
  return JSON.stringify({ opcode: request.opcode, name: request.name, prompt: request.prompt });
}

function validateLimits({ maxProcessCallsPerPrompt, maxReplaySteps }) {
  for (const [name, value] of Object.entries({ maxProcessCallsPerPrompt, maxReplaySteps })) {
    if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive integer`);
  }
}

/**
 * Build a real replay factory for exploreOcgcoreDecisionTree().
 *
 * createBridge() must return a NEW native/WASM bridge for every branch.
 * configure(session) adds the exact initial cards/settings and starts the
 * duel. The factory then replays each recorded prompt response, checking
 * that every prompt matches the one seen on the original branch.
 */
export function createOcgcoreReplayFactory({
  createBridge,
  configure,
  maxProcessCallsPerPrompt = 100,
  maxReplaySteps = 1000,
} = {}) {
  if (typeof createBridge !== "function") throw new TypeError("createBridge() factory is required");
  if (typeof configure !== "function") throw new TypeError("configure(session) callback is required");
  validateLimits({ maxProcessCallsPerPrompt, maxReplaySteps });

  return async function createSessionAtPath(path = []) {
    if (!Array.isArray(path)) throw new TypeError("Replay path must be an array");
    if (path.length > maxReplaySteps) {
      throw new Error(`Replay path length ${path.length} exceeds maxReplaySteps ${maxReplaySteps}`);
    }
    const session = createOcgcoreSessionAdapter(await createBridge());
    let configured = false;
    try {
      await configure(session);
      configured = true;
      if (session.lifecycle !== "running") throw new Error("configure() must start the duel");

      for (let stepIndex = 0; stepIndex < path.length; stepIndex++) {
        const step = path[stepIndex];
        if (!step?.request || !step.choice) throw new TypeError(`Malformed replay step at index ${stepIndex}`);
        let batch = null;
        for (let call = 0; call < maxProcessCallsPerPrompt; call++) {
          batch = await session.process();
          if (batch.status !== "continuing") break;
        }
        if (!batch || batch.status === "continuing") {
          throw new Error(`Replay exceeded process-call budget before path step ${stepIndex}`);
        }
        if (batch.status === "ended") throw new Error(`Duel ended before replay path step ${stepIndex}`);
        if (batch.status !== "awaiting_response") throw new Error(`Unexpected core status at replay path step ${stepIndex}`);
        if (batch.selectionRequests.length !== 1 || !batch.selectionRequests[0].decoded) {
          throw new Error(`Replay reached an opaque or non-unique prompt at path step ${stepIndex}`);
        }
        const currentRequest = batch.selectionRequests[0];
        if (promptSignature(currentRequest) !== promptSignature(step.request)) {
          throw new Error(`Prompt mismatch at replay path step ${stepIndex}; duel setup, seed, core, scripts or prior responses differ`);
        }
        session.respondToPrompt(currentRequest, step.choice);
      }

      return session;
    } catch (error) {
      try { await session.destroy(); } catch {}
      throw error;
    }
  };
}
