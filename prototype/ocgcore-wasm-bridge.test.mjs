import test from "node:test";
import assert from "node:assert/strict";
import { createOcgcoreWasmBridge, createOcgcoreWasmBridgeFactory, normalizeOcgcoreWasmMessage } from "./ocgcore-wasm-bridge.mjs";
import { createOcgcoreSessionAdapter } from "./ocgcore-session-adapter.mjs";
import { OCG_DUEL_STATUS, OCG_MESSAGE } from "./ocgcore-protocol.mjs";

function fakeCore(messages = []) {
  const state = { created: 0, destroyed: [], cards: [], responses: [], started: 0, processCalls: new Map() };
  return {
    state,
    createDuel(options) {
      state.created++;
      state.options = options;
      return { id: state.created };
    },
    duelNewCard(handle, card) { state.cards.push({ handle: handle.id, card }); },
    startDuel() { state.started++; },
    duelProcess(handle) {
      const calls = (state.processCalls.get(handle.id) ?? 0) + 1;
      state.processCalls.set(handle.id, calls);
      return calls === 1 ? OCG_DUEL_STATUS.AWAITING : OCG_DUEL_STATUS.END;
    },
    duelGetMessage() { return messages; },
    duelSetResponse(handle, response) { state.responses.push({ handle: handle.id, response }); },
    duelQueryField() { return { players: [] }; },
    destroyDuel(handle) { state.destroyed.push(handle.id); },
  };
}

test("normalizes structured WASM yes/no prompts without binary round-trip", () => {
  const request = normalizeOcgcoreWasmMessage({
    type: OCG_MESSAGE.SELECT_YESNO, player: 0, description: 123n,
  });
  assert.equal(request.decoded, true);
  assert.equal(request.prompt.kind, "yes_no");
  assert.equal(request.prompt.description, "123");
  assert.deepEqual(request.prompt.options, [false, true]);
});

test("maps typed idle command candidates into the shared prompt contract", () => {
  const request = normalizeOcgcoreWasmMessage({
    type: OCG_MESSAGE.SELECT_IDLECMD, player: 0,
    summons: [{ code: 123, controller: 0, location: 2, sequence: 0 }],
    special_summons: [], pos_changes: [], monster_sets: [], spell_sets: [], activates: [],
    to_bp: true, to_ep: true, shuffle: false,
  });
  assert.equal(request.prompt.kind, "idle_commands");
  assert.equal(request.prompt.actions.summon[0].code, 123);
  assert.equal(request.prompt.phaseChoices.toBattlePhase, true);
});

test("WASM bridge creates isolated duel handles and sends typed responses", async () => {
  const messages = [{ type: OCG_MESSAGE.SELECT_YESNO, player: 0, description: 9n }];
  const core = fakeCore(messages);
  const createBridge = createOcgcoreWasmBridgeFactory({
    core,
    createDuelOptions: () => ({ flags: 0n, seed: [1n, 2n, 3n, 4n], cardReader: () => null, scriptReader: () => null }),
  });
  const first = createOcgcoreSessionAdapter(createBridge());
  first.addCard({ code: 123, team: 0, controller: 0, duelist: 0, location: 1, sequence: 0, position: 1 });
  first.start();
  const batch = first.process();
  assert.equal(batch.status, "awaiting_response");
  const request = batch.selectionRequests[0];
  first.respondToPrompt(request, { value: true });
  assert.deepEqual(core.state.responses[0], {
    handle: 1, response: { type: 3, yes: true },
  });
  await first.destroy();

  const second = createOcgcoreSessionAdapter(createBridge());
  second.start();
  assert.equal(core.state.created, 2);
  assert.equal(second.process().status, "awaiting_response");
  await second.destroy();
  assert.deepEqual(core.state.destroyed, [1, 2]);
});

test("rejects stale typed prompts and unsupported SORT_CHAIN responses", () => {
  const core = fakeCore([{ type: OCG_MESSAGE.SORT_CHAIN, player: 0, cards: [] }]);
  const bridgeFactory = createOcgcoreWasmBridgeFactory({
    core, createDuelOptions: () => ({ flags: 0n, seed: [1n, 2n, 3n, 4n], cardReader: () => null, scriptReader: () => null }),
  });
  const session = createOcgcoreSessionAdapter(bridgeFactory());
  session.start();
  const request = session.process().selectionRequests[0];
  assert.equal(request.prompt.kind, "sort_chain");
  assert.throws(() => session.respondToPrompt(request, { order: [] }), /SORT_CHAIN response/);
  assert.equal(core.state.responses.length, 0);
  session.destroy();
});


test("rejects asynchronous core handles and incomplete new-card records", () => {
  const options = { flags: 0n, seed: [1n, 2n, 3n, 4n], cardReader: () => null, scriptReader: () => null };
  assert.throws(() => createOcgcoreWasmBridge({
    core: { createDuel: () => Promise.resolve({}) }, duelOptions: options,
  }), /sync: true/);
  const core = fakeCore([]);
  const bridge = createOcgcoreWasmBridgeFactory({ core, createDuelOptions: () => options })();
  const session = createOcgcoreSessionAdapter(bridge);
  assert.throws(() => session.addCard({ code: 123, controller: 0, duelist: 0, location: 1, sequence: 0, position: 1 }), /requires integer team/);
  session.destroy();
});
