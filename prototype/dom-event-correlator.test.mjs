import test from "node:test";
import assert from "node:assert/strict";
import { correlateDomWithEventLog } from "./dom-event-correlator.mjs";
import { reduceEventLog } from "./event-state-reducer.mjs";

const domEvent = {
  changes: [
    {
      type: "field",
      before: { zone: "Monster Zone", cardCode: "31061682" },
      after: { zone: "Monster Zone", cardCode: null },
    },
    {
      type: "field",
      before: { zone: "Banishment", cardCode: null },
      after: { zone: "Banishment", cardCode: "31061682" },
    },
  ],
};

test("correlates same visible passcode and matching source/destination zones", () => {
  const movements = [{
    card: "Kozmo Farmgirl",
    from: "Monster Zone",
    to: "Banishment",
    line: 12,
  }];
  const result = correlateDomWithEventLog(domEvent, movements, {
    "Kozmo Farmgirl": "31061682",
  });

  assert.equal(result.correlated.length, 1);
  assert.equal(result.correlated[0].relation, "identity_and_zone_transition_match");
  assert.equal(result.correlated[0].causalCertainty, "not_established");
  assert.equal(result.unmatchedDom.length, 0);
});

test("does not choose between multiple matching Event Log movements", () => {
  const movements = [
    { card: "Kozmo Farmgirl", from: "Monster Zone", to: "Banishment", line: 12 },
    { card: "Kozmo Farmgirl", from: "Monster Zone", to: "Banishment", line: 18 },
  ];
  const result = correlateDomWithEventLog(domEvent, movements, {
    "Kozmo Farmgirl": "31061682",
  });

  assert.equal(result.correlated.length, 0);
  assert.deepEqual(result.unresolvedEvents[0].candidateLines, [12, 18]);
});

test("does not infer identity when no trusted passcode mapping exists", () => {
  const result = correlateDomWithEventLog(domEvent, [
    { card: "Unknown card", from: "Monster Zone", to: "Banishment", line: 12 },
  ], {});

  assert.equal(result.correlated.length, 0);
  assert.equal(result.unmatchedDom.length, 1);
});


test("correlates a card leaving the visible hand into a field zone", () => {
  const handToField = {
    changes: [
      {
        type: "hand",
        before: { side: "player", cards: [{ cardCode: "31061682" }] },
        after: { side: "player", cards: [] },
      },
      {
        type: "field",
        before: { zone: "Monster Zone", cardCode: null },
        after: { zone: "Monster Zone", cardCode: "31061682" },
      },
    ],
  };
  const result = correlateDomWithEventLog(handToField, [
    { card: "Kozmo Farmgirl", from: "Hand", to: "Monster Zone", line: 7 },
  ], { "Kozmo Farmgirl": "31061682" });

  assert.equal(result.correlated.length, 1);
  assert.deepEqual(result.correlated[0].dom.from, ["hand"]);
  assert.deepEqual(result.correlated[0].dom.to, ["monster zone"]);
});


test("integrates Event Log reducer output with DOM hand-to-field transitions", () => {
  const { state } = reduceEventLog(
    "[K0BR4X]: Kozmo Farmgirl was Summoned from the Hand"
  );
  const dom = {
    changes: [
      {
        type: "hand",
        before: { side: "player", cards: [{ cardCode: "31061682" }] },
        after: { side: "player", cards: [] },
      },
      {
        type: "field",
        before: { zone: "Monster Zone", cardCode: null },
        after: { zone: "Monster Zone", cardCode: "31061682" },
      },
    ],
  };
  const result = correlateDomWithEventLog(dom, state.zoneMovements, {
    "Kozmo Farmgirl": "31061682",
  });

  assert.equal(state.zoneMovements[0].from, "Hand");
  assert.equal(state.zoneMovements[0].to, "Monster Zone");
  assert.equal(result.correlated.length, 1);
  assert.equal(result.correlated[0].causalCertainty, "not_established");
});


test("keeps Extra Monster Zone distinct from Extra Deck and records physical slot evidence", () => {
  const dom = {
    changes: [
    {
      type: "hand",
      side: "player",
      before: { cards: [{ cardCode: "31061682" }] },
      after: { cards: [] },
    },
    {
      type: "field",
      zone: "game-field-extra-monster1",
      before: { zone: "Extra Monster Zone", boardSide: "shared", slotIndex: 1, cardCode: null },
      after: { zone: "Extra Monster Zone", boardSide: "shared", slotIndex: 1, cardCode: "31061682" },
    }],
  };
  const result = correlateDomWithEventLog(dom, [
    { card: "Kozmo Farmgirl", from: "Hand", to: "Extra Monster Zone", line: 22 },
  ], { "Kozmo Farmgirl": "31061682" });
  assert.equal(result.correlated.length, 1);
  assert.equal(result.correlated[0].dom.to[0], "extra monster zone");
  assert.deepEqual(result.correlated[0].dom.slots[0], {
    id: "game-field-extra-monster1",
    boardSide: "shared",
    slotIndex: 1,
    direction: "to",
  });
});


test("does not correlate when only one endpoint of the movement is observed", () => {
  const partial = {
    changes: [{
      type: "field",
      zone: "game-field-player-monster2",
      before: { zone: "Monster Zone", boardSide: "player", slotIndex: 2, cardCode: null },
      after: { zone: "Monster Zone", boardSide: "player", slotIndex: 2, cardCode: "31061682" },
    }],
  };
  const result = correlateDomWithEventLog(partial, [
    { card: "Kozmo Farmgirl", from: "Hand", to: "Monster Zone", line: 31 },
  ], { "Kozmo Farmgirl": "31061682" });
  assert.equal(result.correlated.length, 0);
  assert.equal(result.unmatchedDom.length, 1);
});

test("exposes passcode identity separately from observed physical slot evidence", () => {
  const withSlots = {
    changes: [
      { type: "field", zone: "game-field-player-monster1", before: { zone: "Monster Zone", boardSide: "player", slotIndex: 1, cardCode: "31061682" }, after: { zone: "Monster Zone", boardSide: "player", slotIndex: 1, cardCode: null } },
      { type: "field", zone: "game-field-player-banished", before: { zone: "Banishment", boardSide: "player", cardCode: null }, after: { zone: "Banishment", boardSide: "player", cardCode: "31061682" } },
    ],
  };
  const result = correlateDomWithEventLog(withSlots, [
    { card: "Kozmo Farmgirl", from: "Monster Zone", to: "Banishment", line: 12 },
  ], { "Kozmo Farmgirl": "31061682" });
  assert.equal(result.correlated[0].identityKey, "31061682");
  assert.equal(result.correlated[0].observedSlots.length, 2);
  assert.equal(result.correlated[0].observedSlots[0].id, "game-field-player-monster1");
});
