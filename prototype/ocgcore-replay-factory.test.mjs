import test from "node:test";
import assert from "node:assert/strict";
import { createOcgcoreReplayFactory } from "./ocgcore-replay-factory.mjs";
import { OCG_DUEL_STATUS, OCG_MESSAGE } from "./ocgcore-protocol.mjs";

function frame(opcode, payload = []) {
  const body = Uint8Array.from([opcode, ...payload]);
  const out = new Uint8Array(4 + body.length);
  new DataView(out.buffer).setUint32(0, body.length, true);
  out.set(body, 4);
  return out;
}
function yesNoBuffer(description = 1) {
  const payload = new Uint8Array(9);
  payload[0] = 0;
  new DataView(payload.buffer).setBigUint64(1, BigInt(description), true);
  return frame(OCG_MESSAGE.SELECT_YESNO, payload);
}

test("creates fresh bridge, configures it, and replays recorded choices", async () => {
  const bridges = [];
  const factory = createOcgcoreReplayFactory({
    createBridge: async () => {
      const bridge = { responses: [], destroyed: false,
        addCard() {},
        start() {},
        process() {
          return this.responses.length
            ? { status: OCG_DUEL_STATUS.END, messageBuffer: new Uint8Array() }
            : { status: OCG_DUEL_STATUS.AWAITING, messageBuffer: yesNoBuffer() };
        },
        respond(bytes) { this.responses.push([...bytes]); },
        destroy() { this.destroyed = true; },
      };
      bridges.push(bridge);
      return bridge;
    },
    configure: async session => { session.addCard({ code: 123 }); session.start(); },
  });
  const first = await factory([]);
  const request = (await first.process()).selectionRequests[0];
  await first.destroy();
  const branch = await factory([{ request, choice: { value: true } }]);
  assert.deepEqual(bridges[1].responses, [[1, 0, 0, 0]]);
  assert.equal(branch.lifecycle, "running");
  await branch.destroy();
  assert.equal(bridges[0].destroyed, true);
  assert.equal(bridges[1].destroyed, true);
});

test("rejects replay when the prompt differs from the recorded branch", async () => {
  const factory = createOcgcoreReplayFactory({
    createBridge: () => ({
      addCard() {}, start() {},
      process: () => ({ status: OCG_DUEL_STATUS.AWAITING, messageBuffer: yesNoBuffer(0) }),
      respond() {}, destroy() {},
    }),
    configure: session => session.start(),
  });
  const reference = {
    decoded: true, opcode: OCG_MESSAGE.SELECT_YESNO, name: "SELECT_YESNO",
    prompt: { kind: "yes_no", player: 0, description: 1, options: [false, true] },
  };
  await assert.rejects(
    factory([{ request: reference, choice: { value: true } }]),
    /Prompt mismatch/,
  );
});

test("rejects an early terminal duel and destroys the failed branch", async () => {
  let destroyed = false;
  const factory = createOcgcoreReplayFactory({
    createBridge: () => ({
      addCard() {}, start() {},
      process: () => ({ status: OCG_DUEL_STATUS.END, messageBuffer: new Uint8Array() }),
      respond() {}, destroy() { destroyed = true; },
    }),
    configure: session => session.start(),
  });
  const request = { decoded: true, opcode: 13, prompt: { kind: "yes_no", options: [false, true] } };
  await assert.rejects(factory([{ request, choice: { value: true } }]), /Duel ended/);
  assert.equal(destroyed, true);
});

test("requires a newly configured running session", async () => {
  const factory = createOcgcoreReplayFactory({
    createBridge: () => ({ addCard() {}, start() {}, process() {}, respond() {}, destroy() {} }),
    configure: () => {},
  });
  await assert.rejects(factory([]), /must start the duel/);
});


test("enforces maxReplaySteps before allocating a branch", async () => {
  let created = 0;
  const factory = createOcgcoreReplayFactory({
    createBridge: () => {
      created++;
      return { addCard() {}, start() {}, process() {}, respond() {}, destroy() {} };
    },
    configure: session => session.start(),
    maxReplaySteps: 1,
  });
  const step = { request: { decoded: true }, choice: { value: true } };
  await assert.rejects(factory([step, step]), /exceeds maxReplaySteps 1/);
  assert.equal(created, 0);
});
