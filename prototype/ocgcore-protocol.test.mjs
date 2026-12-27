import test from "node:test";
import assert from "node:assert/strict";
import {
  OCG_DUEL_STATUS,
  OCG_MESSAGE,
  parseOcgcoreMessageBuffer,
  normalizeOcgcoreBatch,
} from "./ocgcore-protocol.mjs";

function frame(...payloads) {
  const parts = [];
  for (const payload of payloads) {
    const bytes = Uint8Array.from(payload);
    const prefix = new Uint8Array(4);
    new DataView(prefix.buffer).setUint32(0, bytes.length, true);
    parts.push(prefix, bytes);
  }
  return parts.reduce((all, part) => {
    const next = new Uint8Array(all.length + part.length);
    next.set(all); next.set(part, all.length); return next;
  }, new Uint8Array());
}

test("parses multiple length-prefixed messages and preserves opaque payload bytes", () => {
  const messages = parseOcgcoreMessageBuffer(frame([OCG_MESSAGE.NEW_TURN, 1], [OCG_MESSAGE.CHAINING, 0, 1, 2, 3]));
  assert.equal(messages.length, 2);
  assert.equal(messages[0].name, "NEW_TURN");
  assert.deepEqual([...messages[0].payload], [1]);
  assert.equal(messages[1].name, "CHAINING");
  assert.deepEqual([...messages[1].payload], [0, 1, 2, 3]);
});

test("preserves unknown opcodes instead of discarding them", () => {
  const [message] = parseOcgcoreMessageBuffer(frame([250, 9, 8]));
  assert.equal(message.knownOpcode, false);
  assert.equal(message.name, null);
  assert.deepEqual([...message.payload], [9, 8]);
});

test("rejects truncated prefixes, zero lengths and truncated frames", () => {
  assert.throws(() => parseOcgcoreMessageBuffer(Uint8Array.from([1, 2, 3])), RangeError);
  assert.throws(() => parseOcgcoreMessageBuffer(frame([])), RangeError);
  assert.throws(() => parseOcgcoreMessageBuffer(Uint8Array.from([3, 0, 0, 0, 4, 1])), RangeError);
});

test("awaiting status does not fabricate selectable candidates or legal actions", () => {
  const result = normalizeOcgcoreBatch({
    status: OCG_DUEL_STATUS.AWAITING,
    messageBuffer: frame([OCG_MESSAGE.SELECT_CHAIN, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  });
  assert.equal(result.status, "awaiting_response");
  assert.equal(result.selectionRequests.length, 1);
  assert.equal(result.selectionRequests[0].decoded, true);
  assert.equal(result.selectionRequests[0].prompt.kind, "chain");
  assert.deepEqual(result.selectionRequests[0].prompt.candidates, []);
  assert.equal(result.decisionWindow.completeness, "selection_payloads_decoded");
  assert.equal(result.legalActions, null);
  assert.equal(result.legalityCertified, false);
});

test("normalizes continuing and ended statuses without inventing a decision", () => {
  assert.equal(normalizeOcgcoreBatch({ status: OCG_DUEL_STATUS.CONTINUE, messageBuffer: new Uint8Array() }).status, "continuing");
  assert.equal(normalizeOcgcoreBatch({ status: OCG_DUEL_STATUS.END, messageBuffer: new Uint8Array() }).status, "ended");
  assert.throws(() => normalizeOcgcoreBatch({ status: 99, messageBuffer: new Uint8Array() }), TypeError);
});
