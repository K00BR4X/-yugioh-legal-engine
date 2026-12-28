import { createEffectRuntimeState, applyEffectRuntimeEvent } from "./effect-runtime.mjs";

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
    // Preserve raw rendered CSS as evidence; never normalize it into game position.
    presentation: source.presentation == null ? null : clone(source.presentation),
  };
}

export function createDuelState() {
  return {
    schemaVersion: 1,
    snapshotCount: 0,
    lastObservedAt: null,
    duel: {
      stage: "unknown",
      turn: null, turnPlayer: null, phase: null, winner: null, ruleset: null,
      chain: { status: "unknown", links: [], provenance: "not_yet_reconstructed" },
      decisionWindow: { status: "unknown", candidates: [] },
    },
    players: {
      player: { label: null, lifePoints: null },
      opponent: { label: null, lifePoints: null },
      lifePointObservations: [],
      lifePointChanges: [],
    },
    field: {},
    cardInstances: {},
    nextInstanceSequence: 1,
    hands: {
      player: { count: 0, knownCardCodes: [], unknownCount: 0 },
      opponent: { count: 0, knownCardCodes: [], unknownCount: 0 },
    },
    effectRuntime: createEffectRuntimeState(),
    effectLedger: {
      activations: [],
      chainObservations: [],
      negations: [],
      targets: [],
      cardStateChanges: [],
      persistentEffects: [],
      restrictions: [],
      usageCounts: [],
      completeness: "observed_events_only",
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
  const previousField = state.field ?? {};
  const occupiedNext = snapshot.field.filter(zone => zone?.id && zone.occupied === true);
  const outgoingByCode = new Map();
  const incomingByCode = new Map();
  for (const [id, slot] of Object.entries(previousField)) {
    const code = slot.card?.cardCode;
    if (slot.occupied && code != null) {
      const list = outgoingByCode.get(String(code)) ?? [];
      const remains = occupiedNext.some(zone => zone.id === id && zone.cardCode != null && String(zone.cardCode) === String(code));
      if (!remains) list.push(id);
      outgoingByCode.set(String(code), list);
    }
  }
  for (const zone of occupiedNext) {
    if (zone.cardCode == null) continue;
    const code = String(zone.cardCode);
    const list = incomingByCode.get(code) ?? [];
    const old = previousField[zone.id];
    if (!old?.occupied || old.card?.cardCode == null || String(old.card.cardCode) !== code) list.push(zone.id);
    incomingByCode.set(code, list);
  }
  const assigned = new Map();
  const usedInstances = new Set();
  for (const zone of occupiedNext) {
    const old = previousField[zone.id];
    if (!old?.occupied || !old.card?.instanceId) continue;
    const oldCode = old.card.cardCode == null ? null : String(old.card.cardCode);
    const newCode = zone.cardCode == null ? null : String(zone.cardCode);
    if (oldCode === newCode || oldCode === null || newCode === null) {
      assigned.set(zone.id, old.card.instanceId);
      usedInstances.add(old.card.instanceId);
    }
  }
  for (const [code, outgoing] of outgoingByCode) {
    const incoming = incomingByCode.get(code) ?? [];
    if (outgoing.length !== 1 || incoming.length !== 1) continue;
    const oldSlot = previousField[outgoing[0]];
    const target = incoming[0];
    if (!oldSlot?.card?.instanceId || assigned.has(target) || usedInstances.has(oldSlot.card.instanceId)) continue;
    assigned.set(target, oldSlot.card.instanceId);
    usedInstances.add(oldSlot.card.instanceId);
  }

  for (const zone of snapshot.field) {
    if (!zone?.id) continue;
    nextField[zone.id] = {
      id: zone.id,
      boardSide: zone.boardSide ?? null,
      zone: zone.zone ?? "Unknown",
      slotIndex: Number.isInteger(zone.slotIndex) ? zone.slotIndex : null,
      geometry: zone.geometry == null ? null : clone(zone.geometry),
      // The observed DOM IDs identify a slot, but the shared physical-column
      // convention for both board sides has not yet been verified.
      column: null,
      occupied: zone.occupied === true,
      card: (() => {
        const observation = cardObservation({ occupied: zone.occupied === true, cardCode: zone.cardCode, identityKnown: zone.identityKnown, visualBack: zone.visualBack, presentation: zone.presentation });
        if (!observation) return null;
        let instanceId = assigned.get(zone.id);
        if (!instanceId) {
          instanceId = `card-instance-${state.nextInstanceSequence++}`;
          state.cardInstances[instanceId] = { instanceId, firstSeenSnapshot: state.snapshotCount + 1, identityKey: observation.cardCode, identityCertainty: observation.identityKnown ? "visible_passcode" : "anonymous_slot_observation", history: [], transitions: [] };
        }
        observation.instanceId = instanceId;
        const instance = state.cardInstances[instanceId];
        if (observation.cardCode != null) { instance.identityKey = observation.cardCode; instance.identityCertainty = "visible_passcode"; }
        const previousLocation = instance.currentLocation ?? null;
        if (previousLocation && previousLocation !== zone.id) instance.transitions.push({ snapshot: state.snapshotCount + 1, from: previousLocation, to: zone.id, certainty: "unique_visible_passcode_transition" });
        instance.currentLocation = zone.id;
        instance.lastSeenSnapshot = state.snapshotCount + 1;
        instance.history.push({ snapshot: state.snapshotCount + 1, location: zone.id, cardCode: observation.cardCode });
        return observation;
      })(),
      stats: Array.isArray(zone.stats) ? [...zone.stats] : [],
      provenance: "dueling_nexus_rendered_dom",
    };
  }
  for (const instance of Object.values(state.cardInstances)) {
    if (instance.currentLocation && nextField[instance.currentLocation]?.card?.instanceId !== instance.instanceId) {
      const from = instance.currentLocation;
      instance.transitions.push({ snapshot: state.snapshotCount + 1, from, to: null, certainty: "observed_field_departure_destination_unknown" });
      instance.currentLocation = null;
    }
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
  state.players.lifePointObservations = (snapshot.lifePoints ?? []).map(item => clone(item));
  for (const observation of state.players.lifePointObservations) {
    if ((observation.side === "player" || observation.side === "opponent") &&
        Number.isInteger(observation.value) && observation.value >= 0) {
      state.players[observation.side].lifePoints = observation.value;
    }
  }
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
  // Merge explicit timeline facts only; unknown baselines remain unknown.
  for (const key of ["turn", "turnPlayer", "phase", "winner"]) {
    if (evidence[key] != null) state.duel[key] = evidence[key];
  }
  for (const loss of evidence.lifePointLosses ?? []) {
    const eventKey = String(loss.line ?? "?") + "|" + String(loss.player ?? "?") + "|" + loss.amount;
    if (!state.players.lifePointChanges.some(item => item.eventKey === eventKey)) {
      state.players.lifePointChanges.push({ ...loss, eventKey, direction: "loss", provenance: "dueling_nexus_event_log" });
    }
  }
  const appendUnique = (target, items, keyOf) => {
    const seen = new Set(target.map(keyOf));
    for (const item of items ?? []) {
      const key = keyOf(item);
      if (!seen.has(key)) { target.push(item); seen.add(key); }
    }
  };
  const eventKey = item => String(item.line ?? "?") + "|" + String(item.raw ?? item.name ?? item.card ?? "");
  appendUnique(state.eventEvidence.zoneMovements, evidence.zoneMovements, eventKey);
  appendUnique(state.eventEvidence.knownCardMentions, evidence.knownCards, eventKey);
  appendUnique(state.eventEvidence.anonymousObservations, evidence.anonymousObservations, eventKey);
  appendUnique(state.eventEvidence.ambiguities, evidence.ambiguities, eventKey);

  const effectKey = item => String(item.line ?? "?") + "|" + String(item.raw ?? "");
  const effects = evidence.effectObservations ?? {};
  appendUnique(state.effectLedger.activations, effects.activations, effectKey);
  appendUnique(state.effectLedger.chainObservations, effects.chainObservations, effectKey);
  appendUnique(state.effectLedger.negations, effects.negations, effectKey);
  appendUnique(state.effectLedger.targets, effects.targets, effectKey);
  appendUnique(state.effectLedger.cardStateChanges, effects.cardStateChanges, effectKey);
  // No persistent effect, restriction or once-per-turn usage is asserted
  // unless a future rules-backed interpreter can establish its scope.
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
  const correlationKey = item => [
    item.cardCode ?? "",
    item.movement?.line ?? "",
    ...(item.observedSlots ?? []).map(slot => `${slot.direction}:${slot.id}`).sort(),
  ].join("|");
  const knownCorrelations = new Set(state.eventEvidence.domEventCorrelations.map(correlationKey));
  for (const correlation of correlationResult.correlated) {
    const key = correlationKey(correlation);
    if (knownCorrelations.has(key)) continue;
    knownCorrelations.add(key);
    const fromSlot = correlation.observedSlots?.find(slot => slot.direction === "from");
    const toSlot = correlation.observedSlots?.find(slot => slot.direction === "to");
    let linkedInstances = [];
    if (fromSlot && toSlot) {
      linkedInstances = Object.values(state.cardInstances).filter(instance =>
        instance.identityKey === String(correlation.cardCode) &&
        (instance.transitions ?? []).some(transition =>
          transition.from === fromSlot.id && transition.to === toSlot.id
        )
      );
    }
    if (linkedInstances.length === 1) {
      state.eventEvidence.domEventCorrelations.push({
        ...correlation,
        instanceId: linkedInstances[0].instanceId,
        instanceLinkCertainty: "unique_instance_slot_transition_match",
      });
    } else {
      state.eventEvidence.domEventCorrelations.push({
        ...correlation,
        instanceId: null,
        instanceLinkCertainty: "not_established",
      });
      if (fromSlot && toSlot) {
        state.eventEvidence.unresolvedCorrelations.push({
          cardCode: correlation.cardCode,
          candidateLines: [correlation.movement?.line].filter(Number.isInteger),
          candidateInstanceIds: linkedInstances.map(instance => instance.instanceId),
          reason: linkedInstances.length ? "multiple_instance_transitions_match" : "no_instance_transition_matches_observed_slots",
        });
      }
    }
  }
  const unresolvedKey = item => [
    item.cardCode ?? "",
    (item.candidateLines ?? []).join(","),
    item.reason ?? "",
  ].join("|");
  const knownUnresolved = new Set(state.eventEvidence.unresolvedCorrelations.map(unresolvedKey));
  for (const item of correlationResult.unresolvedEvents) {
    const key = unresolvedKey(item);
    if (!knownUnresolved.has(key)) {
      state.eventEvidence.unresolvedCorrelations.push(item);
      knownUnresolved.add(key);
    }
  }
  return state;
}


/** Apply one normalized rules-adapter lifecycle event to the canonical duel state. */
export function appendEffectRuntimeEvent(previousState, event) {
  if (!previousState) throw new TypeError("An accumulator state is required");
  const state = clone(previousState);
  state.effectRuntime = applyEffectRuntimeEvent(state.effectRuntime, event);
  return state;
}
