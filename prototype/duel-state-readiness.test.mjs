import test from "node:test";
import assert from "node:assert/strict";
import { createDuelState, applyDomSnapshot } from "./duel-state-accumulator.mjs";
import { buildDuelStateReadinessReport } from "./duel-state-readiness.mjs";

test("uninitialized state is blocked and reports missing evidence without inventing it", () => {
  const state = createDuelState();
  const report = buildDuelStateReadinessReport(state);
  assert.equal(report.status, "blocked");
  assert.equal(report.importable, false);
  assert.ok(report.blockers.some(x => x.code === "no_dom_snapshot_applied"));
  assert.ok(report.blockers.some(x => x.code === "complete_zone_inventory_not_supplied"));
  assert.equal(report.unknownFieldIdentities, 0);
});

test("live snapshot reports missing pile contents, positions, LP and hidden identities", () => {
  const state = applyDomSnapshot(createDuelState(), {
    field: [{
      id: "game-field-opponent-monster3",
      boardSide: "opponent",
      zone: "Monster Zone",
      slotIndex: 3,
      occupied: true,
      cardCode: null,
      identityKnown: false,
      visualBack: true,
    }],
    hands: [
      { side: "player", count: 1, cards: [{ cardCode: "89631139", identityKnown: true }] },
      { side: "opponent", count: 2, cards: [{ cardCode: null }, { cardCode: null }] },
    ],
  }, "2026-12-27T12:00:00.000Z");
  const report = buildDuelStateReadinessReport(state);
  assert.equal(report.occupiedFieldSlots, 1);
  assert.equal(report.knownFieldIdentities, 0);
  assert.equal(report.unknownFieldIdentities, 1);
  assert.ok(report.blockers.some(x => x.code === "battle_position_not_observed"));
  assert.ok(report.blockers.some(x => x.code === "current_life_points_unknown"));
  assert.ok(report.warnings.some(x => x.code === "hand_contains_unidentified_cards"));
  assert.equal(report.importable, false);
});

test("report distinguishes missing rendered zone nodes from empty observed zones", () => {
  const state = createDuelState();
  state.snapshotCount = 1;
  state.field = {
    "game-field-player-monster1": {
      id: "game-field-player-monster1", occupied: false, card: null,
    },
  };
  const report = buildDuelStateReadinessReport(state);
  assert.ok(report.missingZones.includes("game-field-player-monster2"));
  assert.ok(!report.missingZones.includes("game-field-player-monster1"));
});
