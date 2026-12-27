/**
 * Passive Dueling Nexus DOM adapter.
 *
 * Reads only rendered/public DOM state. Face-down cards represented by sleeves
 * remain occupied with cardCode=null. No hidden game internals are accessed.
 */

function classText(element) {
  const value = element?.className;
  if (typeof value === "string") return value;
  return typeof value?.baseVal === "string" ? value.baseVal : null;
}

function presentationEvidence(cardElement, image) {
  if (!cardElement) return null;
  return {
    cardClass: classText(cardElement),
    cardStyle: cardElement.getAttribute?.("style") ?? null,
    cardTransform: cardElement.style?.transform ?? null,
    imageClass: classText(image),
    imageStyle: image?.getAttribute?.("style") ?? null,
    imageTransform: image?.style?.transform ?? null,
  };
}

function cardFromElement(cardElement) {
  if (!cardElement) return null;
  const image = cardElement.querySelector(".card-image-element");
  const src = image?.getAttribute("src") ?? "";
  const match = src.match(/\/assets\/card-images\/[^/]*\/(\d+)\.jpg(?:[?#]|$)/i);
  const cardCode = match?.[1] ?? null;
  return {
    occupied: true,
    cardCode,
    identityKnown: cardCode !== null,
    image: src || null,
    // A sleeve/border image is visual decoration, not card identity.
    visualBack: src.includes("/assets/profile/Sleeves/"),
    // Raw CSS evidence only; this is not a normalized game battle position.
    presentation: presentationEvidence(cardElement, image),
  };
}

function zoneDescriptor(id) {
  const match = id.match(/^game-field-(player|opponent)-(monster|spell)(\d+)$/);
  if (match) {
    return {
      boardSide: match[1],
      zone: match[2] === "monster" ? "Monster Zone" : "Spell & Trap Zone",
      slotIndex: Number(match[3]),
    };
  }
  const special = id.match(/^game-field-(player|opponent)-(deck|extra|graveyard|banished)$/);
  if (special) {
    return {
      boardSide: special[1],
      zone: ({
        deck: "Deck",
        extra: "Extra Deck",
        graveyard: "Graveyard",
        banished: "Banishment",
      })[special[2]],
      slotIndex: null,
    };
  }
  const extra = id.match(/^game-field-extra-monster(\d+)$/);
  if (extra) {
    return { boardSide: "shared", zone: "Extra Monster Zone", slotIndex: Number(extra[1]) };
  }
  return { boardSide: null, zone: "Unknown", slotIndex: null };
}

function readZone(zoneElement) {
  const id = zoneElement.id;
  const descriptor = zoneDescriptor(id);
  const cardElement = zoneElement.querySelector(":scope > .game-field-zone-content > .game-field-card");
  const card = cardFromElement(cardElement);
  return {
    id,
    ...descriptor,
    occupied: Boolean(card),
    cardCode: card?.cardCode ?? null,
    identityKnown: card?.identityKnown ?? false,
    image: card?.image ?? null,
    visualBack: card?.visualBack ?? false,
    presentation: card?.presentation ?? null,
    stats: [...zoneElement.querySelectorAll(".game-field-stats-text")]
      .map(node => node.textContent.trim()),
  };
}

function readHand(documentRef, side) {
  const hand = documentRef.getElementById(`game-field-${side}-hand`);
  const cards = [...(hand?.querySelectorAll(":scope .game-field-zone-content > .game-field-card") ?? [])]
    .map(cardFromElement)
    .filter(Boolean);
  return { side, count: cards.length, cards };
}

/** Read a normalized snapshot from the currently rendered public board. */
export function readDuelingNexusSnapshot(documentRef = globalThis.document) {
  if (!documentRef) throw new Error("A document reference is required");
  const field = [...documentRef.querySelectorAll("td.game-field-zone[id]")]
    .map(readZone)
    .sort((a, b) => a.id.localeCompare(b.id));
  const hands = ["player", "opponent"].map(side => readHand(documentRef, side));
  return { field, hands };
}

/** Return semantic differences between two consecutive normalized snapshots. */
export function diffDuelingNexusSnapshots(before, after) {
  const changes = [];
  const previousZones = new Map(before.field.map(zone => [zone.id, zone]));
  const nextZones = new Map(after.field.map(zone => [zone.id, zone]));

  for (const id of new Set([...previousZones.keys(), ...nextZones.keys()])) {
    const previous = previousZones.get(id) ?? null;
    const next = nextZones.get(id) ?? null;
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      changes.push({ type: "field", zone: id, before: previous, after: next });
    }
  }

  const previousHands = new Map(before.hands.map(hand => [hand.side, hand]));
  const nextHands = new Map(after.hands.map(hand => [hand.side, hand]));
  for (const side of new Set([...previousHands.keys(), ...nextHands.keys()])) {
    const previous = previousHands.get(side) ?? null;
    const next = nextHands.get(side) ?? null;
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      changes.push({ type: "hand", side, before: previous, after: next });
    }
  }
  return changes;
}

/**
 * Observe rendered public state. Mutations are debounced and compared against
 * the immediately preceding committed snapshot, so old differences are not
 * emitted again on every later mutation.
 *
 * Returns { disconnect, snapshot }. Inject MutationObserver/timers for tests.
 */
export function observeDuelingNexus({
  documentRef = globalThis.document,
  MutationObserverClass = globalThis.MutationObserver,
  debounceMs = 250,
  onChange = () => {},
  setTimer = globalThis.setTimeout,
  clearTimer = globalThis.clearTimeout,
  now = () => new Date().toISOString(),
} = {}) {
  if (!documentRef || !MutationObserverClass) {
    throw new Error("document and MutationObserver are required");
  }
  const roots = [
    ...documentRef.querySelectorAll("td.game-field-zone[id]"),
    documentRef.getElementById("game-field-player-hand"),
    documentRef.getElementById("game-field-opponent-hand"),
  ].filter(Boolean);

  let committed = readDuelingNexusSnapshot(documentRef);
  let timer = null;
  let disconnected = false;

  const observer = new MutationObserverClass(() => {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      if (disconnected) return;
      const next = readDuelingNexusSnapshot(documentRef);
      const changes = diffDuelingNexusSnapshots(committed, next);
      if (changes.length) {
        const event = {
          type: "duel_dom_transition",
          observedAt: now(),
          before: committed,
          after: next,
          changes,
          provenance: "dueling_nexus_rendered_dom",
        };
        committed = next;
        onChange(event);
      }
    }, debounceMs);
  });

  for (const root of roots) {
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["src", "style", "class"],
      characterData: true,
    });
  }

  return {
    disconnect() {
      disconnected = true;
      observer.disconnect();
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    snapshot() {
      return readDuelingNexusSnapshot(documentRef);
    },
  };
}
