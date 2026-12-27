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
  };
}

function extractMovement(raw) {
  const m = raw.match(/^\[([^\]]+)\]: (.+?) was (?:sent|added|banished|returned|Summoned|Set|activated|chained) from (.+?)(?: to (.+?))?(?: \(chain \d+\))?$/);
  if (!m) return null;
  const [, actor, card, from, explicitTo] = m;
  const verb = raw.match(/ was (sent|added|banished|returned|Summoned|Set|activated|chained) from /)?.[1] ?? null;
  const destination = explicitTo ?? ({
    sent: "Graveyard",
    banished: "Banishment",
    returned: null,
    added: null,
    Summoned: "Monster Zone",
    Set: null,
    activated: "Spell & Trap Zone",
    chained: null,
  })[verb];
  return {
    actor,
    card,
    verb,
    from,
    to: destination,
    destinationExplicit: explicitTo !== undefined,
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
  if (event.type === "activation_or_chain" || event.type === "chain_summary") {
    state.ambiguities.push({
      kind: "chain_relation_not_resolved",
      line: event.index,
      visibleChainNumber: event.chainNumber,
      raw,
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
