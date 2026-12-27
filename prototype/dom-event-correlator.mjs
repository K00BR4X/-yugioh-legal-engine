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
  if (text.includes("extra monster zone")) return "extra monster zone";
  if (text.includes("monster zone")) return "monster zone";
  if (text.includes("spell") || text.includes("trap")) return "spell & trap zone";
  if (text.includes("banish")) return "banishment";
  if (text.includes("grave")) return "graveyard";
  if (text.includes("extra")) return "extra deck";
  if (text.includes("deck")) return "deck";
  return text;
}

function cardCodeFor(name, resolver) {
  if (!name || !resolver) return null;
  const value = typeof resolver === "function" ? resolver(name) : resolver[name];
  return value == null ? null : String(value);
}

function addTransition(map, code, direction, zone, slot = null) {
  if (!code) return;
  const key = String(code);
  const entry = map.get(key) ?? { cardCode: key, from: [], to: [], slots: [] };
  const normalized = normalizeZone(zone);
  if (normalized && !entry[direction].includes(normalized)) entry[direction].push(normalized);
  if (slot && !entry.slots.some(item => item.id === slot.id && item.direction === direction)) {
    entry.slots.push({ ...slot, direction });
  }
  map.set(key, entry);
}

function collectDomTransitions(domEvent) {
  const byCode = new Map();
  for (const change of domEvent?.changes ?? []) {
    if (change.type === "field") {
      const before = change.before;
      const after = change.after;
      if (before?.cardCode && before.cardCode !== after?.cardCode) {
        addTransition(byCode, before.cardCode, "from", before.zone, { id: change.zone, boardSide: before.boardSide ?? null, slotIndex: before.slotIndex ?? null });
      }
      if (after?.cardCode && after.cardCode !== before?.cardCode) {
        addTransition(byCode, after.cardCode, "to", after.zone, { id: change.zone, boardSide: after.boardSide ?? null, slotIndex: after.slotIndex ?? null });
      }
      continue;
    }

    if (change.type === "hand") {
      const beforeCodes = (change.before?.cards ?? []).map(card => card.cardCode).filter(Boolean);
      const afterCodes = (change.after?.cards ?? []).map(card => card.cardCode).filter(Boolean);
      const beforeCounts = countCodes(beforeCodes);
      const afterCounts = countCodes(afterCodes);
      for (const [code, count] of beforeCounts) {
        if (count > (afterCounts.get(code) ?? 0)) addTransition(byCode, code, "from", "Hand");
      }
      for (const [code, count] of afterCounts) {
        if (count > (beforeCounts.get(code) ?? 0)) addTransition(byCode, code, "to", "Hand");
      }
    }
  }
  return [...byCode.values()];
}

function countCodes(codes) {
  const counts = new Map();
  for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
  return counts;
}

/**
 * @param {object} domEvent Output from diff/observeDuelingNexus.
 * @param {Array<object>} eventLogMovements zoneMovements from reduceEventLog(input).
 * @param {object|function} cardCodeResolver Maps exact Event Log card names to passcodes.
 */
export function correlateDomWithEventLog(domEvent, eventLogMovements, cardCodeResolver) {
  const domTransitions = collectDomTransitions(domEvent);
  const correlated = [];
  const unmatchedDom = [];
  const unresolvedEvents = [];

  for (const transition of domTransitions) {
    const candidates = (eventLogMovements ?? []).filter(movement => {
      const code = cardCodeFor(movement.card, cardCodeResolver);
      if (code !== transition.cardCode) return false;
      const from = normalizeZone(movement.from);
      const to = normalizeZone(movement.to);
      // One matching endpoint can accidentally match an unrelated movement.
      return Boolean(from && to) &&
        transition.from.includes(from) &&
        transition.to.includes(to);
    });

    if (candidates.length === 1) {
      correlated.push({
        cardCode: transition.cardCode,
        movement: candidates[0],
        dom: transition,
        relation: "identity_and_zone_transition_match",
        causalCertainty: "not_established",
        observedSlots: transition.slots,
        identityKey: transition.cardCode,
      });
    } else if (candidates.length > 1) {
      unresolvedEvents.push({
        cardCode: transition.cardCode,
        candidateLines: candidates.map(movement => movement.line),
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
      "A two-endpoint zone match does not establish effect causality or exact event timing.",
      "Passcodes identify card names, not unique physical copies; identical copies require slot/time evidence to distinguish instances.",
      "Unknown identities and unobserved intermediate DOM states remain unmatched.",
    ],
  };
}
