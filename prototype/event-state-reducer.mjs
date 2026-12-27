import { parseEventLog } from "./event-log-parser.mjs";

/**
 * Conservative, event-sourced observation reducer.
 * It records only facts explicitly present in the Event Log. It is not a
 * simulator: it does not infer effect resolution, card legality or hidden zones.
 */
function emptyState() {
  return {
    turn: null,
    turnPlayer: null,
    phase: null,
    winner: null,
    lifePointLosses: [],
    attacks: [],
    observations: [],
    zoneMovements: [],
    knownCards: [],
    anonymousObservations: [],
    ambiguities: [],
    unsupported: [],
    effectObservations: {
      activations: [],
      chainObservations: [],
      negations: [],
      targets: [],
      cardStateChanges: [],
    },
  };
}

function extractMovement(raw) {
  const m = raw.match(/^\[([^\]]+)\]: (.+?) was (?:sent|added|banished|returned|Summoned|Set|activated) from (.+?)(?: to (.+?))?(?: \(chain \d+\))?$/);
  if (!m) return null;
  const [, actor, card, rawFrom, explicitTo] = m;
  const from = rawFrom.replace(/^the\s+/i, "");
  const verb = raw.match(/ was (sent|added|banished|returned|Summoned|Set|activated|chained) from /)?.[1] ?? null;
  const inferredDestinations = {
    banished: "Banishment",
    Summoned: "Monster Zone",
  };
  const normalizedExplicitTo = explicitTo?.replace(/^the\s+/i, "") ?? undefined;
  const destination = normalizedExplicitTo ?? inferredDestinations[verb] ?? null;
  const location = (zone, explicit) => zone == null ? null : ({
    zone,
    slotIndex: null,
    column: null,
    boardSide: null,
    zoneExplicit: explicit,
    slotKnown: false,
    columnKnown: false,
    certainty: "zone_observed_slot_unknown",
  });
  return {
    actor,
    card,
    verb,
    from,
    to: destination,
    fromLocation: location(from, true),
    toLocation: location(destination, normalizedExplicitTo !== undefined),
    destinationExplicit: normalizedExplicitTo !== undefined,
    certainty: "observed_text",
  };
}

function applyEvent(state, event) {
  const raw = event.raw;

  if (event.type === "turn") {
    state.turn = event.turn;
    state.turnPlayer = event.turnPlayer;
  } else if (event.type === "phase") {
    state.phase = event.phase;
  } else if (event.type === "duel_ended") {
    state.winner = event.winner;
  } else if (event.type === "life_point_loss") {
    state.lifePointLosses.push({ player: event.actor, amount: event.amount, line: event.index });
  } else if (event.type === "direct_attack") {
    state.attacks.push({
      attackerPlayer: event.actor,
      card: event.card,
      targetPlayer: event.targetPlayer,
      line: event.index,
    });
  }

  const movement = extractMovement(raw);
  if (movement) state.zoneMovements.push({ ...movement, line: event.index });

  if (event.card && !["[A card]"].includes(event.card) &&
      !["target", "negation", "chain_summary", "effect_choice"].includes(event.type)) {
    state.knownCards.push({
      name: event.card,
      actor: event.actor,
      eventType: event.type,
      line: event.index,
    });
  }
  if (event.card === "[A card]" || event.type === "anonymous_draw" || event.type === "draw_count") {
    state.anonymousObservations.push({
      actor: event.actor,
      type: event.type,
      count: event.count ?? null,
      line: event.index,
      raw,
    });
  }
  if (event.type === "activation_or_chain") {
    state.effectObservations.activations.push({
      line: event.index, actor: event.actor, card: event.card,
      visibleChainNumber: event.chainNumber, status: "activation_or_chain_observed",
      raw, provenance: "dueling_nexus_event_log",
      resolution: "unknown",
    });
    state.effectObservations.chainObservations.push({
      line: event.index, kind: "activation_or_chain",
      visibleChainNumber: event.chainNumber, raw,
      chainIdentity: null, provenance: "dueling_nexus_event_log",
    });
    state.ambiguities.push({
      kind: "chain_relation_not_resolved",
      line: event.index,
      visibleChainNumber: event.chainNumber,
      raw,
    });
  } else if (event.type === "chain_summary") {
    state.effectObservations.chainObservations.push({
      line: event.index, kind: "chain_summary",
      visibleChainNumber: event.chainNumber, card: event.card, raw,
      chainIdentity: null, provenance: "dueling_nexus_event_log",
    });
    state.ambiguities.push({
      kind: "chain_relation_not_resolved",
      line: event.index,
      visibleChainNumber: event.chainNumber,
      raw,
    });
  } else if (event.type === "negation") {
    state.effectObservations.negations.push({
      line: event.index, card: event.card, raw,
      chainNumber: event.chainNumber, meaning: "negation_marker_observed",
      provenance: "dueling_nexus_event_log",
    });
  } else if (event.type === "target") {
    state.effectObservations.targets.push({
      line: event.index, targetText: raw.slice("Target: ".length), raw,
      provenance: "dueling_nexus_event_log",
    });
  } else if (event.type === "card_state_change") {
    state.effectObservations.cardStateChanges.push({
      line: event.index, card: event.card, raw,
      stateText: raw.split(" has been changed to ").slice(1).join(" has been changed to "),
      provenance: "dueling_nexus_event_log",
    });
  }
  if (event.type === "unknown" || event.type === "player_event" ||
      event.type === "card_or_zone_event" || event.type === "activation_or_chain") {
    state.unsupported.push({ line: event.index, type: event.type, raw });
  }
  state.observations.push({ line: event.index, type: event.type, raw });
}

export function reduceEventLog(input) {
  const events = parseEventLog(input);
  const state = emptyState();
  for (const event of events) applyEvent(state, event);
  return {
    state,
    metrics: {
      eventCount: events.length,
      observationCount: state.observations.length,
      movementCount: state.zoneMovements.length,
      knownCardMentions: state.knownCards.length,
      anonymousObservationCount: state.anonymousObservations.length,
      unsupportedCount: state.unsupported.length,
      ambiguityCount: state.ambiguities.length,
    },
  };
}
