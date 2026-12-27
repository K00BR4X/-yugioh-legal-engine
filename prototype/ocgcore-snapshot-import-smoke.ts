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
if (deckCards.length !== 40 || !mst || !pot) throw new Error("Snapshot fixture card data is incomplete");
const cardByCode = new Map(allCards.map((card: any) => [
  card.code, { ...card, race: BigInt(card.race) },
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
    try { return Deno.readTextFileSync(path); }
    catch (error) { if (!(error instanceof Deno.errors.NotFound)) throw error; }
  }
  return null;
}
function requireScript(name: string): string {
  const script = readScript(name);
  if (script === null) throw new Error("Missing required core Lua script: " + name);
  return script;
}

const core = await createCore({ sync: true, printErr: (message: string) => console.error("[ocgcore]", message) });
const [major, minor] = core.getVersion();
const bridge = createOcgcoreWasmBridgeFactory({
  core,
  createDuelOptions: () => ({
    flags: OcgDuelMode.MODE_MR5,
    seed: [29n, 31n, 37n, 41n] as [bigint, bigint, bigint, bigint],
    team1: { startingLP: 6200, startingDrawCount: 0, drawCountPerTurn: 0 },
    team2: { startingLP: 7300, startingDrawCount: 0, drawCountPerTurn: 0 },
    cardReader: (code: number) => cardByCode.get(code) ?? null,
    scriptReader: (name: string) => readScript(name),
    errorHandler: (type: number, message: string) => console.error(`[ocgcore:${type}] ${message}`),
  }),
})();
const session = createOcgcoreSessionAdapter(bridge);
const handle = bridge.handle;

try {
  for (const name of ["constant.lua", "utility.lua"]) {
    if (!core.loadScript(handle, name, requireScript(name))) throw new Error("Failed to load " + name);
  }

  // Construct a known, non-chain snapshot before starting the simulator.
  for (const [sequence, card] of deckCards.entries()) {
    session.addCard({ team: 0, duelist: 0, code: card.code, controller: 0,
      location: OcgLocation.DECK, sequence, position: OcgPosition.FACEDOWN_DEFENSE });
    session.addCard({ team: 1, duelist: 0, code: card.code, controller: 1,
      location: OcgLocation.DECK, sequence, position: OcgPosition.FACEDOWN_DEFENSE });
  }
  for (const team of [0, 1]) {
    const ownMonster = deckCards[team];
    const ownGrave = deckCards[team + 2];
    const ownBanished = deckCards[team + 4];
    session.addCard({ team, duelist: 0, code: ownMonster.code, controller: team,
      location: OcgLocation.MZONE, sequence: 0, position: OcgPosition.FACEUP_ATTACK });
    session.addCard({ team, duelist: 0, code: mst.code, controller: team,
      location: OcgLocation.HAND, sequence: 0, position: OcgPosition.FACEUP_ATTACK });
    session.addCard({ team, duelist: 0, code: pot.code, controller: team,
      location: OcgLocation.SZONE, sequence: 0, position: OcgPosition.FACEDOWN_DEFENSE });
    session.addCard({ team, duelist: 0, code: ownGrave.code, controller: team,
      location: OcgLocation.GRAVE, sequence: 0, position: OcgPosition.FACEUP_ATTACK });
    session.addCard({ team, duelist: 0, code: ownBanished.code, controller: team,
      location: OcgLocation.REMOVED, sequence: 0, position: OcgPosition.FACEUP_ATTACK });
  }

  session.start();
  let batch: any = null;
  for (let i = 0; i < 500; i++) {
    batch = session.process();
    if (batch.status !== "continuing") break;
  }
  if (!batch || batch.status !== "awaiting_response") {
    throw new Error("Snapshot-initialized duel did not reach a decision window");
  }
  if (batch.messages.some((message: any) => message.opcode === OcgMessageType.RETRY)) {
    throw new Error("OCGCore rejected the pre-start snapshot setup");
  }

  const counts = {
    team0: {
      deck: core.duelQueryCount(handle, 0, OcgLocation.DECK),
      hand: core.duelQueryCount(handle, 0, OcgLocation.HAND),
      monster: core.duelQueryCount(handle, 0, OcgLocation.MZONE),
      spellTrap: core.duelQueryCount(handle, 0, OcgLocation.SZONE),
      grave: core.duelQueryCount(handle, 0, OcgLocation.GRAVE),
      banished: core.duelQueryCount(handle, 0, OcgLocation.REMOVED),
    },
    team1: {
      deck: core.duelQueryCount(handle, 1, OcgLocation.DECK),
      hand: core.duelQueryCount(handle, 1, OcgLocation.HAND),
      monster: core.duelQueryCount(handle, 1, OcgLocation.MZONE),
      spellTrap: core.duelQueryCount(handle, 1, OcgLocation.SZONE),
      grave: core.duelQueryCount(handle, 1, OcgLocation.GRAVE),
      banished: core.duelQueryCount(handle, 1, OcgLocation.REMOVED),
    },
  };
  for (const team of [counts.team0, counts.team1]) {
    if (team.deck !== 40 || team.hand !== 1 || team.monster !== 1 ||
        team.spellTrap !== 1 || team.grave !== 1 || team.banished !== 1) {
      throw new Error("A pre-start card zone was not preserved: " + JSON.stringify(counts));
    }
  }

  const field = core.duelQueryField(handle);
  console.log(JSON.stringify({
    ok: true,
    outcome: "known_snapshot_imported_before_duel_start",
    coreVersion: `${major}.${minor}`,
    wasmPackage: "ocgcore-wasm@0.1.7",
    startingLifePoints: { team0: 6200, team1: 7300 },
    startingDrawCount: 0,
    counts,
    fieldStateKeys: Object.keys(field ?? {}),
    initialDecisionPrompt: batch.selectionRequests[0]?.prompt?.kind ?? null,
    importantBoundary: "The API only accepts these cards before startDuel; this is not a mid-duel attach or a setter for current turn/phase/chain/effect-use state.",
  }, null, 2));
} finally {
  session.destroy();
}
