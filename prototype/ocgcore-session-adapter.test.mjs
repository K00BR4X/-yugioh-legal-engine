import test from "node:test";
import assert from "node:assert/strict";
import { createOcgcoreSessionAdapter } from "./ocgcore-session-adapter.mjs";
import { OCG_DUEL_STATUS, OCG_MESSAGE } from "./ocgcore-protocol.mjs";

function frame(opcode, payload = new Uint8Array()) {
  const bytes = new Uint8Array(1 + payload.length);
  bytes[0] = opcode;
  bytes.set(payload, 1);
  const out = new Uint8Array(4 + bytes.length);
  new DataView(out.buffer).setUint32(0, bytes.length, true);
  out.set(bytes, 4);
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

test("responds to the exact current typed prompt and rejects stale prompt references",()=>{
 const payload=Uint8Array.from([0, 42,0,0,0,0,0,0,0]);
 const bridge=mockBridge([{status:OCG_DUEL_STATUS.AWAITING,messageBuffer:frame(OCG_MESSAGE.SELECT_YESNO,payload)}]);
 const session=createOcgcoreSessionAdapter(bridge);
 session.start();
 const batch=session.process();
 const prompt=batch.selectionRequests[0];
 assert.equal(prompt.decoded,true);
 assert.equal(session.respondToPrompt(prompt,{value:true}),undefined);
 assert.deepEqual(bridge.calls.find(c=>c[0]==="respond")[1],[1,0,0,0]);
 assert.throws(()=>session.respondToPrompt(prompt,{value:false}),/only while the core is awaiting/);
});

test("does not accept a prompt from an earlier awaiting batch",()=>{
 const payload=Uint8Array.from([0, 42,0,0,0,0,0,0,0]);
 const bridge=mockBridge([
  {status:OCG_DUEL_STATUS.AWAITING,messageBuffer:frame(OCG_MESSAGE.SELECT_YESNO,payload)},
  {status:OCG_DUEL_STATUS.AWAITING,messageBuffer:frame(OCG_MESSAGE.SELECT_YESNO,payload)},
 ]);
 const session=createOcgcoreSessionAdapter(bridge);
 session.start();
 const first=session.process().selectionRequests[0];
 session.respondToPrompt(first,{value:false});
 const second=session.process().selectionRequests[0];
 assert.notEqual(first,second);
 assert.throws(()=>session.respondToPrompt(first,{value:true}),/current awaiting batch/);
});
