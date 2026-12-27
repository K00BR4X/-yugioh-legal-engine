import createCore, {
  OcgDuelMode,
  OcgLocation,
  OcgPosition,
  OcgProcessResult,
  OcgMessageType,
} from "jsr:@n1xx1/ocgcore-wasm@0.1.6";
import { createOcgcoreWasmBridgeFactory } from "./ocgcore-wasm-bridge.mjs";
import { createOcgcoreSessionAdapter } from "./ocgcore-session-adapter.mjs";

const [cardDataPath, scriptRoot] = Deno.args;
if (!cardDataPath || !scriptRoot) {
  throw new Error("Pass the prepared cards JSON path and CardScripts root directory");
}

const cards = JSON.parse(Deno.readTextFileSync(cardDataPath));
if (!Array.isArray(cards) || cards.length !== 40) {
  throw new Error("Smoke fixture must contain exactly 40 card records");
}
const cardByCode = new Map(cards.map((card: any) => [
  card.code,
  { ...card, race: BigInt(card.race) },
]));

function readScript(name: string): string {
  const normalized = name.replaceAll("\\", "/").replace(/^\/+/, "");
  if (normalized.split("/").includes("..")) {
    throw new Error(`Refusing unsafe Lua script path: ${name}`);
  }
  const candidates = normalized.includes("/")
    ? [`${scriptRoot}/${normalized}`]
    : /^c\d+\.lua$/.test(normalized)
      ? [`${scriptRoot}/official/${normalized}`, `${scriptRoot}/unofficial/${normalized}`]
      : [`${scriptRoot}/${normalized}`];
  for (const path of candidates) {
    try {
      return Deno.readTextFileSync(path);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
  }
  throw new Error(`Missing required CardScripts file: ${name}`);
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
const session = createOcgcoreSessionAdapter(bridgeFactory());

let outcome = "not_started";
let firstPromptKind: string | null = null;
let responseSent = false;
let nextStatus: string | null = null;

try {
  const handle = (session as any);
  // The bridge owns the handle; the public adapter owns the lifecycle.
  const bridge = bridgeFactory();
  const realSession = createOcgcoreSessionAdapter(bridge);
  for (const card of cards) {
    realSession.addCard({
      team: 0, duelist: 0, code: card.code, controller: 0,
      location: OcgLocation.DECK, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE,
    });
    realSession.addCard({
      team: 1, duelist: 0, code: card.code, controller: 1,
      location: OcgLocation.DECK, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE,
    });
  }

  const duelHandle = bridge.handle;
  for (const baseScript of ["constant.lua", "utility.lua"]) {
    const loaded = core.loadScript(duelHandle, baseScript, readScript(baseScript));
    if (!loaded) throw new Error(`OCGCore rejected required base script: ${baseScript}`);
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
    wasmPackage: "@n1xx1/ocgcore-wasm@0.1.6",
    cardsLoaded: cards.length,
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
  // The first unused adapter above was never started and owns a separate handle.
  session.destroy();
}
