const REQUIRED_ZONES = ["DECK", "HAND", "MZONE", "SZONE", "EXTRA", "GRAVE", "REMOVED"];
const SIDES = ["player", "opponent"];

function blocker(code, message, details = {}) {
  return { code, message, ...details };
}

function finiteInteger(value) {
  return Number.isInteger(value) && Number.isFinite(value);
}

/**
 * Build a fail-closed pre-start OCGCore import plan.
 *
 * The accumulator's DOM view is evidence, not a complete inventory. A caller
 * must provide an independently reconstructed, explicitly complete inventory
 * and attest that the accumulator represents a pre-duel state. This function
 * never fills unknown card identities, positions, zones or history.
 */
export function buildOcgcoreSnapshotImportPlan(state, {
  inventory,
  locations,
  positions,
  startingLifePoints,
  teamByBoardSide = { player: 0, opponent: 1 },
  duelist = 0,
  expectedDeckSize = null,
  deckSizeRange = [40, 60],
} = {}) {
  const blockers = [];
  if (!state || typeof state !== "object") {
    throw new TypeError("A canonical duel accumulator state is required");
  }
  if (!inventory || typeof inventory !== "object") {
    blockers.push(blocker("complete_inventory_missing",
      "A complete card inventory for both players is required; DOM snapshots do not contain deck and pile contents."));
  }
  if (!locations || !positions ||
      !["DECK", "HAND", "MZONE", "SZONE", "EXTRA", "GRAVE", "REMOVED"].every(key => finiteInteger(locations?.[key])) ||
      !["FACEUP_ATTACK", "FACEDOWN_ATTACK", "FACEUP_DEFENSE", "FACEDOWN_DEFENSE"].every(key => finiteInteger(positions?.[key]))) {
    blockers.push(blocker("ocg_constants_missing",
      "The pinned OCGCore location and position constants must be supplied in full."));
  }
  if (!finiteInteger(duelist) || duelist < 0) {
    blockers.push(blocker("invalid_duelist", "duelist must be a non-negative integer."));
  }
  if (expectedDeckSize !== null && (!finiteInteger(expectedDeckSize) || expectedDeckSize < 1)) {
    blockers.push(blocker("invalid_expected_deck_size", "expectedDeckSize must be null or a positive integer."));
  }
  if (!Array.isArray(deckSizeRange) || deckSizeRange.length !== 2 ||
      !deckSizeRange.every(finiteInteger) || deckSizeRange[0] < 1 || deckSizeRange[1] < deckSizeRange[0]) {
    blockers.push(blocker("invalid_deck_size_range", "deckSizeRange must be an ordered pair of positive integers."));
  }

  if (!Number.isInteger(state.snapshotCount) || state.snapshotCount < 1 ||
      !state.field || Object.keys(state.field).length === 0) {
    blockers.push(blocker("dom_snapshot_missing",
      "At least one normalized DOM field snapshot is required to cross-check the supplied inventory."));
  }
  for (const side of SIDES) {
    if (!state.hands?.[side] || !Number.isInteger(state.hands[side].count)) {
      blockers.push(blocker("hand_observation_missing",
        `A normalized hand observation for ${side} is required.`, { side }));
    }
  }

  const stage = state.duel?.stage ?? null;
  if (stage !== "pre_duel") {
    blockers.push(blocker("not_a_pre_duel_snapshot",
      "OCGCore can only receive cards before startDuel; the accumulator does not prove this is a pre-duel state.",
      { observedStage: stage, observedTurn: state.duel?.turn ?? null, observedPhase: state.duel?.phase ?? null }));
  }
  if (state.duel?.turn != null || state.duel?.turnPlayer != null ||
      state.duel?.phase != null || state.duel?.winner != null) {
    blockers.push(blocker("duel_timeline_already_started",
      "Turn/player/phase/winner history cannot be reset or imported by the pre-start card API.",
      { turn: state.duel?.turn ?? null, turnPlayer: state.duel?.turnPlayer ?? null,
        phase: state.duel?.phase ?? null, winner: state.duel?.winner ?? null }));
  }
  if (state.duel?.chain?.status !== "none") {
    blockers.push(blocker("chain_state_not_empty",
      "An empty chain must be explicitly established; an unknown or active chain cannot be imported."));
  }
  if (state.duel?.decisionWindow?.status !== "none") {
    blockers.push(blocker("decision_window_not_empty",
      "The snapshot must explicitly establish that no decision window is pending."));
  }
  const runtime = state.effectRuntime ?? {};
  const hasEntries = value => value && typeof value === "object" && Object.keys(value).length > 0;
  if (hasEntries(runtime.restrictions) || hasEntries(runtime.persistentEffects)) {
    blockers.push(blocker("resolved_effect_history_present",
      "Resolved persistent effects and restrictions cannot be restored through the pre-start card API."));
  }
  if (hasEntries(runtime.usageCounters)) {
    blockers.push(blocker("effect_usage_history_present",
      "Once-per-turn and other effect usage counters cannot be restored through the pre-start card API."));
  }
  if (hasEntries(runtime.activations) || (runtime.uncertainty?.length ?? 0) > 0) {
    blockers.push(blocker("effect_runtime_history_present",
      "Effect runtime activations or unresolved runtime facts cannot be reconstructed in a fresh duel."));
  }
  if ((state.effectLedger?.activations?.length ?? 0) > 0 ||
      (state.effectLedger?.chainObservations?.length ?? 0) > 0 ||
      (state.effectLedger?.negations?.length ?? 0) > 0 ||
      (state.effectLedger?.persistentEffects?.length ?? 0) > 0 ||
      (state.effectLedger?.restrictions?.length ?? 0) > 0 ||
      (state.effectLedger?.usageCounts?.length ?? 0) > 0 ||
      (state.eventEvidence?.zoneMovements?.length ?? 0) > 0) {
    blockers.push(blocker("effect_or_duel_history_present",
      "Observed effect, chain, restriction, usage or card-movement history cannot be reconstructed as live OCGCore state."));
  }
  if ((state.players?.lifePointChanges?.length ?? 0) > 0) {
    blockers.push(blocker("life_point_history_present",
      "Life Point history shows that this is not an untouched pre-duel state."));
  }

  const completeZones = inventory?.completeZones;
  for (const team of [0, 1]) {
    const declared = completeZones?.[String(team)];
    for (const zone of REQUIRED_ZONES) {
      if (!Array.isArray(declared) || !declared.includes(zone)) {
        blockers.push(blocker("zone_inventory_not_certified",
          `Team ${team} inventory is not certified complete for ${zone}.`, { team, zone }));
      }
    }
  }
  if (inventory?.complete !== true) {
    blockers.push(blocker("inventory_not_certified_complete",
      "Inventory completeness must be explicitly true for both teams."));
  }
  if (typeof inventory?.provenance !== "string" || inventory.provenance.trim() === "") {
    blockers.push(blocker("inventory_provenance_missing",
      "The complete inventory must identify its authoritative source/revision."));
  }
  if (!Array.isArray(inventory?.cards)) {
    blockers.push(blocker("inventory_cards_missing",
      "The complete inventory must provide an array of card instances."));
  }

  const lp = startingLifePoints ?? {
    0: state.players?.player?.lifePoints,
    1: state.players?.opponent?.lifePoints,
  };
  for (const team of [0, 1]) {
    if (!finiteInteger(lp?.[team]) || lp[team] < 0) {
      blockers.push(blocker("starting_life_points_unknown",
        `Starting LP for team ${team} is not known.`, { team }));
    }
  }

  for (const side of SIDES) {
    const team = teamByBoardSide?.[side];
    if (team !== 0 && team !== 1) {
      blockers.push(blocker("board_side_mapping_unknown",
        `Board side ${side} must map explicitly to OCGCore team 0 or 1.`, { side }));
    }
  }

  const cards = [];
  const occupied = new Set();
  const observedField = state.field ?? {};
  const knownObserved = [];
  for (const slot of Object.values(observedField)) {
    if (!slot?.occupied) continue;
    if (!slot.card?.identityKnown || slot.card.cardCode == null) {
      blockers.push(blocker("observed_field_card_identity_unknown",
        "An occupied DOM field slot has no public card identity; its code will not be guessed.",
        { slotId: slot.id }));
      continue;
    }
    knownObserved.push(slot);
  }

  for (const item of inventory?.cards ?? []) {
    const team = item?.team;
    if (team !== 0 && team !== 1) {
      blockers.push(blocker("card_team_unknown", "Every imported card needs an explicit OCGCore team.", { card: item }));
      continue;
    }
    const required = ["code", "location", "sequence", "position"];
    const missing = required.filter(key => !finiteInteger(item?.[key]));
    if (missing.length) {
      blockers.push(blocker("card_instance_incomplete",
        "A card instance is missing an exact code, location, sequence or position.",
        { team, missing }));
      continue;
    }
    if (item.code <= 0) {
      blockers.push(blocker("invalid_card_identity", "Card code must be a positive known passcode.", { team, cardCode: item.code }));
      continue;
    }
    if (item.identityKnown !== true ||
        typeof item.identityProvenance !== "string" ||
        item.identityProvenance.trim() === "" ||
        ["unknown", "inferred", "placeholder", "fabricated"].includes(item.identityProvenance.toLowerCase())) {
      blockers.push(blocker("card_identity_not_evidenced",
        "Every imported card identity needs explicit evidence; hidden or unknown cards cannot be assigned guessed passcodes.",
        { team, cardCode: item.code, identityProvenance: item.identityProvenance ?? null }));
      continue;
    }
    if (!Object.values(locations ?? {}).includes(item.location)) {
      blockers.push(blocker("unknown_card_location", "Card location is not one of the pinned OCGCore location constants.", { team, location: item.location }));
      continue;
    }
    if (!Object.values(positions ?? {}).includes(item.position)) {
      blockers.push(blocker("unknown_card_position", "Card position is not one of the pinned OCGCore position constants.", { team, position: item.position }));
      continue;
    }
    if (item.sequence < 0 || (item.controller !== undefined && item.controller !== 0 && item.controller !== 1)) {
      blockers.push(blocker("invalid_card_slot", "Card sequence/controller is outside the supported two-team model.", { team, sequence: item.sequence, controller: item.controller }));
      continue;
    }
    const key = `${team}:${item.location}:${item.sequence}`;
    if (occupied.has(key)) {
      blockers.push(blocker("duplicate_zone_slot",
        "Two card instances claim the same team/location/sequence slot.", { team, location: item.location, sequence: item.sequence }));
      continue;
    }
    occupied.add(key);
    cards.push({
      team,
      duelist: finiteInteger(item.duelist) ? item.duelist : duelist,
      code: item.code,
      controller: finiteInteger(item.controller) ? item.controller : team,
      location: item.location,
      sequence: item.sequence,
      position: item.position,
    });
  }

  if (Array.isArray(inventory?.cards)) {
    for (const team of [0, 1]) {
      const deckCount = inventory.cards.filter(card => card.team === team && card.location === locations?.DECK).length;
      const outsideRange = deckCount < deckSizeRange[0] || deckCount > deckSizeRange[1];
      if ((expectedDeckSize !== null && deckCount !== expectedDeckSize) || outsideRange) {
        blockers.push(blocker("deck_size_mismatch",
          expectedDeckSize !== null
            ? `Team ${team} has ${deckCount} deck cards; expected exactly ${expectedDeckSize}.`
            : `Team ${team} has ${deckCount} deck cards; expected ${deckSizeRange[0]}-${deckSizeRange[1]}.`,
          { team, actual: deckCount, expected: expectedDeckSize, allowedRange: deckSizeRange }));
      }
    }
  }

  // Cross-check public DOM identities against the purported complete inventory.
  for (const slot of knownObserved) {
    const match = slot.id?.match(/^game-field-(player|opponent)-(monster|spell)(\d+)$/);
    if (!match) {
      blockers.push(blocker("observed_slot_mapping_unsupported",
        "This occupied slot (including shared Extra Monster Zones and aggregate piles) has no verified OCGCore slot mapping.",
        { slotId: slot.id }));
      continue;
    }
    const side = match[1];
    const kind = match[2];
    const team = teamByBoardSide[side];
    const location = kind === "monster" ? locations?.MZONE : locations?.SZONE;
    const sequence = Number(match[3]) - 1;
    const found = inventory?.cards?.some(card =>
      card.team === team && card.location === location && card.sequence === sequence &&
      card.code === Number(slot.card.cardCode));
    if (!found) {
      blockers.push(blocker("observed_card_inventory_mismatch",
        "The complete inventory does not contain the same known card in the observed field slot.",
        { slotId: slot.id, team, code: slot.card.cardCode, location, sequence }));
    }
    if (slot.position == null) {
      blockers.push(blocker("observed_card_position_unknown",
        "The current DOM observer does not capture face-up/face-down and battle position reliably.",
        { slotId: slot.id }));
    } else if (found) {
      const item = inventory.cards.find(card => card.team === team &&
        card.location === location && card.sequence === sequence);
      if (item.position !== slot.position) {
        blockers.push(blocker("observed_card_position_mismatch",
          "The inventory position conflicts with the observed card position.", { slotId: slot.id }));
      }
    }
  }

  for (const side of SIDES) {
    const hand = state.hands?.[side];
    if (!hand) continue;
    const team = teamByBoardSide[side];
    const observedCodes = (hand.knownCardCodes ?? []).map(Number).sort((a, b) => a - b);
    const importedCodes = (inventory?.cards ?? [])
      .filter(card => card.team === team && card.location === locations?.HAND)
      .map(card => card.code).sort((a, b) => a - b);
    if (hand.unknownCount > 0) {
      blockers.push(blocker("unknown_hand_cards",
        "Unknown hand identities are preserved as unknown and cannot be inserted as fabricated cards.",
        { side, count: hand.unknownCount }));
    }
    if (Number.isInteger(hand.count) && hand.count !== importedCodes.length) {
      blockers.push(blocker("hand_count_mismatch",
        "The complete inventory hand count does not match the observed hand count.",
        { side, observed: hand.count, imported: importedCodes.length }));
    }
    if (JSON.stringify(observedCodes) !== JSON.stringify(importedCodes)) {
      blockers.push(blocker("hand_identity_not_reconciled",
        "The exact known hand passcodes do not match the imported hand inventory.",
        { side, observedCodes, importedCodes }));
    }
  }

  const uniqueBlockers = [...new Map(blockers.map(item => [
    JSON.stringify([item.code, item.team ?? null, item.zone ?? null, item.slotId ?? null, item.side ?? null]),
    item,
  ])).values()];

  return {
    schemaVersion: 1,
    status: uniqueBlockers.length === 0 ? "ready" : "blocked",
    importMode: "pre_duel_only",
    cards: uniqueBlockers.length === 0 ? cards : [],
    startingLifePoints: { 0: lp?.[0] ?? null, 1: lp?.[1] ?? null },
    completeness: {
      inventory: inventory?.complete === true,
      inventoryProvenance: inventory?.provenance ?? null,
      zones: REQUIRED_ZONES,
      publicFieldCrossCheck: true,
      hiddenIdentitiesInvented: false,
      historyRestored: false,
    },
    blockers: uniqueBlockers,
    limitations: [
      "This initializes a new duel before startDuel; it does not attach to or rewind a live Dueling Nexus duel.",
      "Current turn, phase, active chain, resolved persistent effects and effect-use counters are not restored.",
      "Unknown hand/deck/card identities are never replaced with placeholder cards.",
      "Shared Extra Monster Zone ownership and aggregate pile contents require an exact external inventory mapping.",
    ],
  };
}

/** Apply only a fully validated plan; never partially initialize a duel. */
export function initializeOcgcoreFromSnapshot(session, plan, { configuredStartingLifePoints } = {}) {
  if (!session || typeof session.addCard !== "function" || typeof session.start !== "function") {
    throw new TypeError("A created OCGCore session adapter is required");
  }
  if (!plan || plan.schemaVersion !== 1) throw new TypeError("A version 1 OCGCore import plan is required");
  if (plan.status !== "ready" || plan.blockers?.length) {
    const codes = (plan.blockers ?? []).map(item => item.code).join(", ");
    throw new Error("Refusing partial or unsupported OCGCore snapshot import: " + (codes || "plan is not ready"));
  }
  if (!configuredStartingLifePoints ||
      configuredStartingLifePoints[0] !== plan.startingLifePoints[0] ||
      configuredStartingLifePoints[1] !== plan.startingLifePoints[1]) {
    throw new Error("OCGCore duel options starting LP do not match the validated snapshot plan");
  }
  try {
    for (const card of plan.cards) session.addCard(card);
    session.start();
    return { status: "initialized", cardsAdded: plan.cards.length, importMode: plan.importMode };
  } catch (error) {
    // A failed add/start leaves an unusable partially populated handle. Destroy
    // it rather than allowing callers to continue with a truncated snapshot.
    if (typeof session.destroy === "function") {
      try { session.destroy(); } catch { /* preserve the original failure */ }
    }
    throw error;
  }
}
