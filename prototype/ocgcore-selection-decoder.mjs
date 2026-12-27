import { OCG_MESSAGE } from "./ocgcore-protocol.mjs";

class Reader {
  constructor(bytes) {
    this.bytes = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes ?? []);
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    this.offset = 0;
  }
  ensure(size) {
    if (this.offset + size > this.bytes.byteLength) {
      throw new RangeError(`Truncated selection payload at byte ${this.offset}; need ${size}, have ${this.bytes.byteLength - this.offset}`);
    }
  }
  u8() { this.ensure(1); return this.view.getUint8(this.offset++); }
  u16() { this.ensure(2); const n = this.view.getUint16(this.offset, true); this.offset += 2; return n; }
  u32() { this.ensure(4); const n = this.view.getUint32(this.offset, true); this.offset += 4; return n; }
  u64() {
    this.ensure(8);
    const n = this.view.getBigUint64(this.offset, true);
    this.offset += 8;
    return n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n.toString();
  }
  location() {
    return {
      controller: this.u8(),
      location: this.u8(),
      sequence: this.u32(),
      position: this.u32(),
    };
  }
  done() {
    if (this.offset !== this.bytes.byteLength) {
      throw new RangeError(`Unexpected trailing selection payload bytes: ${this.bytes.byteLength - this.offset}`);
    }
  }
}

function countValue(value, label) {
  if (!Number.isInteger(value) || value < 0 || value > 4096) {
    throw new RangeError(`Invalid or unreasonable ${label} count: ${value}`);
  }
  return value;
}
function readCardRef(reader) {
  return { code: reader.u32(), ...reader.location() };
}
function readActionCard(reader, sequenceWidth = "u32") {
  const code = reader.u32();
  const controller = reader.u8();
  const location = reader.u8();
  const sequence = sequenceWidth === "u8" ? reader.u8() : reader.u32();
  return { code, controller, location, sequence };
}
function readActivatable(reader) {
  return {
    ...readActionCard(reader),
    description: reader.u64(),
    clientMode: reader.u8(),
  };
}

export function decodeOcgcoreSelectionMessage(message) {
  if (!message || !Number.isInteger(message.opcode) || !(message.payload instanceof Uint8Array)) {
    throw new TypeError("A parsed OCGCore message with a Uint8Array payload is required");
  }
  const r = new Reader(message.payload);
  let prompt;
  switch (message.opcode) {
    case OCG_MESSAGE.SELECT_EFFECTYN: {
      const player = r.u8();
      const card = readCardRef(r);
      const description = r.u64();
      prompt = { kind: "effect_yes_no", player, card, description, options: [false, true] };
      break;
    }
    case OCG_MESSAGE.SELECT_YESNO: {
      const player = r.u8();
      const description = r.u64();
      prompt = { kind: "yes_no", player, description, options: [false, true] };
      break;
    }
    case OCG_MESSAGE.SELECT_OPTION: {
      const player = r.u8();
      const optionCount = countValue(r.u8(), "option");
      const options = Array.from({ length: optionCount }, () => r.u64());
      prompt = { kind: "option", player, options };
      break;
    }
    case OCG_MESSAGE.SELECT_POSITION: {
      const player = r.u8();
      const code = r.u32();
      const positionMask = r.u8();
      prompt = { kind: "position", player, code, positionMask, positions: [1, 2, 4, 8].filter(p => (positionMask & p) !== 0) };
      break;
    }
    case OCG_MESSAGE.SELECT_CHAIN: {
      const player = r.u8();
      const speedEffectCount = r.u8();
      const forced = r.u8() !== 0;
      const ownHintTiming = r.u32();
      const opponentHintTiming = r.u32();
      const n = countValue(r.u32(), "chain candidate");
      const candidates = Array.from({ length: n }, () => ({
        ...readCardRef(r),
        description: r.u64(),
        clientMode: r.u8(),
      }));
      prompt = { kind: "chain", player, speedEffectCount, forced, ownHintTiming, opponentHintTiming, candidates, canPass: !forced };
      break;
    }
    case OCG_MESSAGE.SELECT_CARD:
    case OCG_MESSAGE.SELECT_TRIBUTE: {
      const player = r.u8();
      const cancelable = r.u8() !== 0;
      const min = r.u32();
      const max = r.u32();
      const n = countValue(r.u32(), "card candidate");
      const candidates = Array.from({ length: n }, () => {
        if (message.opcode === OCG_MESSAGE.SELECT_TRIBUTE) {
          return {
            code: r.u32(), controller: r.u8(), location: r.u8(),
            sequence: r.u32(), releaseParam: r.u8(),
          };
        }
        return readCardRef(r);
      });
      prompt = {
        kind: message.opcode === OCG_MESSAGE.SELECT_CARD ? "card_selection" : "tribute_selection",
        player, cancelable, min, max, candidates,
      };
      break;
    }
    case OCG_MESSAGE.SELECT_PLACE:
    case OCG_MESSAGE.SELECT_DISFIELD: {
      const player = r.u8();
      const count = r.u8();
      const forbiddenMask = r.u32();
      const slotGroups = [
        { shift: 0, bits: 0x7f, controller: player, location: 4, sequences: [0,1,2,3,4,5,6] },
        { shift: 8, bits: 0x1f, controller: player, location: 8, sequences: [0,1,2,3,4] },
        { shift: 14, bits: 0x3, controller: player, location: 8, sequences: [6,7] },
        { shift: 16, bits: 0x7f, controller: 1-player, location: 4, sequences: [0,1,2,3,4,5,6] },
        { shift: 24, bits: 0x1f, controller: 1-player, location: 8, sequences: [0,1,2,3,4] },
        { shift: 30, bits: 0x3, controller: 1-player, location: 8, sequences: [6,7] },
      ];
      const candidates = [];
      for (const group of slotGroups) {
        for (let bit = 0; bit < group.sequences.length; bit++) {
          const maskBit = 2 ** (group.shift + bit);
          if ((group.bits & (1 << bit)) && (forbiddenMask & maskBit) === 0) {
            candidates.push({ controller: group.controller, location: group.location, sequence: group.sequences[bit], maskBit });
          }
        }
      }
      prompt = { kind: message.opcode === OCG_MESSAGE.SELECT_PLACE ? "place_selection" : "disable_field_selection",
        player, count, forbiddenMask, candidates, candidateCompleteness: "decoded_from_v11_zone_mask" };
      break;
    }
    case OCG_MESSAGE.SELECT_COUNTER: {
      const player = r.u8();
      const counterType = r.u16();
      const count = r.u16();
      const n = countValue(r.u32(), "counter card");
      const candidates = Array.from({ length: n }, () => ({
        code: r.u32(), controller: r.u8(), location: r.u8(), sequence: r.u8(), availableCounters: r.u16(),
      }));
      prompt = { kind: "counter_selection", player, counterType, count, candidates };
      break;
    }
    case OCG_MESSAGE.SELECT_SUM: {
      const player = r.u8();
      const mode = r.u8();
      const target = r.u32();
      const min = r.u32();
      const max = r.u32();
      const mustCount = countValue(r.u32(), "mandatory sum card");
      const mustSelect = Array.from({ length: mustCount }, () => ({ ...readCardRef(r), sumParam: r.u32() }));
      const candidateCount = countValue(r.u32(), "sum candidate");
      const candidates = Array.from({ length: candidateCount }, () => ({ ...readCardRef(r), sumParam: r.u32() }));
      prompt = { kind: "sum_selection", player, mode, target, min, max, mustSelect, candidates };
      break;
    }
    case OCG_MESSAGE.SELECT_UNSELECT_CARD: {
      const player = r.u8();
      const finishable = r.u8() !== 0;
      const cancelable = r.u8() !== 0;
      const min = r.u32();
      const max = r.u32();
      const selectedCount = countValue(r.u32(), "selectable card");
      const selectable = Array.from({ length: selectedCount }, () => readCardRef(r));
      const unselectCount = countValue(r.u32(), "unselectable card");
      const unselectable = Array.from({ length: unselectCount }, () => readCardRef(r));
      prompt = { kind: "select_unselect_card", player, finishable, cancelable, min, max, selectable, unselectable };
      break;
    }
    case OCG_MESSAGE.SORT_CARD:
    case OCG_MESSAGE.SORT_CHAIN: {
      const player = r.u8();
      const n = countValue(r.u32(), "sort card");
      const cards = Array.from({ length: n }, () => ({
        code: r.u32(), controller: r.u8(), location: r.u32(), sequence: r.u32(),
      }));
      prompt = { kind: message.opcode === OCG_MESSAGE.SORT_CHAIN ? "sort_chain" : "sort_card", player, cards };
      break;
    }
    case OCG_MESSAGE.SELECT_IDLECMD: {
      const player = r.u8();
      const readGroup = (label, width = "u32") => {
        const n = countValue(r.u32(), label);
        return Array.from({ length: n }, () => readActionCard(r, width));
      };
      const summon = readGroup("normal summon");
      const specialSummon = readGroup("special summon");
      const reposition = readGroup("position change", "u8");
      const monsterSet = readGroup("monster set");
      const spellSet = readGroup("spell/trap set");
      const activatableCount = countValue(r.u32(), "activatable effect");
      const activatable = Array.from({ length: activatableCount }, () => readActivatable(r));
      const toBattlePhase = r.u8() !== 0;
      const toEndPhase = r.u8() !== 0;
      const shuffleHand = r.u8() !== 0;
      prompt = {
        kind: "idle_commands", player,
        actions: { summon, specialSummon, reposition, monsterSet, spellSet, activatable },
        phaseChoices: { toBattlePhase, toEndPhase },
        shuffleHand,
      };
      break;
    }
    case OCG_MESSAGE.SELECT_BATTLECMD: {
      const player = r.u8();
      const activatableCount = countValue(r.u32(), "battle activatable effect");
      const activatable = Array.from({ length: activatableCount }, () => readActivatable(r));
      const attackableCount = countValue(r.u32(), "attackable monster");
      const attackable = Array.from({ length: attackableCount }, () => ({
        ...readActionCard(r, "u8"),
        directAttackable: r.u8() !== 0,
      }));
      const toMain2 = r.u8() !== 0;
      const toEndPhase = r.u8() !== 0;
      prompt = { kind: "battle_commands", player, actions: { activatable, attackable }, phaseChoices: { toMain2, toEndPhase } };
      break;
    }
    default:
      return {
        decoded: false,
        opcode: message.opcode,
        name: message.name ?? null,
        reason: "selection_payload_decoder_not_implemented",
        rawPayload: message.payload.slice(),
      };
  }
  r.done();
  return { decoded: true, opcode: message.opcode, name: message.name ?? null, prompt, provenance: "ocgcore_api_v11_source_layout" };
}
