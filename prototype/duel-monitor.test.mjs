import test from "node:test";
import assert from "node:assert/strict";
import { createDuelMonitor } from "./duel-monitor.mjs";

const emptySnapshot = () => ({
  field: [
    { id: "game-field-player-monster1", boardSide: "player", zone: "Monster Zone", slotIndex: 1, occupied: false },
  ],
  hands: [
    { side: "player", count: 0, cards: [] },
    { side: "opponent", count: 0, cards: [] },
  ],
});

function fakeObserverFactory({ onChange }) {
  let current = emptySnapshot();
  return {
    snapshot: () => current,
    disconnect() {},
    emit(event) { current = event.after; onChange(event); },
  };
}

test("monitor composes initial DOM snapshot, Event Log evidence and readiness", () => {
  let observer;
  const updates = [];
  const monitor = createDuelMonitor({
    observerFactory: options => (observer = fakeObserverFactory(options)),
    onUpdate: update => updates.push(update),
  });
  assert.equal(monitor.getState().snapshotCount, 1);
  assert.equal(monitor.getReadiness().importable, false);
  monitor.refresh();
  assert.equal(monitor.getState().snapshotCount, 1, "unchanged refresh must not duplicate a snapshot");

  const update = monitor.ingestEventLog("[K0BR4X]: Kozmo Farmgirl was Summoned from the Hand");
  assert.equal(update.kind, "event_log");
  assert.equal(monitor.getState().eventEvidence.zoneMovements.length, 1);
  assert.equal(monitor.getState().field["game-field-player-monster1"].occupied, false);
  assert.equal(updates.length, 2);
  monitor.stop();
  assert.equal(monitor.stopped, true);
  assert.throws(() => monitor.ingestEventLog("Turn 1: [K0BR4X]"), /stopped/);
});

test("monitor updates canonical field from observer transitions without inferring battle position", () => {
  let observer;
  const monitor = createDuelMonitor({
    observerFactory: options => (observer = fakeObserverFactory(options)),
  });
  const after = emptySnapshot();
  after.field[0] = {
    id: "game-field-player-monster1",
    boardSide: "player",
    zone: "Monster Zone",
    slotIndex: 1,
    occupied: true,
    cardCode: "31061682",
    identityKnown: true,
    presentation: { cardTransform: "rotate(180deg)" },
  };
  observer.emit({
    type: "duel_dom_transition",
    observedAt: "2026-12-27T23:00:00.000Z",
    before: emptySnapshot(),
    after,
    changes: [{
      type: "field",
      zone: "game-field-player-monster1",
      before: emptySnapshot().field[0],
      after: after.field[0],
    }],
    provenance: "dueling_nexus_rendered_dom",
  });
  const slot = monitor.getState().field["game-field-player-monster1"];
  assert.equal(slot.card.cardCode, "31061682");
  assert.deepEqual(slot.card.presentation, { cardTransform: "rotate(180deg)" });
  assert.equal(slot.card.battlePosition, undefined);
  assert.equal(monitor.getState().snapshotCount, 2);
  monitor.stop();
});

test("monitor links matching DOM/Event Log evidence but never claims causality", () => {
  let observer;
  const monitor = createDuelMonitor({
    observerFactory: options => (observer = fakeObserverFactory(options)),
    cardCodeResolver: { "Kozmo Farmgirl": "31061682" },
  });
  monitor.ingestEventLog("[K0BR4X]: Kozmo Farmgirl was Summoned from the Hand");

  const before = emptySnapshot();
  before.hands = [{
    side: "player", count: 1,
    cards: [{ cardCode: "31061682", identityKnown: true }],
  }, { side: "opponent", count: 0, cards: [] }];
  const after = emptySnapshot();
  after.field[0] = {
    ...after.field[0], occupied: true, cardCode: "31061682", identityKnown: true,
  };
  const event = {
    type: "duel_dom_transition",
    observedAt: "2026-12-27T23:01:00.000Z",
    before,
    after,
    changes: [
      { type: "hand", side: "player", before: before.hands[0], after: { side: "player", count: 0, cards: [] } },
      { type: "field", zone: "game-field-player-monster1", before: before.field[0], after: after.field[0] },
    ],
    provenance: "dueling_nexus_rendered_dom",
  };
  observer.emit(event);
  const correlations = monitor.getState().eventEvidence.domEventCorrelations;
  assert.equal(correlations.length, 1);
  assert.equal(correlations[0].causalCertainty, "not_established");
  assert.equal(correlations[0].movement.card, "Kozmo Farmgirl");
  monitor.ingestEventLog("[K0BR4X]: Kozmo Farmgirl was Summoned from the Hand");
  assert.equal(
    monitor.getState().eventEvidence.domEventCorrelations.length,
    1,
    "re-ingesting the complete Event Log must not duplicate correlations",
  );
  monitor.stop();
});
