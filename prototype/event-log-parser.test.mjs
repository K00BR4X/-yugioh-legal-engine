import test from "node:test";
import assert from "node:assert/strict";
import { parseEventLog } from "./event-log-parser.mjs";

test("parses turn and phase markers", () => {
  const events = parseEventLog("Turn 4: [K0BR4X]\\nMain Phase 1");
  assert.equal(events[0].type, "turn");
  assert.equal(events[0].turn, 4);
  assert.equal(events[0].turnPlayer, "K0BR4X");
  assert.equal(events[1].phase, "Main Phase 1");
});

test("keeps repeated chain numbers local instead of treating them as global IDs", () => {
  const events = parseEventLog("[Shiloh]: Aluber was chained from the Monster Zone (chain 1)\\n[Shiloh]: Albion was chained from the Graveyard (chain 1)");
  assert.deepEqual(events.map(e => e.chainNumber), [1, 1]);
  assert.notEqual(events[0].index, events[1].index);
});

test("preserves anonymous cards and unclassified lines without guessing", () => {
  const events = parseEventLog("[Shiloh]: [A card] was Set from the Hand\\nA strange future log line");
  assert.equal(events[0].card, "[A card]");
  assert.equal(events[1].type, "unknown");
  assert.equal(events[1].raw, "A strange future log line");
});

test("extracts targets, negations, LP loss and winner", () => {
  const events = parseEventLog("Target: Mirrorjade the Iceblade Dragon\\nNegated: Raigeki (chain 1)\\n[K0BR4X] lost 2500 LP\\nDuel ended | Winner: [Shiloh]");
  assert.equal(events[0].type, "target");
  assert.equal(events[1].type, "negation");
  assert.equal(events[2].amount, 2500);
  assert.equal(events[3].winner, "Shiloh");
});

test("rejects non-text input", () => {
  assert.throws(() => parseEventLog(null), TypeError);
});
