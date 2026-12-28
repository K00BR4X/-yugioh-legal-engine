import test from "node:test";
import assert from "node:assert/strict";
import {
  createDuelState,
  applyDomSnapshot,
  appendEventEvidence,
  appendCorrelationEvidence,
  appendEffectRuntimeEvent,
} from "./duel-state-accumulator.mjs";
import { correlateDomWithEventLog } from "./dom-event-correlator.mjs";
import { reduceEventLog } from "./event-state-reducer.mjs";
import { registerEffectDefinition } from "./effect-runtime.mjs";

test("accumulates exact DOM slots without inventing physical columns", () => {
  const snapshot = {
    field: [
      { id: "game-field-player-monster3", boardSide: "player", zone: "Monster Zone", slotIndex: 3, occupied: true, cardCode: "31061682", identityKnown: true, visualBack: false, stats: ["1500/1000"] },
      { id: "game-field-opponent-spell2", boardSide: "opponent", zone: "Spell & Trap Zone", slotIndex: 2, occupied: true, cardCode: null, identityKnown: false, visualBack: true, stats: [] },
      { id: "game-field-extra-monster1", boardSide: "shared", zone: "Extra Monster Zone", slotIndex: 1, occupied: false, cardCode: null, identityKnown: false, visualBack: false, stats: [] },
    ],
    hands: [
      { side: "player", count: 2, cards: [{ cardCode: "123", identityKnown: true }, { cardCode: null, identityKnown: false }] },
      { side: "opponent", count: 3, cards: [{ cardCode: null, identityKnown: false }, { cardCode: null, identityKnown: false }, { cardCode: null, identityKnown: false }] },
    ],
  };
  const state = applyDomSnapshot(createDuelState(), snapshot, "2026-12-27T20:00:00.000Z");
  assert.equal(state.snapshotCount, 1);
  assert.equal(state.field["game-field-player-monster3"].slotIndex, 3);
  assert.equal(state.field["game-field-player-monster3"].card.cardCode, "31061682");
  assert.equal(state.field["game-field-player-monster3"].column, null);
  assert.equal(state.field["game-field-opponent-spell2"].occupied, true);
  assert.equal(state.field["game-field-opponent-spell2"].card.cardCode, null);
  assert.equal(state.hands.player.knownCardCodes[0], "123");
  assert.equal(state.hands.player.unknownCount, 1);
  assert.deepEqual(state.hands.opponent.knownCardCodes, []);
  assert.equal(state.hands.opponent.unknownCount, 3);
});

test("retains measured slot geometry without assigning an uncalibrated column", () => {
  const state = applyDomSnapshot(createDuelState(), {
    field: [{
      id: "game-field-player-monster3",
      boardSide: "player",
      zone: "Monster Zone",
      slotIndex: 3,
      occupied: false,
      geometry: { centerX: 410, centerY: 350, coordinateSpace: "game_field_relative" },
    }],
    hands: emptyHands(),
  });
  assert.equal(state.field["game-field-player-monster3"].geometry.centerX, 410);
  assert.equal(state.field["game-field-player-monster3"].column, null);
});

test("new DOM snapshots replace current board while preserving event evidence", () => {
  const first = {
    field: [{ id: "game-field-player-monster1", boardSide: "player", zone: "Monster Zone", slotIndex: 1, occupied: true, cardCode: "111", identityKnown: true }],
    hands: [{ side: "player", count: 0, cards: [] }, { side: "opponent", count: 0, cards: [] }],
  };
  const second = {
    field: [{ id: "game-field-player-monster1", boardSide: "player", zone: "Monster Zone", slotIndex: 1, occupied: false }],
    hands: [{ side: "player", count: 1, cards: [{ cardCode: "222", identityKnown: true }] }, { side: "opponent", count: 0, cards: [] }],
  };
  const a = applyDomSnapshot(createDuelState(), first);
  const b = applyDomSnapshot(a, second);
  assert.equal(a.field["game-field-player-monster1"].occupied, true);
  assert.equal(b.field["game-field-player-monster1"].occupied, false);
  assert.equal(b.hands.player.knownCardCodes[0], "222");
  assert.equal(b.snapshotCount, 2);
});


test("stores visible life points and maps a side only when the DOM labels it explicitly", () => {
  const state = applyDomSnapshot(createDuelState(), {
    field: [],
    hands: emptyHands(),
    lifePoints: [
      { id: "life-a", value: 7500, side: "player", text: "7500" },
      { id: "life-b", value: 6200, side: null, text: "6200" },
    ],
  });
  assert.equal(state.players.player.lifePoints, 7500);
  assert.equal(state.players.opponent.lifePoints, null);
  assert.equal(state.players.lifePointObservations.length, 2);
  assert.equal(state.players.lifePointObservations[1].value, 6200);
});

test("Event Log evidence is retained separately and does not mutate board inventory", () => {
  const base = applyDomSnapshot(createDuelState(), {
    field: [],
    hands: [{ side: "player", count: 0, cards: [] }, { side: "opponent", count: 0, cards: [] }],
  });
  const reduction = reduceEventLog("[K0BR4X]: Kozmo Farmgirl was Summoned from the Hand");
  const next = appendEventEvidence(base, reduction);
  assert.equal(next.eventEvidence.zoneMovements.length, 1);
  assert.equal(next.eventEvidence.zoneMovements[0].card, "Kozmo Farmgirl");
  assert.deepEqual(next.field, {});
  assert.equal(base.eventEvidence.zoneMovements.length, 0);
});

test("rejects malformed snapshots and missing event reductions", () => {
  assert.throws(() => applyDomSnapshot(createDuelState(), {}), TypeError);
  assert.throws(() => appendEventEvidence(createDuelState(), {}), TypeError);
});


test("integrates DOM/Event Log matches as evidence without rewriting board state", () => {
  const snapshot = {
    field: [{ id: "game-field-player-monster3", boardSide: "player", zone: "Monster Zone", slotIndex: 3, occupied: true, cardCode: "31061682", identityKnown: true }],
    hands: [{ side: "player", count: 0, cards: [] }, { side: "opponent", count: 0, cards: [] }],
  };
  const base = applyDomSnapshot(createDuelState(), snapshot);
  const { state: logState } = reduceEventLog("[K0BR4X]: Kozmo Farmgirl was Summoned from the Hand");
  const dom = {
    changes: [
      { type: "hand", side: "player", before: { cards: [{ cardCode: "31061682" }] }, after: { cards: [] } },
      { type: "field", zone: "game-field-player-monster3", before: { zone: "Monster Zone", boardSide: "player", slotIndex: 3, cardCode: null }, after: { zone: "Monster Zone", boardSide: "player", slotIndex: 3, cardCode: "31061682" } },
    ],
  };
  const correlation = correlateDomWithEventLog(dom, logState.zoneMovements, { "Kozmo Farmgirl": "31061682" });
  const next = appendCorrelationEvidence(base, correlation);
  assert.equal(next.eventEvidence.domEventCorrelations.length, 1);
  assert.equal(next.eventEvidence.domEventCorrelations[0].causalCertainty, "not_established");
  assert.equal(next.field["game-field-player-monster3"].card.cardCode, "31061682");
  assert.equal(base.eventEvidence.domEventCorrelations.length, 0);
});

test("rejects malformed correlation evidence", () => {
  assert.throws(() => appendCorrelationEvidence(createDuelState(), {}), TypeError);
});

const emptyHands = () => [{ side: "player", count: 0, cards: [] }, { side: "opponent", count: 0, cards: [] }];
const slot = (id, code = null) => ({ id, boardSide: "player", zone: "Monster Zone", slotIndex: Number(id.slice(-1)), occupied: true, cardCode: code, identityKnown: code !== null, visualBack: code === null, stats: [] });

test("preserves an instance in the same slot and refines anonymous identity when revealed", () => {
  const a = applyDomSnapshot(createDuelState(), { field: [slot("game-field-player-monster1", null)], hands: emptyHands() });
  const id = a.field["game-field-player-monster1"].card.instanceId;
  const b = applyDomSnapshot(a, { field: [slot("game-field-player-monster1", "123")], hands: emptyHands() });
  assert.equal(b.field["game-field-player-monster1"].card.instanceId, id);
  assert.equal(b.cardInstances[id].identityKey, "123");
});

test("preserves a uniquely observed known card moving between physical slots", () => {
  const a = applyDomSnapshot(createDuelState(), { field: [slot("game-field-player-monster1", "123")], hands: emptyHands() });
  const id = a.field["game-field-player-monster1"].card.instanceId;
  const b = applyDomSnapshot(a, { field: [
    { id: "game-field-player-monster1", boardSide: "player", zone: "Monster Zone", slotIndex: 1, occupied: false },
    slot("game-field-player-monster2", "123")
  ], hands: emptyHands() });
  assert.equal(b.field["game-field-player-monster2"].card.instanceId, id);
});

test("does not transfer identity when identical copies move ambiguously", () => {
  const a = applyDomSnapshot(createDuelState(), { field: [slot("game-field-player-monster1", "123"), slot("game-field-player-monster2", "123")], hands: emptyHands() });
  const oldIds = [a.field["game-field-player-monster1"].card.instanceId, a.field["game-field-player-monster2"].card.instanceId];
  const b = applyDomSnapshot(a, { field: [slot("game-field-player-monster3", "123"), slot("game-field-player-monster4", "123")], hands: emptyHands() });
  const newIds = [b.field["game-field-player-monster3"].card.instanceId, b.field["game-field-player-monster4"].card.instanceId];
  assert.equal(newIds.some(id => oldIds.includes(id)), false);
});

test("keeps a face-down instance only while it remains in the same slot", () => {
  const a = applyDomSnapshot(createDuelState(), { field: [slot("game-field-player-monster1", null)], hands: emptyHands() });
  const id = a.field["game-field-player-monster1"].card.instanceId;
  const b = applyDomSnapshot(a, { field: [slot("game-field-player-monster1", null)], hands: emptyHands() });
  assert.equal(b.field["game-field-player-monster1"].card.instanceId, id);
  const c = applyDomSnapshot(b, { field: [slot("game-field-player-monster2", null)], hands: emptyHands() });
  assert.notEqual(c.field["game-field-player-monster2"].card.instanceId, id);
});

test("a different visible passcode in the same slot creates a new instance", () => {
  const a = applyDomSnapshot(createDuelState(), { field: [slot("game-field-player-monster1", "123")], hands: emptyHands() });
  const oldId = a.field["game-field-player-monster1"].card.instanceId;
  const b = applyDomSnapshot(a, { field: [slot("game-field-player-monster1", "456")], hands: emptyHands() });
  assert.notEqual(b.field["game-field-player-monster1"].card.instanceId, oldId);
});

test("opponent hand backs remain counts and do not receive physical instance IDs", () => {
  const state = applyDomSnapshot(createDuelState(), { field: [], hands: [
    { side: "player", count: 0, cards: [] },
    { side: "opponent", count: 2, cards: [{ cardCode: null, identityKnown: false }, { cardCode: null, identityKnown: false }] }
  ] });
  assert.deepEqual(Object.keys(state.cardInstances), []);
  assert.equal(state.hands.opponent.unknownCount, 2);
});

test("records unique observed slot-to-slot transitions on the persistent instance", () => {
  const a = applyDomSnapshot(createDuelState(), { field: [slot("game-field-player-monster1", "123")], hands: emptyHands() });
  const id = a.field["game-field-player-monster1"].card.instanceId;
  const b = applyDomSnapshot(a, { field: [
    { id: "game-field-player-monster1", boardSide: "player", zone: "Monster Zone", slotIndex: 1, occupied: false },
    slot("game-field-player-monster2", "123")
  ], hands: emptyHands() });
  assert.deepEqual(b.cardInstances[id].transitions[0], { snapshot: 2, from: "game-field-player-monster1", to: "game-field-player-monster2", certainty: "unique_visible_passcode_transition" });
});

test("records departure from the observed field without guessing destination", () => {
  const a = applyDomSnapshot(createDuelState(), { field: [slot("game-field-player-monster1", "123")], hands: emptyHands() });
  const id = a.field["game-field-player-monster1"].card.instanceId;
  const b = applyDomSnapshot(a, { field: [{ id: "game-field-player-monster1", boardSide: "player", zone: "Monster Zone", slotIndex: 1, occupied: false }], hands: emptyHands() });
  assert.equal(b.cardInstances[id].currentLocation, null);
  assert.equal(b.cardInstances[id].transitions[0].to, null);
  assert.equal(b.cardInstances[id].transitions[0].certainty, "observed_field_departure_destination_unknown");
});

test("links an Event Log movement to one physical instance only when slot history matches", () => {
  const first = applyDomSnapshot(createDuelState(), { field: [
    slot("game-field-player-monster1", "31061682"),
    { id: "game-field-player-banished", boardSide: "player", zone: "Banishment", occupied: false }
  ], hands: emptyHands() });
  const instanceId = first.field["game-field-player-monster1"].card.instanceId;
  const second = applyDomSnapshot(first, { field: [
    { id: "game-field-player-monster1", boardSide: "player", zone: "Monster Zone", slotIndex: 1, occupied: false },
    { id: "game-field-player-banished", boardSide: "player", zone: "Banishment", occupied: true, cardCode: "31061682", identityKnown: true }
  ], hands: emptyHands() });
  const { state: logState } = reduceEventLog("[K0BR4X]: Kozmo Farmgirl was banished from the Monster Zone");
  const dom = { changes: [
    { type: "field", zone: "game-field-player-monster1", before: { zone: "Monster Zone", boardSide: "player", slotIndex: 1, cardCode: "31061682" }, after: { zone: "Monster Zone", boardSide: "player", slotIndex: 1, cardCode: null } },
    { type: "field", zone: "game-field-player-banished", before: { zone: "Banishment", boardSide: "player", cardCode: null }, after: { zone: "Banishment", boardSide: "player", cardCode: "31061682" } }
  ] };
  const correlation = correlateDomWithEventLog(dom, logState.zoneMovements, { "Kozmo Farmgirl": "31061682" });
  const result = appendCorrelationEvidence(second, correlation);
  assert.equal(result.eventEvidence.domEventCorrelations.length, 1);
  assert.equal(result.eventEvidence.domEventCorrelations[0].instanceId, instanceId);
  assert.equal(result.eventEvidence.domEventCorrelations[0].instanceLinkCertainty, "unique_instance_slot_transition_match");
});

test("keeps a zone-correlated movement unresolved when no instance history matches", () => {
  const state = applyDomSnapshot(createDuelState(), { field: [slot("game-field-player-monster1", "31061682")], hands: emptyHands() });
  const correlation = { correlated: [{ cardCode: "31061682", movement: { line: 9 }, observedSlots: [
    { id: "game-field-player-monster4", direction: "from" },
    { id: "game-field-player-banished", direction: "to" }
  ] }], unresolvedEvents: [] };
  const result = appendCorrelationEvidence(state, correlation);
  assert.equal(result.eventEvidence.domEventCorrelations[0].instanceId, null);
  assert.equal(result.eventEvidence.unresolvedCorrelations[0].reason, "no_instance_transition_matches_observed_slots");
});

test("accumulates effect and chain observations without treating them as resolved effects", () => {
  const reduction = reduceEventLog([
    "[K0BR4X]: Bottomless Trap Hole was chained from the Spell & Trap Zone (chain 1)",
    "Chain 1: Bottomless Trap Hole",
    "Target: Kozmo Farmgirl",
    "Negated: Some Effect (chain 1)"
  ].join("\n"));
  const once = appendEventEvidence(createDuelState(), reduction);
  const twice = appendEventEvidence(once, reduction);
  assert.equal(twice.effectLedger.activations.length, 1);
  assert.equal(twice.effectLedger.chainObservations.length, 2);
  assert.equal(twice.effectLedger.targets.length, 1);
  assert.equal(twice.effectLedger.negations.length, 1);
  assert.equal(twice.effectLedger.persistentEffects.length, 0);
  assert.equal(twice.effectLedger.restrictions.length, 0);
  assert.equal(twice.effectLedger.usageCounts.length, 0);
  assert.equal(twice.effectLedger.activations[0].resolution, "unknown");
});

test("integrates resolved persistent restrictions into the canonical duel accumulator", () => {
  let state = createDuelState();
  state.effectRuntime = registerEffectDefinition(state.effectRuntime, {
    effectId: "test-lock", cardCode: "900",
    application: { kind: "restriction", payload: { specialSummonLocked: true }, duration: { event: "turn_end" } }
  });
  state = appendEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "test-lock", activationId: "lock-1", sourceInstanceId: "instance-1", controller: 0 });
  state = appendEffectRuntimeEvent(state, { type: "effect_resolved", activationId: "lock-1", applied: true });
  assert.equal(state.effectRuntime.restrictions["lock-1"].payload.specialSummonLocked, true);
  const next = appendEffectRuntimeEvent(state, { type: "phase_end" });
  assert.equal(next.effectRuntime.restrictions["lock-1"].status, "active");
  const ended = appendEffectRuntimeEvent(next, { type: "turn_end" });
  assert.equal(ended.effectRuntime.restrictions["lock-1"], undefined);
});
