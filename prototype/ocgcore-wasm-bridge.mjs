import { OCG_MESSAGE, OCG_DUEL_STATUS } from "./ocgcore-protocol.mjs";
import { encodeOcgcoreSelectionResponse } from "./ocgcore-response-encoder.mjs";

const MESSAGE_NAME = new Map(Object.entries(OCG_MESSAGE).map(([name, opcode]) => [opcode, name]));
const RESPONSE_TYPE = Object.freeze({
  SELECT_BATTLECMD: 0, SELECT_IDLECMD: 1, SELECT_EFFECTYN: 2, SELECT_YESNO: 3,
  SELECT_OPTION: 4, SELECT_CARD: 5, SELECT_UNSELECT_CARD: 7, SELECT_CHAIN: 8,
  SELECT_DISFIELD: 9, SELECT_PLACE: 10, SELECT_POSITION: 11, SELECT_TRIBUTE: 12,
  SELECT_COUNTER: 13, SELECT_SUM: 14, SORT_CARD: 15,
});

function cardRef(card) {
  return {
    code: card.code,
    controller: card.controller,
    location: card.location,
    sequence: card.sequence,
    ...(card.position === undefined ? {} : { position: card.position }),
    ...(card.overlay_sequence === undefined ? {} : { overlaySequence: card.overlay_sequence }),
  };
}

function placementCandidates(player, mask) {
  const groups = [
    { shift: 0, controller: player, location: 4, sequences: [0, 1, 2, 3, 4, 5, 6] },
    { shift: 8, controller: player, location: 8, sequences: [0, 1, 2, 3, 4] },
    { shift: 14, controller: player, location: 8, sequences: [6, 7] },
    { shift: 16, controller: 1 - player, location: 4, sequences: [0, 1, 2, 3, 4, 5, 6] },
    { shift: 24, controller: 1 - player, location: 8, sequences: [0, 1, 2, 3, 4] },
    { shift: 30, controller: 1 - player, location: 8, sequences: [6, 7] },
  ];
  const candidates = [];
  for (const group of groups) {
    group.sequences.forEach((sequence, bit) => {
      const maskBit = 2 ** (group.shift + bit);
      if ((mask & maskBit) === 0) {
        candidates.push({ controller: group.controller, location: group.location, sequence, maskBit });
      }
    });
  }
  return candidates;
}

/** Normalize the structured OcgMessage union into this project's prompt contract. */
export function normalizeOcgcoreWasmMessage(message) {
  if (!message || !Number.isInteger(message.type)) throw new TypeError("A typed OCGCore message is required");
  const opcode = message.type;
  const name = MESSAGE_NAME.get(opcode) ?? null;
  const p = message;
  let prompt;
  switch (opcode) {
    case OCG_MESSAGE.SELECT_EFFECTYN:
      prompt = { kind: "effect_yes_no", player: p.player,
        card: { code: p.code, controller: p.controller, location: p.location,
          sequence: p.sequence, position: p.position, ...(p.overlay_sequence === undefined ? {} : { overlaySequence: p.overlay_sequence }) },
        description: p.description.toString(), options: [false, true] };
      break;
    case OCG_MESSAGE.SELECT_YESNO:
      prompt = { kind: "yes_no", player: p.player, description: p.description.toString(), options: [false, true] };
      break;
    case OCG_MESSAGE.SELECT_OPTION:
      prompt = { kind: "option", player: p.player, options: p.options.map(value => value.toString()) };
      break;
    case OCG_MESSAGE.SELECT_POSITION:
      prompt = { kind: "position", player: p.player, code: p.code, positionMask: p.positions,
        positions: [1, 2, 4, 8].filter(position => (p.positions & position) !== 0) };
      break;
    case OCG_MESSAGE.SELECT_CHAIN:
      prompt = { kind: "chain", player: p.player, speedEffectCount: p.spe_count, forced: p.forced,
        ownHintTiming: p.hint_timing, opponentHintTiming: p.hint_timing_other,
        candidates: p.selects.map(card => ({ ...cardRef(card), description: card.description.toString(), clientMode: card.client_mode })),
        canPass: !p.forced };
      break;
    case OCG_MESSAGE.SELECT_CARD:
    case OCG_MESSAGE.SELECT_TRIBUTE:
      prompt = { kind: opcode === OCG_MESSAGE.SELECT_CARD ? "card_selection" : "tribute_selection",
        player: p.player, cancelable: p.can_cancel, min: p.min, max: p.max,
        candidates: p.selects.map(card => ({ ...cardRef(card), ...(card.release_param === undefined ? {} : { releaseParam: card.release_param }) })) };
      break;
    case OCG_MESSAGE.SELECT_PLACE:
    case OCG_MESSAGE.SELECT_DISFIELD:
      prompt = { kind: opcode === OCG_MESSAGE.SELECT_PLACE ? "place_selection" : "disable_field_selection",
        player: p.player, count: p.count, forbiddenMask: p.field_mask >>> 0,
        candidates: placementCandidates(p.player, p.field_mask >>> 0), candidateCompleteness: "decoded_from_typed_ocg_message" };
      break;
    case OCG_MESSAGE.SELECT_COUNTER:
      prompt = { kind: "counter_selection", player: p.player, counterType: p.counter_type, count: p.count,
        candidates: p.cards.map(card => ({ ...cardRef(card), availableCounters: card.count })) };
      break;
    case OCG_MESSAGE.SELECT_SUM:
      prompt = { kind: "sum_selection", player: p.player, mode: p.select_max, target: p.amount, min: p.min, max: p.max,
        mustSelect: p.selects_must.map(card => ({ ...cardRef(card), sumParam: card.amount })),
        candidates: p.selects.map(card => ({ ...cardRef(card), sumParam: card.amount })) };
      break;
    case OCG_MESSAGE.SELECT_UNSELECT_CARD:
      prompt = { kind: "select_unselect_card", player: p.player, finishable: p.can_finish, cancelable: p.can_cancel,
        min: p.min, max: p.max, selectable: p.select_cards.map(cardRef), unselectable: p.unselect_cards.map(cardRef) };
      break;
    case OCG_MESSAGE.SORT_CARD:
    case OCG_MESSAGE.SORT_CHAIN:
      prompt = { kind: opcode === OCG_MESSAGE.SORT_CARD ? "sort_card" : "sort_chain",
        player: p.player, cards: p.cards.map(cardRef) };
      break;
    case OCG_MESSAGE.SELECT_IDLECMD:
      prompt = { kind: "idle_commands", player: p.player,
        actions: {
          summon: p.summons.map(cardRef), specialSummon: p.special_summons.map(cardRef),
          reposition: p.pos_changes.map(cardRef), monsterSet: p.monster_sets.map(cardRef),
          spellSet: p.spell_sets.map(cardRef),
          activatable: p.activates.map(card => ({ ...cardRef(card), description: card.description.toString(), clientMode: card.client_mode })),
        },
        phaseChoices: { toBattlePhase: p.to_bp, toEndPhase: p.to_ep }, shuffleHand: p.shuffle };
      break;
    case OCG_MESSAGE.SELECT_BATTLECMD:
      prompt = { kind: "battle_commands", player: p.player,
        actions: {
          activatable: p.chains.map(card => ({ ...cardRef(card), description: card.description.toString(), clientMode: card.client_mode })),
          attackable: p.attacks.map(card => ({ ...cardRef(card), directAttackable: card.can_direct })),
        },
        phaseChoices: { toMain2: p.to_m2, toEndPhase: p.to_ep } };
      break;
    default:
      return { decoded: false, opcode, name, reason: "typed_message_not_a_supported_selection_prompt",
        rawMessage: message };
  }
  return { decoded: true, opcode, name, prompt, provenance: "ocgcore_wasm_typed_message" };
}

function typedResponse(request, choice) {
  const opcode = request.opcode;
  // Reuse the project's strict candidate/bounds validation before mapping to the package's OcgResponse union.
  encodeOcgcoreSelectionResponse(request, choice);
  const p = request.prompt;
  switch (opcode) {
    case OCG_MESSAGE.SELECT_YESNO: return { type: RESPONSE_TYPE.SELECT_YESNO, yes: choice.value };
    case OCG_MESSAGE.SELECT_EFFECTYN: return { type: RESPONSE_TYPE.SELECT_EFFECTYN, yes: choice.value };
    case OCG_MESSAGE.SELECT_OPTION: return { type: RESPONSE_TYPE.SELECT_OPTION, index: choice.index };
    case OCG_MESSAGE.SELECT_POSITION: return { type: RESPONSE_TYPE.SELECT_POSITION, position: choice.position };
    case OCG_MESSAGE.SELECT_CHAIN: return { type: RESPONSE_TYPE.SELECT_CHAIN, index: choice.pass === true ? null : choice.index };
    case OCG_MESSAGE.SELECT_CARD: return { type: RESPONSE_TYPE.SELECT_CARD, indicies: choice.cancel === true ? null : choice.indices };
    case OCG_MESSAGE.SELECT_TRIBUTE: return { type: RESPONSE_TYPE.SELECT_TRIBUTE, indicies: choice.cancel === true ? null : choice.indices };
    case OCG_MESSAGE.SELECT_SUM: return { type: RESPONSE_TYPE.SELECT_SUM, indicies: choice.indices };
    case OCG_MESSAGE.SELECT_UNSELECT_CARD: return { type: RESPONSE_TYPE.SELECT_UNSELECT_CARD, index: choice.cancel === true ? null : choice.index };
    case OCG_MESSAGE.SELECT_PLACE:
    case OCG_MESSAGE.SELECT_DISFIELD:
      return { type: opcode === OCG_MESSAGE.SELECT_PLACE ? RESPONSE_TYPE.SELECT_PLACE : RESPONSE_TYPE.SELECT_DISFIELD,
        places: choice.slots.map(slot => ({ player: slot.controller, location: slot.location, sequence: slot.sequence })) };
    case OCG_MESSAGE.SELECT_COUNTER: return { type: RESPONSE_TYPE.SELECT_COUNTER, counters: choice.amounts };
    case OCG_MESSAGE.SORT_CARD:
    case OCG_MESSAGE.SORT_CHAIN:
      if (opcode === OCG_MESSAGE.SORT_CHAIN) throw new Error("The published WASM response union has no SORT_CHAIN response; refusing an unsafe mapping");
      return { type: RESPONSE_TYPE.SORT_CARD, order: choice.cancel === true ? null : choice.order };
    case OCG_MESSAGE.SELECT_IDLECMD: {
      const actions = { summon: 0, specialSummon: 1, reposition: 2, monsterSet: 3, spellSet: 4,
        activate: 5, battlePhase: 6, endPhase: 7, shuffleHand: 8 };
      return { type: RESPONSE_TYPE.SELECT_IDLECMD, action: actions[choice.action], index: choice.index ?? null };
    }
    case OCG_MESSAGE.SELECT_BATTLECMD: {
      const actions = { activate: 0, attack: 1, main2: 2, endPhase: 3 };
      return { type: RESPONSE_TYPE.SELECT_BATTLECMD, action: actions[choice.action], index: choice.index ?? null };
    }
    default: throw new Error(`No typed WASM response mapping for opcode ${opcode}`);
  }
}

/**
 * Create an injected bridge over @n1xx1/ocgcore-wasm's synchronous API.
 * A new bridge means a new duel handle; the initialized core may be shared.
 */
export function createOcgcoreWasmBridge({ core, duelOptions } = {}) {
  if (!core || typeof core.createDuel !== "function") throw new TypeError("Initialized OCGCore WASM core is required");
  if (!duelOptions || typeof duelOptions !== "object") throw new TypeError("Complete duelOptions are required");
  const handle = core.createDuel(duelOptions);
  if (handle && typeof handle.then === "function") {
    throw new TypeError("This bridge requires createCore({ sync: true }); asynchronous OCGCore handles are not supported");
  }
  if (!handle) throw new Error("WASM OCGCore failed to create the duel");
  if (typeof duelOptions.cardReader !== "function" || typeof duelOptions.scriptReader !== "function") {
    throw new TypeError("WASM duelOptions must include cardReader() and scriptReader() callbacks");
  }
  let lifecycle = "created";
  let lastRequests = [];
  return Object.freeze({
    addCard(card) {
      if (lifecycle !== "created") throw new Error("Cards can only be added before start");
      const required = ["team", "duelist", "code", "controller", "location", "sequence", "position"];
      for (const key of required) {
        if (!Number.isInteger(card?.[key])) throw new TypeError(`WASM new-card info requires integer ${key}`);
      }
      if (card.team !== 0 && card.team !== 1) throw new RangeError("Card team must be 0 or 1");
      if (card.controller !== 0 && card.controller !== 1) throw new RangeError("Card controller must be 0 or 1");
      const result = core.duelNewCard(handle, card);
      if (result && typeof result.then === "function") throw new TypeError("WASM bridge requires the synchronous OCGCore build");
      return result;
    },
    start() {
      if (lifecycle !== "created") throw new Error("Duel can only be started once");
      const result = core.startDuel(handle);
      if (result && typeof result.then === "function") throw new TypeError("WASM bridge requires the synchronous OCGCore build");
      lifecycle = "running";
      return result;
    },
    process() {
      if (lifecycle !== "running") throw new Error("WASM duel must be running before process()");
      const status = core.duelProcess(handle);
      if (status && typeof status.then === "function") throw new TypeError("WASM bridge requires the synchronous OCGCore build");
      const typedMessages = core.duelGetMessage(handle);
      const messages = typedMessages.map(message => ({
        opcode: message.type, name: MESSAGE_NAME.get(message.type) ?? null, typed: message,
      }));
      lastRequests = typedMessages.map(normalizeOcgcoreWasmMessage)
        .filter(request => request.decoded);
      return { status: status === 0 ? OCG_DUEL_STATUS.END : status === 1 ? OCG_DUEL_STATUS.AWAITING : OCG_DUEL_STATUS.CONTINUE,
        messages, selectionRequests: lastRequests, typedMessages: true };
    },
    respond() {
      throw new Error("This WASM bridge accepts typed prompt responses only; use respondToPrompt()");
    },
    respondToPrompt(request, choice) {
      if (lifecycle !== "running") throw new Error("WASM response requires a running duel");
      if (!lastRequests.includes(request)) throw new Error("Prompt does not belong to the current WASM batch");
      const response = typedResponse(request, choice);
      const result = core.duelSetResponse(handle, response);
      if (result && typeof result.then === "function") throw new TypeError("WASM bridge requires the synchronous OCGCore build");
      return result;
    },
    queryField() {
      if (lifecycle === "created" || lifecycle === "destroyed") throw new Error("Field query unavailable in this lifecycle state");
      return core.duelQueryField(handle);
    },
    destroy() {
      if (lifecycle === "destroyed") return;
      core.destroyDuel(handle);
      lifecycle = "destroyed";
      lastRequests = [];
    },
    get handle() { return handle; },
  });
}

/** Factory suitable for createOcgcoreReplayFactory(); each call creates a fresh duel. */
export function createOcgcoreWasmBridgeFactory({ core, createDuelOptions } = {}) {
  if (!core || typeof core.createDuel !== "function") throw new TypeError("Initialized OCGCore WASM core is required");
  if (typeof createDuelOptions !== "function") throw new TypeError("createDuelOptions() must return the pinned deterministic duel options");
  return () => createOcgcoreWasmBridge({ core, duelOptions: createDuelOptions() });
}
