/**
 * Conservative correlation between Event Log movement observations and DOM diffs.
 *
 * A match means the same resolved card identity appears to move between the
 * observed zones. It does not prove effect causality or resolution timing.
 */

function normalizeZone(value) {
  if (!value) return null;
  const text = String(value).trim().toLowerCase();
  if (text.includes("hand")) return "hand";
  if (text.includes("monster zone")) return "monster zone";
  if (text.includes("spell") || text.includes("trap")) return "spell & trap zone";
  if (text.includes("banish")) return "banishment";
  if (text.includes("grave")) return "graveyard";
  if (text.includes("deck")) return text.includes("extra") ? "extra deck" : "deck";
  return text;
}

function cardCodeFor(name, resolver) {
  if (!name || !resolver) return null;
  const value = typeof resolver === "function" ? resolver(name) : resolver[name];
  return value == null ? null : String(value);
}

function collectDomTransitions(domEvent) {
  const byCode = new Map();
  for (const change of domEvent?.changes ?? []) {
    if (change.type !== "field" && change.type !== "hand") continue;
    const before = change.before;
    const after = change.after;
    const codeBefore = before?.cardCode ?? null;
    const codeAfter = after?.cardCode ?? null;

    if (codeBefore && codeBefore !== codeAfter) {
      const entry = byCode.get(String(codeBefore)) ?? { cardCode: String(codeBefore), from: [], to: [] };
      entry.from.push(normalizeZone(before.zone ?? (change.type === "hand" ? "hand" : null)));
      byCode.set(String(codeBefore), entry);
    }
    if (codeAfter && codeAfter !== codeBefore) {
      const entry = byCode.get(String(codeAfter)) ?? { cardCode: String(codeAfter), from: [], to: [] };
      entry.to.push(normalizeZone(after.zone ?? (change.type === "hand" ? "hand" : null)));
      byCode.set(String(codeAfter), entry);
    }
  }
  return [...byCode.values()];
}

/**
 * @param {object} domEvent Output from diff/observeDuelingNexus.
 * @param {Array<object>} eventLogEvents Parsed by parseEventLog.
 * @param {object|function} cardCodeResolver Maps exact Event Log card names to passcodes.
 */
export function correlateDomWithEventLog(domEvent, eventLogEvents, cardCodeResolver) {
  const domTransitions = collectDomTransitions(domEvent);
  const correlated = [];
  const unmatchedDom = [];
  const unresolvedEvents = [];

  for (const transition of domTransitions) {
    const candidates = (eventLogEvents ?? []).filter(event => {
      if (!event.movement) return false;
      const code = cardCodeFor(event.movement.card, cardCodeResolver);
      if (code !== transition.cardCode) return false;
      const from = normalizeZone(event.movement.from);
      const to = normalizeZone(event.movement.to);
      return (!from || transition.from.includes(from)) &&
        (!to || transition.to.includes(to)) &&
        Boolean(from || to);
    });

    if (candidates.length === 1) {
      correlated.push({
        cardCode: transition.cardCode,
        event: candidates[0],
        dom: transition,
        relation: "identity_and_zone_transition_match",
        causalCertainty: "not_established",
      });
    } else if (candidates.length > 1) {
      unresolvedEvents.push({
        cardCode: transition.cardCode,
        candidateEventIndexes: candidates.map(event => event.index),
        reason: "multiple_event_log_movements_match",
      });
    } else {
      unmatchedDom.push(transition);
    }
  }

  return {
    correlated,
    unmatchedDom,
    unresolvedEvents,
    limitations: [
      "Card-name-to-passcode resolution must be supplied by a trusted card database.",
      "A zone-transition match does not establish effect causality or exact event timing.",
      "Unknown identities and unobserved intermediate DOM states remain unmatched.",
    ],
  };
}
