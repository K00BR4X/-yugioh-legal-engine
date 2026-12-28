import { parseEventLog } from "./event-log-parser.mjs";
import { reduceEventLog } from "./event-state-reducer.mjs";

/**
 * Analyze one exported YGO Capture JSON document without changing its raw
 * evidence. Individual DOM log entries retain their observation timestamp
 * and capture certainty; the existing reducer supplies conservative semantics.
 */
export function analyzeDuelCapture(capture) {
  if (!capture || typeof capture !== "object" || !Array.isArray(capture.logLines)) {
    throw new TypeError("Capture must be an object with a logLines array");
  }

  const logLines = capture.logLines.filter(item =>
    item && item.sourceId === "game-log-entry" && typeof item.text === "string" && item.text.trim()
  );

  const events = logLines.map((item, index) => {
    const parsed = parseEventLog(item.text)[0];
    return {
      ...parsed,
      index,
      observedAt: item.observedAt ?? null,
      captureCertainty: item.certainty ?? "unspecified",
      sourceId: item.sourceId,
    };
  });

  const reduction = reduceEventLog(events.map(event => event.raw).join("\n"));
  const consecutiveRepeats = [];
  for (let i = 1; i < events.length; i++) {
    if (events[i].raw === events[i - 1].raw) {
      consecutiveRepeats.push({ firstIndex: i - 1, repeatedIndex: i, raw: events[i].raw });
    }
  }

  const snapshotCount = Array.isArray(capture.snapshots) ? capture.snapshots.length : 0;
  const transitionCount = Array.isArray(capture.transitions) ? capture.transitions.length : 0;
  const observedLogTimes = events.map(event => event.observedAt).filter(Boolean);

  return {
    schema: "ygo-duel-capture-analysis-v1",
    capture: {
      startedAt: capture.startedAt ?? null,
      updatedAt: capture.updatedAt ?? null,
      page: capture.page ?? null,
      snapshotCount,
      transitionCount,
      capturedLogEntryCount: events.length,
      firstObservedLogAt: observedLogTimes[0] ?? null,
      lastObservedLogAt: observedLogTimes.at(-1) ?? null,
    },
    events,
    state: reduction.state,
    metrics: {
      ...reduction.metrics,
      consecutiveIdenticalTextPairs: consecutiveRepeats.length,
      consecutiveRepeats,
      snapshots: snapshotCount,
      boardTransitions: transitionCount,
    },
    diagnostics: Array.isArray(capture.diagnostics) ? capture.diagnostics : [],
  };
}
