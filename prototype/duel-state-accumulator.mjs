/**
 * Conservative accumulator for observed Dueling Nexus board snapshots.
 *
 * DOM snapshots are authoritative only for rendered occupancy, visible passcodes,
 * and physical slot IDs. Event Log movements remain a separate evidence ledger:
 * they are not applied to the board without a verified temporal/identity match.
 */

function clone(value) {
  return structuredClone(value);
}

function cardObservation(source) {
  if (!source?.occupied) return null;
  return {
    occupied: true,
    cardCode: source.cardCode == null ? null : String(source.cardCode),
    identityKnown: source.cardCode != null && source.identityKnown === true,
    visualBack: source.visualBack === true,
  };
}

export function createDuelState() {
  return {
    schemaVersion: 1,
    snapshotCount: 0,
    lastObservedAt: null,
    field: {},
    hands: {
      player: { count: 0, knownCardCodes: [], unknownCount: 0 },
      opponent: { count: 0, knownCardCodes: [], unknownCount: 0 },
    },
    eventEvidence: {
      zoneMovements: [],
      knownCardMentions: [],
      anonymousObservations: [],
      ambiguities: [],
      domEventCorrelations: [],
      unresolvedCorrelations: [],
    },
    provenance: {
      field: "dueling_nexus_rendered_dom",
      hands: "dueling_nexus_rendered_dom",
      eventEvidence: "dueling_nexus_event_log",
      columnMapping: "unverified",
    },
  };
}

/** Apply one normalized readDuelingNexusSnapshot result to an accumulator. */
export function applyDomSnapshot(previousState, snapshot, observedAt = null) {
  if (!snapshot || !Array.isArray(snapshot.field) || !Array.isArray(snapshot.hands)) {
    throw new TypeError("A normalized Dueling Nexus snapshot is required");
  }
  const state = clone(previousState ?? createDuelState());
  const nextField = {};

  for (const zone of snapshot.field) {
    if (!zone?.id) continue;
    nextField[zone.id] = {
      id: zone.id,
      boardSide: zone.boardSide ?? null,
      zone: zone.zone ?? "Unknown",
      slotIndex: Number.isInteger(zone.slotIndex) ? zone.slotIndex : null,
      // The observed DOM IDs identify a slot, but the shared physical-column
      // convention for both board sides has not yet been verified.
      column: null,
      occupied: zone.occupied === true,
      card: cardObservation({
        occupied: zone.occupied === true,
        cardCode: zone.cardCode,
        identityKnown: zone.identityKnown,
        visualBack: zone.visualBack,
      }),
      stats: Array.isArray(zone.stats) ? [...zone.stats] : [],
      provenance: "dueling_nexus_rendered_dom",
    };
  }

  const nextHands = {};
  for (const side of ["player", "opponent"]) {
    const hand = snapshot.hands.find(item => item.side === side);
    const cards = hand?.cards ?? [];
    const knownCardCodes = cards
      .filter(card => card?.cardCode != null && card.identityKnown === true)
      .map(card => String(card.cardCode));
    nextHands[side] = {
      count: Number.isInteger(hand?.count) ? hand.count : cards.length,
      knownCardCodes,
      unknownCount: Math.max(0, (Number.isInteger(hand?.count) ? hand.count : cards.length) - knownCardCodes.length),
      provenance: "dueling_nexus_rendered_dom",
    };
  }

  state.field = nextField;
  state.hands = nextHands;
  state.snapshotCount += 1;
  state.lastObservedAt = observedAt;
  return state;
}

/**
 * Append Event Log-derived evidence without treating mentions as current
 * inventory or applying unverified movements to the DOM-derived board.
 */
export function appendEventEvidence(previousState, reduction) {
  if (!previousState || !reduction?.state) {
    throw new TypeError("An accumulator state and Event Log reduction are required");
  }
  const state = clone(previousState);
  const evidence = reduction.state;
  state.eventEvidence.zoneMovements.push(...(evidence.zoneMovements ?? []));
  state.eventEvidence.knownCardMentions.push(...(evidence.knownCards ?? []));
  state.eventEvidence.anonymousObservations.push(...(evidence.anonymousObservations ?? []));
  state.eventEvidence.ambiguities.push(...(evidence.ambiguities ?? []));
  return state;
}

/**
 * Preserve DOM/Event Log matches as linked evidence. These matches do not
 * rewrite current board slots: the current snapshot remains the authority for
 * occupancy, and a correlation alone does not prove exact timing or causality.
 */
export function appendCorrelationEvidence(previousState, correlationResult) {
  if (!previousState || !correlationResult ||
      !Array.isArray(correlationResult.correlated) ||
      !Array.isArray(correlationResult.unresolvedEvents)) {
    throw new TypeError("An accumulator state and correlation result are required");
  }
  const state = clone(previousState);
  state.eventEvidence.domEventCorrelations.push(...correlationResult.correlated);
  state.eventEvidence.unresolvedCorrelations.push(...correlationResult.unresolvedEvents);
  return state;
}
