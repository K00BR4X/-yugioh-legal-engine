import test from "node:test";
import assert from "node:assert/strict";
import { reduceEventLog } from "./event-state-reducer.mjs";

test("reduces turn, phase, attacks, LP and winner from explicit observations", () => {
  const { state, metrics } = reduceEventLog([
    "Turn 4: [K0BR4X]",
    "Main Phase 1",
    "Shiloh's The Bystial Lubellion attacked K0BR4X directly",
    "[K0BR4X] lost 2500 LP",
    "Duel ended | Winner: [Shiloh]"
  ].join("\n"));
  assert.equal(state.turn, 4);
  assert.equal(state.turnPlayer, "K0BR4X");
  assert.equal(state.phase, "Main Phase 1");
  assert.equal(state.attacks[0].card, "The Bystial Lubellion");
  assert.equal(state.lifePointLosses[0].amount, 2500);
  assert.equal(state.winner, "Shiloh");
  assert.equal(metrics.eventCount, 5);
});

test("keeps anonymous cards anonymous and does not create a card identity", () => {
  const { state } = reduceEventLog("[Shiloh]: [A card] was Set from the Hand\n[Shiloh]: A card was drawn from the Deck");
  assert.equal(state.anonymousObservations.length, 2);
  assert.equal(state.knownCards.some(card => card.name === "[A card]"), false);
});

test("records only explicit zone destinations and marks inferred destinations", () => {
  const { state } = reduceEventLog([
    "[K0BR4X]: Ghost Ogre & Snow Rabbit was sent from the Hand to the Graveyard",
    "[Shiloh]: Aluber the Jester of Despia was Summoned from the Hand"
  ].join("\n"));
  assert.equal(state.zoneMovements[0].from, "Hand");
  assert.equal(state.zoneMovements[0].to, "Graveyard");
  assert.equal(state.zoneMovements[0].destinationExplicit, true);
  assert.equal(state.zoneMovements[1].to, "Monster Zone");
  assert.equal(state.zoneMovements[1].destinationExplicit, false);
  assert.equal(state.zoneMovements[1].toLocation.zone, "Monster Zone");
  assert.equal(state.zoneMovements[1].toLocation.slotIndex, null);
  assert.equal(state.zoneMovements[1].toLocation.column, null);
  assert.equal(state.zoneMovements[1].toLocation.slotKnown, false);
  assert.equal(state.zoneMovements[1].toLocation.columnKnown, false);
});

test("does not merge repeated visible chain numbers into a global chain identity", () => {
  const { state } = reduceEventLog([
    "[Shiloh]: Aluber was chained from the Monster Zone (chain 1)",
    "[Shiloh]: Albion was chained from the Graveyard (chain 1)"
  ].join("\n"));
  assert.equal(state.ambiguities.length, 2);
  assert.deepEqual(state.ambiguities.map(x => x.visibleChainNumber), [1, 1]);
});

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

test("reduces the full case study while preserving uncertainty", () => {
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "case-study-001.event.log");
  const raw = readFileSync(fixture, "utf8");
  const { state, metrics } = reduceEventLog(raw);
  assert.equal(metrics.eventCount, 159);
  assert.equal(state.turn, 5);
  assert.equal(state.turnPlayer, "Shiloh");
  assert.equal(state.winner, "Shiloh");
  assert.deepEqual(state.lifePointLosses.map(item => item.amount), [2500, 3000, 2500]);
  assert.equal(state.attacks.length, 3);
  assert.ok(state.anonymousObservations.length >= 5);
  assert.ok(state.ambiguities.length > 0);
});

test("records activation, chain, target and negation observations without inventing resolution", () => {
  const { state } = reduceEventLog([
    "[K0BR4X]: Bottomless Trap Hole was chained from the Spell & Trap Zone (chain 1)",
    "Chain 1: Bottomless Trap Hole",
    "Target: Kozmo Farmgirl",
    "Negated: Some Effect (chain 1)"
  ].join("\\n"));
  assert.equal(state.effectObservations.activations.length, 1);
  assert.equal(state.effectObservations.activations[0].resolution, "unknown");
  assert.equal(state.effectObservations.chainObservations.length, 2);
  assert.equal(state.effectObservations.chainObservations[0].chainIdentity, null);
  assert.equal(state.effectObservations.targets.length, 1);
  assert.equal(state.effectObservations.negations.length, 1);
});
