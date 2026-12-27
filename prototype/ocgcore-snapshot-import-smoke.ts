import createCore, {
  OcgDuelMode,
  OcgLocation,
  OcgPosition,
} from "npm:ocgcore-wasm@0.1.7";
import { createOcgcoreWasmBridgeFactory } from "./ocgcore-wasm-bridge.mjs";
import { createOcgcoreSessionAdapter } from "./ocgcore-session-adapter.mjs";
import { createDuelState } from "./duel-state-accumulator.mjs";
import {
  buildOcgcoreSnapshotImportPlan,
  initializeOcgcoreFromSnapshot,
} from "./ocgcore-snapshot-importer.mjs";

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

const state = createDuelState();
state.snapshotCount = 1;
state.duel.stage = "pre_duel";
state.duel.chain.status = "none";
state.duel.decisionWindow.status = "none";
state.players.player.lifePoints = 6200;
state.players.opponent.lifePoints = 7300;
state.hands.player = { count: 1, knownCardCodes: [String(mst.code)], unknownCount: 0 };
state.hands.opponent = { count: 1, knownCardCodes: [String(mst.code)], unknownCount: 0 };

const inventoryCards: any[] = [];
const observedField: any = {};
function addInventoryCard(team: number, code: number, location: number,
  sequence: number, position: number, sourceZoneId?: string) {
  inventoryCards.push({ team, duelist: 0, code, identityKnown: true,
    identityProvenance: "pinned_test_fixture_card_selection",
    controller: team, location, sequence, position });
  if (sourceZoneId) {
    const isMonster = sourceZoneId.includes("-monster");
    observedField[sourceZoneId] = {
      id: sourceZoneId,
      boardSide: team === 0 ? "player" : "opponent",
      zone: isMonster ? "Monster Zone" : "Spell & Trap Zone",
      slotIndex: 1,
      position,
      occupied: true,
      card: { cardCode: String(code), identityKnown: true },
    };
  }
}

for (const [sequence, card] of deckCards.entries()) {
  addInventoryCard(0, card.code, OcgLocation.DECK, sequence, OcgPosition.FACEDOWN_DEFENSE);
  addInventoryCard(1, card.code, OcgLocation.DECK, sequence, OcgPosition.FACEDOWN_DEFENSE);
}
for (const team of [0, 1]) {
  const side = team === 0 ? "player" : "opponent";
  addInventoryCard(team, mst.code, OcgLocation.HAND, 0, OcgPosition.FACEUP_ATTACK);
  addInventoryCard(team, deckCards[team].code, OcgLocation.MZONE, 0,
    OcgPosition.FACEUP_ATTACK, `game-field-${side}-monster1`);
  addInventoryCard(team, pot.code, OcgLocation.SZONE, 0,
    OcgPosition.FACEDOWN_DEFENSE, `game-field-${side}-spell1`);
  addInventoryCard(team, deckCards[team + 2].code, OcgLocation.GRAVE, 0, OcgPosition.FACEUP_ATTACK);
  addInventoryCard(team, deckCards[team + 4].code, OcgLocation.REMOVED, 0, OcgPosition.FACEUP_ATTACK);
}
state.field = observedField;

const inventory = {
  complete: true,
  provenance: "CI fixture: pinned ProjectIgnis/BabelCDB and CardScripts revisions",
  completeZones: {
    "0": ["DECK", "HAND", "MZONE", "SZONE", "EXTRA", "GRAVE", "REMOVED"],
    "1": ["DECK", "HAND", "MZONE", "SZONE", "EXTRA", "GRAVE", "REMOVED"],
  },
  cards: inventoryCards,
};
const plan = buildOcgcoreSnapshotImportPlan(state, {
  inventory,
  locations: OcgLocation,
  positions: OcgPosition,
  teamByBoardSide: { player: 0, opponent: 1 },
});
if (plan.status !== "ready") {
  throw new Error("Snapshot importer rejected deterministic complete fixture: " +
    JSON.stringify(plan.blockers));
}

const core = await createCore({ sync: true, printErr: (message: string) => console.error("[ocgcore]", message) });
const [major, minor] = core.getVersion();
const bridge = createOcgcoreWasmBridgeFactory({
  core,
  createDuelOptions: () => ({
    flags: OcgDuelMode.MODE_MR5,
    seed: [29n, 31n, 37n, 41n] as [bigint, bigint, bigint, bigint],
    team1: { startingLP: plan.startingLifePoints[0], startingDrawCount: 0, drawCountPerTurn: 0 },
    team2: { startingLP: plan.startingLifePoints[1], startingDrawCount: 0, drawCountPerTurn: 0 },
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
  const initialized = initializeOcgcoreFromSnapshot(session, plan, {
    configuredStartingLifePoints: plan.startingLifePoints,
  });

  let batch: any = null;
  for (let i = 0; i < 500; i++) {
    batch = session.process();
    if (batch.status !== "continuing") break;
  }
  if (!batch || batch.status !== "awaiting_response") {
    throw new Error("Snapshot-initialized duel did not reach a decision window");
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

  console.log(JSON.stringify({
    ok: true,
    outcome: "canonical_snapshot_imported_and_verified_in_real_ocgcore",
    coreVersion: `${major}.${minor}`,
    wasmPackage: "ocgcore-wasm@0.1.7",
    importStatus: initialized.status,
    cardsAdded: initialized.cardsAdded,
    inventoryProvenance: plan.completeness.inventoryProvenance,
    startingLifePoints: plan.startingLifePoints,
    counts,
    initialDecisionPrompt: batch.selectionRequests[0]?.prompt?.kind ?? null,
    limitations: plan.limitations,
  }, null, 2));
} finally {
  session.destroy();
}
