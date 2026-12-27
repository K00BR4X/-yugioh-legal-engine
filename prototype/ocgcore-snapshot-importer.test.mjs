import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOcgcoreSnapshotImportPlan,
  initializeOcgcoreFromSnapshot,
} from "./ocgcore-snapshot-importer.mjs";
import { createDuelState } from "./duel-state-accumulator.mjs";

const locations = { DECK: 1, HAND: 2, MZONE: 4, SZONE: 8, GRAVE: 16, REMOVED: 32, EXTRA: 64 };
const positions = { FACEUP_ATTACK: 1, FACEDOWN_ATTACK: 2, FACEUP_DEFENSE: 4, FACEDOWN_DEFENSE: 8 };

function completeFixture() {
  const state = createDuelState();
  state.snapshotCount = 1;
  state.duel.stage = "pre_duel";
  state.duel.chain.status = "none";
  state.duel.decisionWindow.status = "none";
  state.players.player.lifePoints = 8000;
  state.players.opponent.lifePoints = 8000;
  state.field = {
    "game-field-player-monster1": {
      id: "game-field-player-monster1", occupied: true, boardSide: "player",
      zone: "Monster Zone", slotIndex: 1, position: positions.FACEUP_ATTACK,
      card: { cardCode: "1001", identityKnown: true },
    },
  };
  state.hands.player = { count: 1, knownCardCodes: ["2001"], unknownCount: 0 };
  state.hands.opponent = { count: 0, knownCardCodes: [], unknownCount: 0 };
  const cards = [];
  for (let team = 0; team < 2; team++) {
    for (let sequence = 0; sequence < 40; sequence++) {
      cards.push({ team, code: 3000 + sequence, identityKnown: true, identityProvenance: "test_fixture_known_identity", location: locations.DECK,
        sequence, position: positions.FACEDOWN_DEFENSE });
    }
  }
  cards.push({ team: 0, code: 1001, identityKnown: true, identityProvenance: "test_fixture_known_identity", location: locations.MZONE,
    sequence: 0, position: positions.FACEUP_ATTACK });
  cards.push({ team: 0, code: 2001, identityKnown: true, identityProvenance: "test_fixture_known_identity", location: locations.HAND,
    sequence: 0, position: positions.FACEUP_ATTACK });
  return {
    state,
    inventory: {
      complete: true,
      provenance: "test:fully-reconstructed-pre-duel-inventory-v1",
      completeZones: {
        "0": ["DECK", "HAND", "MZONE", "SZONE", "EXTRA", "GRAVE", "REMOVED"],
        "1": ["DECK", "HAND", "MZONE", "SZONE", "EXTRA", "GRAVE", "REMOVED"],
      },
      cards,
    },
  };
}

test("blocks a normal live accumulator because its stage/history/inventory are incomplete", () => {
  const state = createDuelState();
  const plan = buildOcgcoreSnapshotImportPlan(state, { locations, positions });
  assert.equal(plan.status, "blocked");
  assert.equal(plan.cards.length, 0);
  const codes = new Set(plan.blockers.map(item => item.code));
  assert.ok(codes.has("complete_inventory_missing"));
  assert.ok(codes.has("not_a_pre_duel_snapshot"));
  assert.ok(codes.has("chain_state_not_empty"));
  assert.ok(codes.has("decision_window_not_empty"));
});

test("builds a ready plan only from an explicitly complete, reconciled pre-duel inventory", () => {
  const fixture = completeFixture();
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  assert.equal(plan.status, "ready", JSON.stringify(plan.blockers));
  assert.equal(plan.cards.length, 82);
  assert.equal(plan.completeness.hiddenIdentitiesInvented, false);
  assert.equal(plan.completeness.historyRestored, false);
  assert.deepEqual(plan.startingLifePoints, { 0: 8000, 1: 8000 });
});

test("rejects unknown identities and never invents a replacement card", () => {
  const fixture = completeFixture();
  fixture.state.hands.opponent = { count: 2, knownCardCodes: [], unknownCount: 2 };
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  assert.equal(plan.status, "blocked");
  assert.ok(plan.blockers.some(item => item.code === "unknown_hand_cards" && item.side === "opponent"));
  assert.equal(plan.cards.length, 0);
});

test("rejects incomplete effect/chain history and missing LP", () => {
  const fixture = completeFixture();
  fixture.state.duel.chain.status = "unknown";
  fixture.state.players.opponent.lifePoints = null;
  fixture.state.effectLedger.activations.push({ raw: "activation observed" });
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  const codes = new Set(plan.blockers.map(item => item.code));
  assert.ok(codes.has("chain_state_not_empty"));
  assert.ok(codes.has("starting_life_points_unknown"));
  assert.ok(codes.has("effect_or_duel_history_present"));
});

test("does not add any cards or start the core when the plan is blocked", () => {
  const calls = [];
  const session = {
    addCard: card => calls.push(["addCard", card]),
    start: () => calls.push(["start"]),
  };
  const plan = { schemaVersion: 1, status: "blocked", cards: [], blockers: [{ code: "unknown" }] };
  assert.throws(() => initializeOcgcoreFromSnapshot(session, plan, {
    configuredStartingLifePoints: { 0: 8000, 1: 8000 },
  }), /Refusing partial/);
  assert.deepEqual(calls, []);
});

test("initializes all cards only after validation and matching duel options", () => {
  const fixture = completeFixture();
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  const calls = [];
  const session = {
    addCard: card => calls.push(["addCard", card]),
    start: () => calls.push(["start"]),
  };
  assert.throws(() => initializeOcgcoreFromSnapshot(session, plan, {
    configuredStartingLifePoints: { 0: 8000, 1: 7000 },
  }), /starting LP do not match/);
  assert.deepEqual(calls, []);
  const result = initializeOcgcoreFromSnapshot(session, plan, {
    configuredStartingLifePoints: { 0: 8000, 1: 8000 },
  });
  assert.deepEqual(result, { status: "initialized", cardsAdded: 82, importMode: "pre_duel_only" });
  assert.equal(calls.filter(call => call[0] === "addCard").length, 82);
  assert.deepEqual(calls.at(-1), ["start"]);
});


test("destroys the handle if a card insert fails midway", () => {
  const fixture = completeFixture();
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  let inserted = 0;
  let destroyed = false;
  const session = {
    addCard() {
      inserted++;
      if (inserted === 3) throw new Error("simulated core insert failure");
    },
    start() { throw new Error("must not start"); },
    destroy() { destroyed = true; },
  };
  assert.throws(() => initializeOcgcoreFromSnapshot(session, plan, {
    configuredStartingLifePoints: { 0: 8000, 1: 8000 },
  }), /simulated core insert failure/);
  assert.equal(inserted, 3);
  assert.equal(destroyed, true);
});


test("accepts a legal 45-card Main Deck instead of assuming every deck has exactly 40", () => {
  const fixture = completeFixture();
  for (const team of [0, 1]) {
    for (let sequence = 40; sequence < 45; sequence++) {
      fixture.inventory.cards.push({
        team, code: 5000 + sequence, identityKnown: true,
        identityProvenance: "test_fixture_known_identity", location: locations.DECK,
        sequence, position: positions.FACEDOWN_DEFENSE,
      });
    }
  }
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  assert.equal(plan.status, "ready", JSON.stringify(plan.blockers));
  assert.equal(plan.cards.length, 92);
});

test("blocks an observed face-up card whose battle position was not captured", () => {
  const fixture = completeFixture();
  delete fixture.state.field["game-field-player-monster1"].position;
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  assert.equal(plan.status, "blocked");
  assert.ok(plan.blockers.some(item =>
    item.code === "observed_card_position_unknown" &&
    item.slotId === "game-field-player-monster1"));
});


test("rejects runtime usage counters and persistent restrictions stored as keyed objects", () => {
  const fixture = completeFixture();
  fixture.state.effectRuntime.usageCounters["turn-3|per_card_name|55144522"] = 1;
  fixture.state.effectRuntime.restrictions["lock-special-summon"] = { sourceInstanceId: "card-instance-7" };
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  const codes = new Set(plan.blockers.map(item => item.code));
  assert.ok(codes.has("effect_usage_history_present"));
  assert.ok(codes.has("resolved_effect_history_present"));
});


test("rejects card codes without explicit identity evidence", () => {
  const fixture = completeFixture();
  fixture.inventory.cards[0].identityKnown = false;
  fixture.inventory.cards[0].identityProvenance = "unknown";
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  assert.equal(plan.status, "blocked");
  assert.ok(plan.blockers.some(item => item.code === "card_identity_not_evidenced"));
  assert.equal(plan.cards.length, 0);
});


test("rejects plans without an observed field snapshot or both hand observations", () => {
  const fixture = completeFixture();
  fixture.state.snapshotCount = 0;
  delete fixture.state.hands.opponent;
  const plan = buildOcgcoreSnapshotImportPlan(fixture.state, {
    inventory: fixture.inventory, locations, positions,
  });
  const codes = new Set(plan.blockers.map(item => item.code));
  assert.ok(codes.has("dom_snapshot_missing"));
  assert.ok(codes.has("hand_observation_missing"));
});
