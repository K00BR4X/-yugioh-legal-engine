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

function count(value, label) {
  if (value > 4096) throw new RangeError(`Unreasonable ${label} count: ${value}`);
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
      const optionCount = count(r.u8(), "option");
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
      const n = count(r.u32(), "chain candidate");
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
      const n = count(r.u32(), "card candidate");
      const candidates = Array.from({ length: n }, () => {
        const card = readCardRef(r);
        if (message.opcode === OCG_MESSAGE.SELECT_TRIBUTE) card.releaseParam = r.u8();
        return card;
      });
      prompt = {
        kind: message.opcode === OCG_MESSAGE.SELECT_CARD ? "card_selection" : "tribute_selection",
        player, cancelable, min, max, candidates,
      };
      break;
    }
    case OCG_MESSAGE.SELECT_IDLECMD: {
      const player = r.u8();
      const readGroup = (label, width = "u32") => {
        const n = count(r.u32(), label);
        return Array.from({ length: n }, () => readActionCard(r, width));
      };
      const summon = readGroup("normal summon");
      const specialSummon = readGroup("special summon");
      const reposition = readGroup("position change", "u8");
      const monsterSet = readGroup("monster set");
      const spellSet = readGroup("spell/trap set");
      const activatableCount = count(r.u32(), "activatable effect");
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
      const activatableCount = count(r.u32(), "battle activatable effect");
      const activatable = Array.from({ length: activatableCount }, () => readActivatable(r));
      const attackableCount = count(r.u32(), "attackable monster");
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
