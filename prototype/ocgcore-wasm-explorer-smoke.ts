import createCore, {
  OcgDuelMode,
  OcgLocation,
  OcgPosition,
} from "npm:ocgcore-wasm@0.1.7";
import { createOcgcoreWasmBridgeFactory } from "./ocgcore-wasm-bridge.mjs";
import { createOcgcoreReplayFactory } from "./ocgcore-replay-factory.mjs";
import { exploreOcgcoreDecisionTree } from "./ocgcore-sequence-explorer.mjs";

const [cardDataPath, scriptRoot] = Deno.args;
if (!cardDataPath || !scriptRoot) throw new Error("Pass prepared card JSON and CardScripts root");
const allCards = JSON.parse(Deno.readTextFileSync(cardDataPath));
const deckCards = allCards.filter((card: any) => card.fixtureRole === "deck");
if (deckCards.length !== 40) throw new Error("Replay fixture requires 40 normal monsters");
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
const bridgeBaseFactory = createOcgcoreWasmBridgeFactory({
  core,
  createDuelOptions: () => ({
    flags: OcgDuelMode.MODE_MR5,
    seed: [13n, 17n, 19n, 23n] as [bigint, bigint, bigint, bigint],
    team1: { drawCountPerTurn: 1, startingDrawCount: 5, startingLP: 8000 },
    team2: { drawCountPerTurn: 1, startingDrawCount: 5, startingLP: 8000 },
    cardReader: (code: number) => cardByCode.get(code) ?? null,
    scriptReader: (name: string) => readScript(name),
    errorHandler: (type: number, message: string) => console.error(`[ocgcore:${type}] ${message}`),
  }),
});
let activeBridge: any = null;
const createBridge = () => {
  activeBridge = bridgeBaseFactory();
  return activeBridge;
};
const createSessionAtPath = createOcgcoreReplayFactory({
  createBridge,
  configure: (session: any) => {
    for (const name of ["constant.lua", "utility.lua"]) {
      if (!core.loadScript(activeBridge.handle, name, requireScript(name))) {
        throw new Error("OCGCore rejected base script " + name);
      }
    }
    for (const [sequence, card] of deckCards.entries()) {
      session.addCard({ team: 0, duelist: 0, code: card.code, controller: 0,
        location: OcgLocation.DECK, sequence, position: OcgPosition.FACEDOWN_DEFENSE });
      session.addCard({ team: 1, duelist: 0, code: card.code, controller: 1,
        location: OcgLocation.DECK, sequence, position: OcgPosition.FACEDOWN_DEFENSE });
    }
    session.start();
  },
  maxReplaySteps: 10,
  maxProcessCallsPerPrompt: 300,
});

const result = await exploreOcgcoreDecisionTree({
  createSessionAtPath,
  maxDepth: 1,
  maxNodes: 20,
  maxProcessCallsPerNode: 300,
});
if (result.root.kind !== "decision") throw new Error("Real core replay root did not reach a decision");
if (result.root.prompts[0]?.prompt?.kind !== "idle_commands") {
  throw new Error("Expected the root decision to be an idle-command prompt");
}
if (result.root.children.length === 0) throw new Error("Sequence explorer generated no legal response branches");
if (result.stats.pathErrors.length > 0) throw new Error("At least one real-core replay branch failed");
if (result.root.children.some((child: any) => child.node.kind === "branch_error")) {
  throw new Error("A replay branch failed while exploring the real core");
}

console.log(JSON.stringify({
  ok: true,
  outcome: "real_core_replay_tree_explored",
  coreVersion: `${major}.${minor}`,
  wasmPackage: "ocgcore-wasm@0.1.7",
  rootPrompt: result.root.prompts[0].prompt.kind,
  branchesExplored: result.root.children.length,
  nodesCreated: result.stats.nodesCreated,
  pathErrors: result.stats.pathErrors.length,
  completeness: result.completeness,
  legalityCertified: result.legalityCertified,
}, null, 2));
