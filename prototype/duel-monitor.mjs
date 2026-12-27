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
} = {}) {
  let state = createDuelState();
  let lastDomEvent = null;
  let latestReduction = null;
  let latestReadiness = buildDuelStateReadinessReport(state);
  let stopped = false;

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

  const acceptDomEvent = event => {
    if (stopped) return null;
    lastDomEvent = event;
    state = applyDomSnapshot(state, event.after, event.observedAt ?? now());
    let correlation = null;
    if (latestReduction && cardCodeResolver) {
      correlation = correlateDomWithEventLog(
        event,
        latestReduction.state.zoneMovements,
        cardCodeResolver,
      );
      state = appendCorrelationEvidence(state, correlation);
    }
    latestReadiness = buildDuelStateReadinessReport(state);
    return publish("dom", { domEvent: event, correlation });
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
  state = applyDomSnapshot(state, observer.snapshot(), now());
  latestReadiness = buildDuelStateReadinessReport(state);

  function ingestEventLog(text) {
    if (stopped) throw new Error("Duel monitor is stopped");
    latestReduction = reduceEventLog(text);
    state = appendEventEvidence(state, latestReduction);
    let correlation = null;
    if (lastDomEvent && cardCodeResolver) {
      correlation = correlateDomWithEventLog(
        lastDomEvent,
        latestReduction.state.zoneMovements,
        cardCodeResolver,
      );
      state = appendCorrelationEvidence(state, correlation);
    }
    latestReadiness = buildDuelStateReadinessReport(state);
    return publish("event_log", { correlation });
  }

  function refresh() {
    if (stopped) throw new Error("Duel monitor is stopped");
    state = applyDomSnapshot(state, observer.snapshot(), now());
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
