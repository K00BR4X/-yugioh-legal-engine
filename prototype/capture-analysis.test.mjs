import test from "node:test";
import assert from "node:assert/strict";
import { analyzeDuelCapture } from "./capture-analysis.mjs";

test("analyzes individual captured log entries and preserves timestamps", () => {
  const result = analyzeDuelCapture({
    startedAt: "2026-12-28T00:00:00.000Z",
    snapshots: [{}, {}],
    transitions: [{}],
    logLines: [
      { sourceId: "other", text: "ignore me" },
      { sourceId: "game-log-entry", text: "Turn 2: [K0BR4X]", observedAt: "2026-12-28T00:01:00.000Z", certainty: "initial_visible_log_entry" },
      { sourceId: "game-log-entry", text: "Main Phase 1", observedAt: "2026-12-28T00:01:01.000Z", certainty: "incremental_dom_event_entry" },
      { sourceId: "game-log-entry", text: "[K0BR4X]: Kozmo Dark Planet was Summoned from the Hand", observedAt: "2026-12-28T00:01:02.000Z", certainty: "incremental_dom_event_entry" }
    ]
  });

  assert.equal(result.capture.capturedLogEntryCount, 3);
  assert.equal(result.events[0].turn, 2);
  assert.equal(result.events[1].phase, "Main Phase 1");
  assert.equal(result.events[2].captureCertainty, "incremental_dom_event_entry");
  assert.equal(result.events[2].observedAt, "2026-12-28T00:01:02.000Z");
  assert.equal(result.metrics.movementCount, 1);
  assert.equal(result.metrics.snapshots, 2);
  assert.equal(result.metrics.boardTransitions, 1);
});

test("reports repeated adjacent text without deleting possible real events", () => {
  const result = analyzeDuelCapture({
    logLines: [
      { sourceId: "game-log-entry", text: "Main Phase 1" },
      { sourceId: "game-log-entry", text: "Main Phase 1" }
    ]
  });
  assert.equal(result.metrics.consecutiveIdenticalTextPairs, 1);
  assert.equal(result.events.length, 2);
});

test("rejects malformed capture input", () => {
  assert.throws(() => analyzeDuelCapture(null), /logLines array/);
  assert.throws(() => analyzeDuelCapture({}), /logLines array/);
});
