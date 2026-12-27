import createCore, {
  OcgDuelMode,
  OcgLocation,
  OcgPosition,
  OcgMessageType,
} from "npm:ocgcore-wasm@0.1.7";
import { createOcgcoreWasmBridgeFactory } from "./ocgcore-wasm-bridge.mjs";
import { createOcgcoreSessionAdapter } from "./ocgcore-session-adapter.mjs";

const [cardDataPath, scriptRoot] = Deno.args;
if (!cardDataPath || !scriptRoot) throw new Error("Pass prepared card JSON and CardScripts root");
const allCards = JSON.parse(Deno.readTextFileSync(cardDataPath));
const deckCards = allCards.filter((card: any) => card.fixtureRole === "deck");
const mst = allCards.find((card: any) => card.fixtureRole === "mst");
const pot = allCards.find((card: any) => card.fixtureRole === "set_target");
if (deckCards.length !== 40 || !mst || !pot) throw new Error("Effect fixture needs 40 normal monsters, Mystical Space Typhoon and Pot of Greed");

const cardByCode = new Map(allCards.map((card: any) => [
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
const [major, minor] = core.getVersion();
const duelOptions = {
  flags: OcgDuelMode.MODE_MR5,
  seed: [9n, 8n, 7n, 6n] as [bigint, bigint, bigint, bigint],
  team1: { drawCountPerTurn: 1, startingDrawCount: 5, startingLP: 8000 },
  team2: { drawCountPerTurn: 1, startingDrawCount: 5, startingLP: 8000 },
  cardReader: (code: number) => cardByCode.get(code) ?? null,
  scriptReader: (name: string) => readScript(name),
  errorHandler: (type: number, message: string) => console.error(`[ocgcore:${type}] ${message}`),
};
const bridge = createOcgcoreWasmBridgeFactory({ core, createDuelOptions: () => duelOptions })();
const session = createOcgcoreSessionAdapter(bridge);

try {
  // Load the shared Lua environment before adding cards: DuelNewCard may execute
  // each card's initial_effect immediately.
  for (const name of ["constant.lua", "utility.lua"]) {
    if (!core.loadScript(bridge.handle, name, requireScript(name))) {
      throw new Error(`OCGCore rejected base script ${name}`);
    }
  }
  requireScript("c5318639.lua");
  requireScript("c55144522.lua");

  for (const [sequence, card] of deckCards.entries()) {
    session.addCard({ team: 0, duelist: 0, code: card.code, controller: 0,
      location: OcgLocation.DECK, sequence, position: OcgPosition.FACEDOWN_DEFENSE });
    session.addCard({ team: 1, duelist: 0, code: card.code, controller: 1,
      location: OcgLocation.DECK, sequence, position: OcgPosition.FACEDOWN_DEFENSE });
  }
  // Both players receive a hand copy and a face-down Spell/Trap so the deterministic
  // first player can activate MST and target a card they personally know.
  for (const team of [0, 1]) {
    session.addCard({ team, duelist: 0, code: mst.code, controller: team,
      location: OcgLocation.HAND, sequence: 0, position: OcgPosition.FACEUP_ATTACK });
    session.addCard({ team, duelist: 0, code: pot.code, controller: team,
      location: OcgLocation.SZONE, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE });
  }

  session.start();
  const messages: any[] = [];
  let activationSubmitted = false;
  let targetSubmitted = false;
  let placementSubmitted = false;
  let destroyedTarget = false;
  let firstPlayer: number | null = null;

  for (let step = 0; step < 1000 && !destroyedTarget; step++) {
    const batch = session.process();
    messages.push(...batch.messages);
    if (batch.messages.some((message: any) => message.opcode === OcgMessageType.RETRY)) {
      throw new Error("OCGCore rejected an effect-test response (RETRY)");
    }

    for (const message of batch.messages) {
      const typed = message.typed;
      if (message.opcode === OcgMessageType.MOVE &&
          typed.card === pot.code && typed.to?.location === OcgLocation.GRAVE) {
        destroyedTarget = true;
      }
    }
    if (destroyedTarget) break;
    if (batch.status === "ended") break;
    if (batch.status !== "awaiting_response") continue;

    const request = batch.selectionRequests.find((candidate: any) => candidate.decoded);
    if (!request) throw new Error("Effect duel reached an unsupported or undecoded response prompt");

    if (!activationSubmitted && request.prompt.kind === "idle_commands") {
      firstPlayer = request.prompt.player;
      const index = request.prompt.actions.activatable.findIndex((card: any) => card.code === mst.code);
      if (index < 0) throw new Error("Mystical Space Typhoon was not offered as an activatable action");
      session.respondToPrompt(request, { action: "activate", index });
      activationSubmitted = true;
      continue;
    }

    if (activationSubmitted && !placementSubmitted && request.opcode === OcgMessageType.SELECT_PLACE) {
      const slot = request.prompt.candidates.find((candidate: any) =>
        candidate.controller === firstPlayer && candidate.location === OcgLocation.SZONE);
      if (!slot) throw new Error("MST activation had no available Spell/Trap Zone for placement");
      session.respondToPrompt(request, {
        slots: [{ controller: slot.controller, location: slot.location, sequence: slot.sequence }],
      });
      placementSubmitted = true;
      continue;
    }

    if (activationSubmitted && !targetSubmitted && request.opcode === OcgMessageType.SELECT_CARD) {
      const index = request.prompt.candidates.findIndex((card: any) =>
        card.controller === firstPlayer && card.location === OcgLocation.SZONE);
      if (index < 0) throw new Error("MST did not offer the player's known set Spell/Trap as a target");
      session.respondToPrompt(request, { indices: [index] });
      targetSubmitted = true;
      continue;
    }

    if (request.opcode === OcgMessageType.SELECT_CHAIN && request.prompt.canPass) {
      session.respondToPrompt(request, { pass: true });
      continue;
    }
    throw new Error(`Unexpected effect-test prompt: ${request.prompt.kind}`);
  }

  if (!activationSubmitted) throw new Error("MST activation was never submitted");
  if (!targetSubmitted) throw new Error("MST target selection was never submitted");
  if (!destroyedTarget) throw new Error("MST effect did not move the targeted Pot of Greed to the Graveyard");

  console.log(JSON.stringify({
    ok: true,
    outcome: "mystical_space_typhoon_resolved",
    coreVersion: `${major}.${minor}`,
    wasmPackage: "ocgcore-wasm@0.1.7",
    vanillaDeckCardsPerPlayer: deckCards.length,
    effectScript: "official/c5318639.lua",
    targetCard: "Pot of Greed",
    firstPlayer,
    activationSubmitted,
    placementSubmitted,
    targetSubmitted,
    targetObservedInGraveyard: destroyedTarget,
    messagesObserved: messages.length,
  }, null, 2));
} finally {
  session.destroy();
}
