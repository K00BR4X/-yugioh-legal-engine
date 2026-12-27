/**
 * Read-only readiness diagnostics for a live Dueling Nexus accumulator.
 *
 * This report describes what the observer has and has not established. It is
 * not an OCGCore import plan and never fills gaps with inferred card identities,
 * positions, LP baselines, hidden piles, or duel history.
 */

const SIDES = ["player", "opponent"];
const PILE_ZONES = ["deck", "extra", "graveyard", "banished"];
const FIELD_ZONES = ["monster1", "monster2", "monster3", "monster4", "monster5",
  "spell1", "spell2", "spell3", "spell4", "spell5", "spell6"];

function add(items, code, detail) {
  items.push({ code, detail });
}

/**
 * Build a diagnostic report from createDuelState()/applyDomSnapshot() output.
 * A complete public live view is deliberately distinct from a restorable
 * pre-duel simulator snapshot.
 */
export function buildDuelStateReadinessReport(state) {
  if (!state || typeof state !== "object") {
    throw new TypeError("A canonical duel state is required");
  }

  const blockers = [];
  const warnings = [];
  const field = state.field && typeof state.field === "object" ? state.field : {};
  const observedIds = new Set(Object.keys(field));
  const expectedIds = [
    ...SIDES.flatMap(side => [
      ...PILE_ZONES.map(zone => `game-field-${side}-${zone}`),
      ...FIELD_ZONES.map(zone => `game-field-${side}-${zone}`),
    ]),
    "game-field-extra-monster1",
    "game-field-extra-monster2",
  ];
  const missingZones = expectedIds.filter(id => !observedIds.has(id));
  if (missingZones.length) {
    add(blockers, "field_zone_coverage_incomplete", missingZones);
  }

  const hands = state.hands ?? {};
  const missingHands = SIDES.filter(side => !Number.isInteger(hands[side]?.count));
  if (missingHands.length) add(blockers, "hand_observation_missing", missingHands);

  const occupied = Object.values(field).filter(slot => slot?.occupied === true);
  const unknownFieldCards = occupied.filter(slot =>
    slot.card?.identityKnown !== true || slot.card?.cardCode == null
  ).map(slot => slot.id);
  if (unknownFieldCards.length) {
    add(warnings, "occupied_field_cards_with_unknown_identity", unknownFieldCards);
  }

  const missingBattlePositions = occupied.filter(slot =>
    !["attack", "defense", "face_down_attack", "face_down_defense"].includes(slot.card?.battlePosition)
  ).map(slot => slot.id);
  if (missingBattlePositions.length) {
    add(blockers, "battle_position_not_observed", missingBattlePositions);
  }

  const unknownHandCards = SIDES.flatMap(side => {
    const hand = hands[side];
    if (!hand || !Number.isInteger(hand.count)) return [side];
    return hand.unknownCount > 0 ? [`${side}:${hand.unknownCount}`] : [];
  });
  if (unknownHandCards.length) {
    add(warnings, "hand_contains_unidentified_cards", unknownHandCards);
  }

  const lp = state.players ?? {};
  const missingLP = SIDES.filter(side => !Number.isFinite(lp[side]?.lifePoints));
  if (missingLP.length) add(blockers, "current_life_points_unknown", missingLP);
  if (!Array.isArray(lp.lifePointChanges) || lp.lifePointChanges.length === 0) {
    add(warnings, "life_point_history_or_baseline_not_established", []);
  }

  if (state.duel?.stage !== "pre_duel") {
    add(blockers, "pre_duel_stage_not_established", [state.duel?.stage ?? "missing"]);
  }
  if (state.duel?.chain?.status !== "none") {
    add(blockers, "chain_state_not_proven_empty", [state.duel?.chain?.status ?? "missing"]);
  }
  if (state.duel?.decisionWindow?.status !== "none") {
    add(blockers, "decision_window_not_proven_closed", [state.duel?.decisionWindow?.status ?? "missing"]);
  }
  const timelineFields = ["turn", "turnPlayer", "phase", "winner"];
  const activeTimeline = timelineFields.filter(key => state.duel?.[key] != null);
  if (activeTimeline.length) add(blockers, "duel_timeline_already_started", activeTimeline);

  if (!state.snapshotCount) add(blockers, "no_dom_snapshot_applied", []);
  if (!state.eventEvidence) add(warnings, "event_log_evidence_not_attached", []);
  if (state.provenance?.columnMapping !== "verified") {
    add(warnings, "physical_column_mapping_unverified", [state.provenance?.columnMapping ?? "missing"]);
  }

  // The live DOM observer sees rendered slots, not complete Deck/Extra Deck/
  // Graveyard/Banishment inventories. Presence of pile containers is not a
  // count or card-list observation.
  add(blockers, "complete_zone_inventory_not_supplied", [
    "both players' Deck, Extra Deck, Graveyard and Banishment contents"
  ]);
  add(blockers, "starting_life_point_baseline_not_established", []);
  add(blockers, "effect_and_chain_history_not_restorable", []);

  return {
    status: blockers.length ? "blocked" : "diagnostic_only",
    purpose: "live_state_readiness_diagnostics",
    snapshotCount: Number.isInteger(state.snapshotCount) ? state.snapshotCount : 0,
    observedFieldSlots: observedIds.size,
    expectedFieldSlots: expectedIds.length,
    occupiedFieldSlots: occupied.length,
    knownFieldIdentities: occupied.length - unknownFieldCards.length,
    unknownFieldIdentities: unknownFieldCards.length,
    missingZones,
    blockers,
    warnings,
    importable: false,
    legalityCertified: false,
  };
}
