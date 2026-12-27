import { OCG_MESSAGE } from "./ocgcore-protocol.mjs";

function int32(value) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setInt32(0, value, true);
  return out;
}
function writeU32(view, offset, value) { view.setUint32(offset, value, true); }
function concat(parts) {
  const size = parts.reduce((n, part) => n + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
function requireIndex(index, length, label) {
  if (!Number.isInteger(index) || index < 0 || index >= length) throw new RangeError(`${label} index out of range: ${index}`);
}
function requireUniqueIndices(indices, length, label) {
  if (!Array.isArray(indices)) throw new TypeError(`${label} indices must be an array`);
  const seen = new Set();
  for (const index of indices) {
    requireIndex(index, length, label);
    if (seen.has(index)) throw new RangeError(`Duplicate ${label} index: ${index}`);
    seen.add(index);
  }
}
function packIndexSelection(indices, candidateCount) {
  requireUniqueIndices(indices, candidateCount, "candidate");
  const out = new Uint8Array(8 + indices.length * 4);
  const view = new DataView(out.buffer);
  view.setInt32(0, 0, true); // response type: uint32 indices
  writeU32(view, 4, indices.length);
  indices.forEach((index, i) => writeU32(view, 8 + i * 4, index));
  return out;
}
function packPackedAction(actionType, index = 0) {
  if (!Number.isInteger(actionType) || actionType < 0 || actionType > 0xffff ||
      !Number.isInteger(index) || index < 0 || index > 0xffff) {
    throw new RangeError("Packed action type and index must be unsigned 16-bit integers");
  }
  return int32((index << 16) | actionType);
}
function packSortOrder(order, count) {
  if (!Array.isArray(order) || order.length !== count) throw new RangeError("Sort order must contain one entry per candidate");
  const seen = new Set();
  const out = new Uint8Array(count);
  order.forEach((index, i) => {
    requireIndex(index, count, "sort");
    if (seen.has(index)) throw new RangeError("Sort order must be a permutation");
    seen.add(index);
    out[i] = index;
  });
  return out;
}

/**
 * Encode only response layouts verified against the pinned OCGCore v11
 * processor implementation. This creates core response bytes, not legal
 * actions; the core remains authoritative and may reject a response.
 */
export function encodeOcgcoreSelectionResponse(request, choice) {
  if (!request?.decoded || !request.prompt || !Number.isInteger(request.opcode)) {
    throw new TypeError("A successfully decoded OCGCore selection request is required");
  }
  if (!choice || typeof choice !== "object") throw new TypeError("A response choice object is required");
  const p = request.prompt;
  switch (request.opcode) {
    case OCG_MESSAGE.SELECT_YESNO:
    case OCG_MESSAGE.SELECT_EFFECTYN:
      if (choice.value !== true && choice.value !== false) throw new TypeError("Yes/no response requires value: true or false");
      return int32(choice.value ? 1 : 0);
    case OCG_MESSAGE.SELECT_OPTION:
      requireIndex(choice.index, p.options.length, "option");
      return int32(choice.index);
    case OCG_MESSAGE.SELECT_POSITION:
      if (!p.positions.includes(choice.position)) throw new RangeError("Position is not offered by this prompt");
      return int32(choice.position);
    case OCG_MESSAGE.SELECT_CHAIN:
      if (choice.pass === true) {
        if (!p.canPass) throw new RangeError("This chain prompt is forced and cannot be passed");
        return int32(-1);
      }
      requireIndex(choice.index, p.candidates.length, "chain");
      return int32(choice.index);
    case OCG_MESSAGE.SELECT_UNSELECT_CARD: {
      if (choice.cancel === true) {
        if (!p.cancelable && !p.finishable) throw new RangeError("This prompt does not permit finishing or cancellation");
        return int32(-1);
      }
      const combinedCount = p.selectable.length + p.unselectable.length;
      requireIndex(choice.index, combinedCount, "select/unselect");
      const out = new Uint8Array(8);
      const view = new DataView(out.buffer);
      view.setInt32(0, 1, true);
      writeU32(view, 4, choice.index);
      return out;
    }
    case OCG_MESSAGE.SELECT_CARD:
    case OCG_MESSAGE.SELECT_TRIBUTE:
    case OCG_MESSAGE.SELECT_SUM: {
      if (choice.cancel === true) {
        if (!p.cancelable && !(p.kind === "card_selection" && p.min === 0) &&
            !(p.kind === "tribute_selection" && p.min === 0)) {
          throw new RangeError("This prompt does not permit cancellation");
        }
        return int32(-1);
      }
      const candidateCount = p.candidates.length;
      const indices = choice.indices;
      requireUniqueIndices(indices, candidateCount, "candidate");
      if (indices.length < (p.min ?? 0) || indices.length > (p.max ?? candidateCount)) {
        throw new RangeError("Selected candidate count violates prompt bounds");
      }
      return packIndexSelection(indices, candidateCount);
    }
    case OCG_MESSAGE.SELECT_IDLECMD: {
      const actionTypes = { summon: 0, specialSummon: 1, reposition: 2, monsterSet: 3, spellSet: 4, activate: 5, battlePhase: 6, endPhase: 7, shuffleHand: 8 };
      const type = actionTypes[choice.action];
      if (type === undefined) throw new TypeError("Unknown idle command action");
      if (type <= 5) {
        const groups = [p.actions.summon,p.actions.specialSummon,p.actions.reposition,p.actions.monsterSet,p.actions.spellSet,p.actions.activatable];
        requireIndex(choice.index, groups[type].length, "idle action");
      } else if (type === 6 && !p.phaseChoices.toBattlePhase) throw new RangeError("Battle Phase is not offered");
      else if (type === 7 && !p.phaseChoices.toEndPhase) throw new RangeError("End Phase is not offered");
      else if (type === 8 && !p.shuffleHand) throw new RangeError("Shuffle is not offered");
      return packPackedAction(type, choice.index ?? 0);
    }
    case OCG_MESSAGE.SELECT_BATTLECMD: {
      const types = { activate: 0, attack: 1, main2: 2, endPhase: 3 };
      const type = types[choice.action];
      if (type === undefined) throw new TypeError("Unknown battle command action");
      if (type === 0) requireIndex(choice.index, p.actions.activatable.length, "battle effect");
      else if (type === 1) requireIndex(choice.index, p.actions.attackable.length, "attacker");
      else if (type === 2 && !p.phaseChoices.toMain2) throw new RangeError("Main Phase 2 is not offered");
      else if (type === 3 && !p.phaseChoices.toEndPhase) throw new RangeError("End Phase is not offered");
      return packPackedAction(type, choice.index ?? 0);
    }
    case OCG_MESSAGE.SELECT_PLACE:
    case OCG_MESSAGE.SELECT_DISFIELD: {
      if (!Array.isArray(choice.slots) || choice.slots.length !== p.count) {
        throw new RangeError("Placement response must contain exactly the requested number of slots");
      }
      const seen = new Set();
      const bytes = [];
      for (const slot of choice.slots) {
        const candidate = p.candidates.find(c => c.controller === slot.controller &&
          c.location === slot.location && c.sequence === slot.sequence);
        if (!candidate) throw new RangeError("Selected placement is not available in this prompt");
        const key = `${slot.controller}:${slot.location}:${slot.sequence}`;
        if (seen.has(key)) throw new RangeError("Duplicate placement slot");
        seen.add(key);
        bytes.push(slot.controller, slot.location, slot.sequence);
      }
      return Uint8Array.from(bytes);
    }
    case OCG_MESSAGE.SELECT_COUNTER: {
      if (!Array.isArray(choice.amounts) || choice.amounts.length !== p.candidates.length) {
        throw new RangeError("Counter response needs one amount per candidate card");
      }
      let total = 0;
      const out = new Uint8Array(choice.amounts.length * 2);
      const view = new DataView(out.buffer);
      choice.amounts.forEach((amount, i) => {
        if (!Number.isInteger(amount) || amount < 0 || amount > p.candidates[i].availableCounters || amount > 0x7fff) {
          throw new RangeError("Counter allocation exceeds an available card count");
        }
        total += amount;
        view.setInt16(i * 2, amount, true);
      });
      if (total !== p.count) throw new RangeError("Counter allocation must equal the requested total");
      return out;
    }
    case OCG_MESSAGE.SORT_CARD:
    case OCG_MESSAGE.SORT_CHAIN:
      if (choice.cancel === true) return Uint8Array.of(0xff);
      return packSortOrder(choice.order, p.cards.length);
    default:
      throw new Error(`Response encoder is not implemented for opcode ${request.opcode}`);
  }
}
