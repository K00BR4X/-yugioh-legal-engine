import { observeDuelingNexus } from "./live-dom-observer.mjs";
import { createDuelState, applyDomSnapshot, appendEventEvidence, appendCorrelationEvidence } from "./duel-state-accumulator.mjs";
import { reduceEventLog } from "./event-state-reducer.mjs";
import { correlateDomWithEventLog } from "./dom-event-correlator.mjs";
import { buildDuelStateReadinessReport } from "./duel-state-readiness.mjs";

/**
 * Compose the passive DOM observer, canonical accumulator, Event Log evidence,
 * optional identity resolver, and readiness diagnostics into one live monitor.
 *
 * This monitor observes rendered/public UI only. It does not inspect hidden
 * application state, infer battle position from CSS, or certify legal actions.
 */
export function createDuelMonitor({
  documentRef = globalThis.document,
  observerFactory = observeDuelingNexus,
  cardCodeResolver = null,
  onUpdate = () => {},
  now = () => new Date().toISOString(),
  maxDomEvents = 500,
} = {}) {
  let state = createDuelState();
  let lastSnapshot = null;
  const domEventHistory = [];
  let latestReduction = null;
  let latestReadiness = buildDuelStateReadinessReport(state);
  let stopped = false;
  if (!Number.isInteger(maxDomEvents) || maxDomEvents < 1) {
    throw new RangeError("maxDomEvents must be a positive integer");
  }

  const publish = (kind, details = {}) => {
    const update = {
      kind,
      observedAt: now(),
      state,
      readiness: latestReadiness,
      eventLog: latestReduction?.state ?? null,
      ...details,
    };
    onUpdate(update);
    return update;
  };

  const correlatePendingEvents = () => {
    if (!latestReduction || !cardCodeResolver) return [];
    const results = [];
    for (const event of domEventHistory) {
      const result = correlateDomWithEventLog(
        event,
        latestReduction.state.zoneMovements,
        cardCodeResolver,
      );
      state = appendCorrelationEvidence(state, result);
      results.push(result);
    }
    return results;
  };

  const acceptDomEvent = event => {
    if (stopped) return null;
    lastSnapshot = event.after;
    domEventHistory.push(event);
    if (domEventHistory.length > maxDomEvents) domEventHistory.splice(0, domEventHistory.length - maxDomEvents);
    state = applyDomSnapshot(state, event.after, event.observedAt ?? now());
    const correlations = correlatePendingEvents();
    latestReadiness = buildDuelStateReadinessReport(state);
    return publish("dom", { domEvent: event, correlations });
  };

  // Observer's initial snapshot is applied immediately; subsequent snapshots
  // arrive as debounced transitions.
  const observer = observerFactory({
    documentRef,
    onChange: acceptDomEvent,
    now,
  });
  if (!observer || typeof observer.snapshot !== "function" ||
      typeof observer.disconnect !== "function") {
    throw new TypeError("observerFactory must return snapshot() and disconnect()");
  }
  lastSnapshot = observer.snapshot();
  state = applyDomSnapshot(state, lastSnapshot, now());
  latestReadiness = buildDuelStateReadinessReport(state);

  function ingestEventLog(text) {
    if (stopped) throw new Error("Duel monitor is stopped");
    latestReduction = reduceEventLog(text);
    state = appendEventEvidence(state, latestReduction);
    const correlations = correlatePendingEvents();
    latestReadiness = buildDuelStateReadinessReport(state);
    return publish("event_log", { correlations });
  }

  function refresh() {
    if (stopped) throw new Error("Duel monitor is stopped");
    const snapshot = observer.snapshot();
    if (JSON.stringify(snapshot) !== JSON.stringify(lastSnapshot)) {
      state = applyDomSnapshot(state, snapshot, now());
      lastSnapshot = snapshot;
    }
    latestReadiness = buildDuelStateReadinessReport(state);
    return publish("refresh");
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    observer.disconnect();
  }

  return {
    getState: () => state,
    getReadiness: () => latestReadiness,
    ingestEventLog,
    refresh,
    stop,
    get stopped() { return stopped; },
  };
}
