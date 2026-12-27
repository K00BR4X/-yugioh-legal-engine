import createCore, {
  OcgDuelMode,
  OcgLocation,
  OcgPosition,
  OcgMessageType,
} from "npm:ocgcore-wasm@0.1.7";
import { createOcgcoreWasmBridgeFactory } from "./ocgcore-wasm-bridge.mjs";
import { createOcgcoreSessionAdapter } from "./ocgcore-session-adapter.mjs";

const [cardDataPath, scriptRoot] = Deno.args;
if (!cardDataPath || !scriptRoot) {
  throw new Error("Pass the prepared cards JSON path and CardScripts root directory");
}

const cards = JSON.parse(Deno.readTextFileSync(cardDataPath));
if (!Array.isArray(cards) || cards.length !== 42) {
  throw new Error("Smoke fixture must contain 40 deck cards and 2 effect-fixture cards");
}
const deckCards = cards.filter((card: any) => card.fixtureRole === "deck");
if (deckCards.length !== 40) throw new Error("Smoke fixture must contain exactly 40 normal monsters");
const cardByCode = new Map(cards.map((card: any) => [
  card.code,
  { ...card, race: BigInt(card.race) },
]));

function readScript(name: string): string | null {
  const normalized = name.replaceAll("\\", "/").replace(/^\/+/, "");
  if (normalized.split("/").includes("..")) throw new Error("Unsafe Lua script path: " + name);
  const candidates = normalized.includes("/")
    ? [scriptRoot + "/" + normalized]
    : /^c\d+\.lua$/.test(normalized)
      ? [scriptRoot + "/official/" + normalized, scriptRoot + "/unofficial/" + normalized]
      : normalized === "proc_unofficial.lua"
        ? [scriptRoot + "/unofficial/" + normalized]
        : [scriptRoot + "/" + normalized];
  for (const path of candidates) {
    try {
      return Deno.readTextFileSync(path);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
  }
  return null;
}
function requireScript(name: string): string {
  const script = readScript(name);
  if (script === null) throw new Error("Required CardScripts file is missing: " + name);
  return script;
}

const core = await createCore({
  sync: true,
  printErr: (message: string) => console.error("[ocgcore]", message),
});
const [coreMajor, coreMinor] = core.getVersion();
const duelOptions = {
  flags: OcgDuelMode.MODE_MR5,
  seed: [1n, 2n, 3n, 4n] as [bigint, bigint, bigint, bigint],
  team1: { drawCountPerTurn: 1, startingDrawCount: 5, startingLP: 8000 },
  team2: { drawCountPerTurn: 1, startingDrawCount: 5, startingLP: 8000 },
  cardReader: (code: number) => cardByCode.get(code) ?? null,
  scriptReader: (name: string) => readScript(name),
  errorHandler: (type: number, message: string) => {
    console.error(`[ocgcore:${type}] ${message}`);
  },
};

const bridgeFactory = createOcgcoreWasmBridgeFactory({
  core,
  createDuelOptions: () => duelOptions,
});
let outcome = "not_started";
let firstPromptKind: string | null = null;
let responseSent = false;
let nextStatus: string | null = null;

const bridge = bridgeFactory();
const realSession = createOcgcoreSessionAdapter(bridge);
try {
  const duelHandle = bridge.handle;
  for (const baseScript of ["constant.lua", "utility.lua"]) {
    const loaded = core.loadScript(duelHandle, baseScript, requireScript(baseScript));
    if (!loaded) throw new Error(`OCGCore rejected required base script: ${baseScript}`);
  }
  for (const [sequence, card] of deckCards.entries()) {
    realSession.addCard({
      team: 0, duelist: 0, code: card.code, controller: 0,
      location: OcgLocation.DECK, sequence, position: OcgPosition.FACEDOWN_DEFENSE,
    });
    realSession.addCard({
      team: 1, duelist: 0, code: card.code, controller: 1,
      location: OcgLocation.DECK, sequence, position: OcgPosition.FACEDOWN_DEFENSE,
    });
  }

  realSession.start();
  let awaitingBatch: any = null;
  for (let step = 0; step < 300; step++) {
    const batch = realSession.process();
    if (batch.status === "ended") {
      outcome = "duel_ended_before_first_decision";
      break;
    }
    if (batch.status === "continuing") continue;
    awaitingBatch = batch;
    break;
  }
  if (!awaitingBatch) throw new Error("OCGCore did not reach a decision prompt within 300 process steps");

  const request = awaitingBatch.selectionRequests.find((candidate: any) => candidate.decoded);
  if (!request) {
    throw new Error(`Core is awaiting a response but no supported prompt was decoded: ${JSON.stringify(awaitingBatch.messages.map((m: any) => m.name))}`);
  }
  firstPromptKind = request.prompt.kind;
  if (request.opcode === OcgMessageType.SELECT_IDLECMD && request.prompt.phaseChoices.toEndPhase) {
    realSession.respondToPrompt(request, { action: "endPhase" });
  } else if (request.opcode === OcgMessageType.SELECT_CHAIN && request.prompt.canPass) {
    realSession.respondToPrompt(request, { pass: true });
  } else {
    throw new Error(`Unexpected first decision prompt for a vanilla-monster fixture: ${request.prompt.kind}`);
  }
  responseSent = true;

  for (let step = 0; step < 300; step++) {
    const batch = realSession.process();
    if (batch.messages.some((message: any) => message.opcode === OcgMessageType.RETRY)) {
      throw new Error("OCGCore rejected the typed response (RETRY message)");
    }
    if (batch.status === "awaiting_response") {
      nextStatus = "awaiting_response";
      break;
    }
    if (batch.status === "ended") {
      nextStatus = "ended";
      break;
    }
  }
  if (!nextStatus) throw new Error("Core did not advance after the typed response within 300 process steps");
  if (!responseSent) throw new Error("No typed response was submitted");
  outcome = "typed_response_accepted";
  const field = realSession.queryField();
  console.log(JSON.stringify({
    ok: true,
    outcome,
    coreVersion: `${coreMajor}.${coreMinor}`,
    wasmPackage: "ocgcore-wasm@0.1.7",
    cardsLoaded: deckCards.length,
    firstPromptKind,
    responseSent,
    nextStatus,
    fieldStateAvailable: field !== null && field !== undefined,
  }, null, 2));
  realSession.destroy();
} catch (error) {
  outcome = "failed";
  throw error;
} finally {
  realSession.destroy();
}
