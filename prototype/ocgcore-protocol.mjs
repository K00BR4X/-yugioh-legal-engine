import { decodeOcgcoreSelectionMessage } from "./ocgcore-selection-decoder.mjs";

/**
 * Conservative decoder for the outer OCG_DuelGetMessage framing.
 *
 * The buffer is a sequence of little-endian uint32 length prefixes followed
 * by that many bytes. This module decodes only the envelope and first opcode.
 * Opcode-specific payloads remain opaque until a version-pinned decoder exists.
 */

export const OCG_DUEL_STATUS = Object.freeze({
  END: 0,
  AWAITING: 1,
  CONTINUE: 2,
});

export const OCG_MESSAGE = Object.freeze({
  RETRY: 1, HINT: 2, WAITING: 3, START: 4, WIN: 5,
  UPDATE_DATA: 6, UPDATE_CARD: 7, REQUEST_DECK: 8,
  SELECT_BATTLECMD: 10, SELECT_IDLECMD: 11, SELECT_EFFECTYN: 12,
  SELECT_YESNO: 13, SELECT_OPTION: 14, SELECT_CARD: 15,
  SELECT_CHAIN: 16, SELECT_PLACE: 18, SELECT_POSITION: 19,
  SELECT_TRIBUTE: 20, SORT_CHAIN: 21, SELECT_COUNTER: 22,
  SELECT_SUM: 23, SELECT_DISFIELD: 24, SORT_CARD: 25,
  SELECT_UNSELECT_CARD: 26, CONFIRM_DECKTOP: 30, CONFIRM_CARDS: 31,
  SHUFFLE_DECK: 32, SHUFFLE_HAND: 33, REFRESH_DECK: 34,
  SWAP_GRAVE_DECK: 35, SHUFFLE_SET_CARD: 36, REVERSE_DECK: 37,
  DECK_TOP: 38, SHUFFLE_EXTRA: 39, NEW_TURN: 40, NEW_PHASE: 41,
  CONFIRM_EXTRATOP: 42, MOVE: 50, POS_CHANGE: 53, SET: 54,
  SWAP: 55, FIELD_DISABLED: 56, SUMMONING: 60, SUMMONED: 61,
  SPSUMMONING: 62, SPSUMMONED: 63, FLIPSUMMONING: 64,
  FLIPSUMMONED: 65, CHAINING: 70, CHAINED: 71, CHAIN_SOLVING: 72,
  CHAIN_SOLVED: 73, CHAIN_END: 74, CHAIN_NEGATED: 75,
  CHAIN_DISABLED: 76, CARD_SELECTED: 80, RANDOM_SELECTED: 81,
  BECOME_TARGET: 83, DRAW: 90, DAMAGE: 91, RECOVER: 92, EQUIP: 93,
  LPUPDATE: 94, UNEQUIP: 95, CARD_TARGET: 96, CANCEL_TARGET: 97,
  PAY_LPCOST: 100, ADD_COUNTER: 101, REMOVE_COUNTER: 102,
  ATTACK: 110, BATTLE: 111, ATTACK_DISABLED: 112,
  DAMAGE_STEP_START: 113, DAMAGE_STEP_END: 114, MISSED_EFFECT: 120,
  BE_CHAIN_TARGET: 121, CREATE_RELATION: 122, RELEASE_RELATION: 123,
  TOSS_COIN: 130, TOSS_DICE: 131, ROCK_PAPER_SCISSORS: 132,
  HAND_RES: 133, ANNOUNCE_RACE: 140, ANNOUNCE_ATTRIB: 141,
  ANNOUNCE_CARD: 142, ANNOUNCE_NUMBER: 143, CARD_HINT: 160,
  TAG_SWAP: 161, RELOAD_FIELD: 162, AI_NAME: 163, SHOW_HINT: 164,
  PLAYER_HINT: 165, MATCH_KILL: 170, CUSTOM_MSG: 180, REMOVE_CARDS: 190,
});

const MESSAGE_NAMES = new Map(Object.entries(OCG_MESSAGE).map(([name, code]) => [code, name]));
const SELECTION_MESSAGES = new Set([
  OCG_MESSAGE.SELECT_BATTLECMD, OCG_MESSAGE.SELECT_IDLECMD,
  OCG_MESSAGE.SELECT_EFFECTYN, OCG_MESSAGE.SELECT_YESNO,
  OCG_MESSAGE.SELECT_OPTION, OCG_MESSAGE.SELECT_CARD,
  OCG_MESSAGE.SELECT_CHAIN, OCG_MESSAGE.SELECT_PLACE,
  OCG_MESSAGE.SELECT_POSITION, OCG_MESSAGE.SELECT_TRIBUTE,
  OCG_MESSAGE.SELECT_COUNTER, OCG_MESSAGE.SELECT_SUM,
  OCG_MESSAGE.SELECT_DISFIELD, OCG_MESSAGE.SORT_CARD,
  OCG_MESSAGE.SELECT_UNSELECT_CARD, OCG_MESSAGE.SORT_CHAIN,
]);

function asBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new TypeError("Message buffer must be an ArrayBuffer or typed-array view");
}

export function parseOcgcoreMessageBuffer(input) {
  const bytes = asBytes(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const messages = [];
  let offset = 0;

  while (offset < bytes.byteLength) {
    if (bytes.byteLength - offset < 4) {
      throw new RangeError(`Truncated OCG message length prefix at byte ${offset}`);
    }
    const length = view.getUint32(offset, true);
    const frameOffset = offset;
    offset += 4;
    if (length < 1) throw new RangeError(`Invalid zero-length OCG message at byte ${frameOffset}`);
    if (length > bytes.byteLength - offset) {
      throw new RangeError(`OCG message at byte ${frameOffset} declares ${length} bytes but only ${bytes.byteLength - offset} remain`);
    }
    const payload = bytes.slice(offset, offset + length);
    const opcode = payload[0];
    messages.push({
      index: messages.length,
      frameOffset,
      frameLength: length + 4,
      payloadLength: length,
      opcode,
      name: MESSAGE_NAMES.get(opcode) ?? null,
      knownOpcode: MESSAGE_NAMES.has(opcode),
      payload: payload.slice(1),
      rawPayload: payload,
      provenance: "ocgcore_binary_message_buffer",
    });
    offset += length;
  }
  return messages;
}

export function normalizeOcgcoreBatch({ status, messageBuffer }) {
  if (![OCG_DUEL_STATUS.END, OCG_DUEL_STATUS.AWAITING, OCG_DUEL_STATUS.CONTINUE].includes(status)) {
    throw new TypeError("Unknown OCG_DuelProcess status");
  }
  const typedMessages = Array.isArray(arguments[0]?.messages) ? arguments[0].messages : null;
  if (typedMessages) {
    const selectionRequests = Array.isArray(arguments[0].selectionRequests) ? arguments[0].selectionRequests : [];
    return {
      engine: "ocgcore",
      status: status === OCG_DUEL_STATUS.END ? "ended" :
        status === OCG_DUEL_STATUS.AWAITING ? "awaiting_response" : "continuing",
      messages: typedMessages,
      selectionRequests,
      decisionWindow: status === OCG_DUEL_STATUS.AWAITING ? {
        status: "awaiting_response",
        prompts: selectionRequests,
        completeness: selectionRequests.length === 0 ? "awaiting_without_decoded_selection_request" :
          selectionRequests.every(request => request.decoded) ? "selection_payloads_decoded" :
            "selection_payloads_opaque_or_malformed",
      } : { status: "not_waiting" },
      legalActions: null,
      legalityCertified: false,
      provenance: { status: "OCG_DuelProcess", messages: "ocgcore-wasm OcgMessage[]", apiVersion: "runtime_reported" },
    };
  }
  const messages = parseOcgcoreMessageBuffer(messageBuffer ?? new Uint8Array());
  const selectionRequests = messages.filter(message => SELECTION_MESSAGES.has(message.opcode)).map(message => {
    try {
      return { messageIndex: message.index, ...decodeOcgcoreSelectionMessage(message) };
    } catch (error) {
      return {
        messageIndex: message.index,
        decoded: false,
        opcode: message.opcode,
        name: message.name,
        reason: "malformed_selection_payload",
        error: error instanceof Error ? error.message : String(error),
        rawPayload: message.payload.slice(),
      };
    }
  });
  return {
    engine: "ocgcore",
    status: status === OCG_DUEL_STATUS.END ? "ended" :
      status === OCG_DUEL_STATUS.AWAITING ? "awaiting_response" : "continuing",
    messages,
    selectionRequests,
    decisionWindow: status === OCG_DUEL_STATUS.AWAITING ? {
      status: "awaiting_response",
      prompts: selectionRequests,
      completeness: selectionRequests.length === 0 ? "awaiting_without_decoded_selection_request" :
        selectionRequests.every(request => request.decoded) ? "selection_payloads_decoded" :
          selectionRequests.some(request => request.decoded) ? "selection_payloads_partially_decoded" : "selection_payloads_opaque_or_malformed",
    } : { status: "not_waiting" },
    legalActions: null,
    legalityCertified: false,
    provenance: {
      status: "OCG_DuelProcess",
      messages: "OCG_DuelGetMessage",
      apiVersion: "unverified_runtime_version",
    },
  };
}
