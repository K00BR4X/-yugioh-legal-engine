import test from "node:test";
import assert from "node:assert/strict";
import { parseEventLog } from "./event-log-parser.mjs";

test("parses turn and phase markers", () => {
  const events = parseEventLog("Turn 4: [K0BR4X]\nMain Phase 1");
  assert.equal(events[0].type, "turn");
  assert.equal(events[0].turn, 4);
  assert.equal(events[0].turnPlayer, "K0BR4X");
  assert.equal(events[1].phase, "Main Phase 1");
});

test("keeps repeated chain numbers local instead of treating them as global IDs", () => {
  const events = parseEventLog("[Shiloh]: Aluber was chained from the Monster Zone (chain 1)\n[Shiloh]: Albion was chained from the Graveyard (chain 1)");
  assert.deepEqual(events.map(e => e.chainNumber), [1, 1]);
  assert.notEqual(events[0].index, events[1].index);
});

test("preserves anonymous cards and unclassified lines without guessing", () => {
  const events = parseEventLog("[Shiloh]: [A card] was Set from the Hand\nA strange future log line");
  assert.equal(events[0].card, "[A card]");
  assert.equal(events[1].type, "unknown");
  assert.equal(events[1].raw, "A strange future log line");
});

test("extracts targets, negations, LP loss and winner", () => {
  const events = parseEventLog("Target: Mirrorjade the Iceblade Dragon\nNegated: Raigeki (chain 1)\n[K0BR4X] lost 2500 LP\nDuel ended | Winner: [Shiloh]");
  assert.equal(events[0].type, "target");
  assert.equal(events[1].type, "negation");
  assert.equal(events[1].card, "Raigeki");
  assert.equal(events[2].amount, 2500);
  assert.equal(events[3].winner, "Shiloh");
});

test("recognizes aggregate draws without inventing card identities", () => {
  const event = parseEventLog("[Shiloh]: 5 cards were drawn from the Deck")[0];
  assert.equal(event.type, "draw_count");
  assert.equal(event.count, 5);
  assert.equal(event.card, null);
});

test("recognizes direct attacks and keeps attacker separate from target player", () => {
  const event = parseEventLog("Shiloh's The Bystial Lubellion attacked K0BR4X directly")[0];
  assert.equal(event.type, "direct_attack");
  assert.equal(event.actor, "Shiloh");
  assert.equal(event.card, "The Bystial Lubellion");
  assert.equal(event.targetPlayer, "K0BR4X");
});

test("recognizes named draws and deck shuffles", () => {
  const events = parseEventLog("[K0BR4X]: Ghost Ogre & Snow Rabbit has been drawn from the Deck\n[Shiloh]: Deck shuffled");
  assert.equal(events[0].type, "card_drawn");
  assert.equal(events[0].card, "Ghost Ogre & Snow Rabbit");
  assert.equal(events[1].type, "deck_shuffle");
});

test("rejects non-text input", () => {
  assert.throws(() => parseEventLog(null), TypeError);
});

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

test("parses the complete supplied duel log without dropping lines", () => {
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "case-study-001.event.log");
  const raw = readFileSync(fixture, "utf8");
  const events = parseEventLog(raw);
  assert.equal(events.length, 159);
  assert.equal(events.filter(event => event.type === "unknown").length, 0);
  assert.deepEqual(events.filter(event => event.type === "turn").map(event => [event.turn, event.turnPlayer]), [
    [1, "Shiloh"], [2, "K0BR4X"], [3, "Shiloh"], [4, "K0BR4X"], [5, "Shiloh"]
  ]);
  assert.equal(events.filter(event => event.type === "direct_attack").length, 3);
  assert.deepEqual(events.filter(event => event.type === "life_point_loss").map(event => event.amount), [2500, 3000, 2500]);
  assert.equal(events.find(event => event.type === "duel_ended")?.winner, "Shiloh");
  assert.equal(events.filter(event => event.type === "summon_or_set" && event.card === "[A card]").length, 5);
  assert.equal(events.filter(event => event.type === "anonymous_draw").length, 3);
});
