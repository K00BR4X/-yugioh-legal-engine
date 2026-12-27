import test from "node:test";
import assert from "node:assert/strict";
import { createOcgcoreSessionAdapter } from "./ocgcore-session-adapter.mjs";
import { OCG_DUEL_STATUS, OCG_MESSAGE } from "./ocgcore-protocol.mjs";

function frame(opcode) {
  const bytes = Uint8Array.from([opcode]);
  const out = new Uint8Array(5);
  new DataView(out.buffer).setUint32(0, 1, true);
  out[4] = opcode;
  return out;
}
function mockBridge(batches = []) {
  const calls = [];
  return {
    calls,
    addCard: card => calls.push(["addCard", card]),
    start: () => calls.push(["start"]),
    process: () => { calls.push(["process"]); return batches.shift(); },
    respond: bytes => calls.push(["respond", [...bytes]]),
    queryField: () => ({ field: [] }),
    destroy: () => calls.push(["destroy"]),
  };
}

test("enforces add/start/process/await/respond/end lifecycle", () => {
  const bridge = mockBridge([
    { status: OCG_DUEL_STATUS.AWAITING, messageBuffer: frame(OCG_MESSAGE.SELECT_YESNO) },
    { status: OCG_DUEL_STATUS.END, messageBuffer: new Uint8Array() },
  ]);
  const session = createOcgcoreSessionAdapter(bridge);
  session.addCard({ code: 123, team: 0 });
  assert.throws(() => session.process(), /must be running/);
  session.start();
  assert.throws(() => session.addCard({ code: 456 }), /before the duel starts/);
  const pending = session.process();
  assert.equal(pending.status, "awaiting_response");
  assert.equal(session.lifecycle, "awaiting_response");
  assert.throws(() => session.process(), /response is required/);
  assert.throws(() => session.respond("yes"), /binary data/);
  session.respond(Uint8Array.from([1, 0, 0, 0]));
  assert.equal(session.lifecycle, "running");
  assert.equal(session.process().status, "ended");
  assert.equal(session.lifecycle, "ended");
  assert.throws(() => session.process(), /must be running/);
  session.destroy();
  assert.equal(session.lifecycle, "destroyed");
});

test("copies response bytes before passing them to the bridge", () => {
  const bridge = mockBridge([{ status: OCG_DUEL_STATUS.AWAITING, messageBuffer: frame(OCG_MESSAGE.SELECT_OPTION) }]);
  const session = createOcgcoreSessionAdapter(bridge);
  session.start();
  session.process();
  const original = Uint8Array.from([7, 8, 9]);
  session.respond(original);
  original[0] = 99;
  assert.deepEqual(bridge.calls.find(call => call[0] === "respond")[1], [7, 8, 9]);
});

test("allows only one destruction and blocks calls after destroy", () => {
  const bridge = mockBridge();
  const session = createOcgcoreSessionAdapter(bridge);
  session.destroy();
  session.destroy();
  assert.throws(() => session.start(), /started once/);
  assert.equal(bridge.calls.filter(call => call[0] === "destroy").length, 1);
});

test("requires the documented bridge surface", () => {
  assert.throws(() => createOcgcoreSessionAdapter({}), /addCard/);
});
