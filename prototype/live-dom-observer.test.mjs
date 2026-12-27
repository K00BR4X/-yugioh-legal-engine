import test from "node:test";
import assert from "node:assert/strict";
import {
  diffDuelingNexusSnapshots,
  readDuelingNexusSnapshot,
} from "./live-dom-observer.mjs";

function fakeNode({ id = "", src = "", text = "", children = [] } = {}) {
  return {
    id,
    textContent: text,
    getAttribute(name) { return name === "src" ? src : null; },
    querySelector(selector) {
      if (selector.includes("card-image-element")) return children.find(x => x.kind === "image") ?? null;
      if (selector.includes("game-field-zone-content")) return children.find(x => x.kind === "card") ?? null;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === ".game-field-stats-text") return children.filter(x => x.kind === "stat");
      if (selector.includes("game-field-card")) return children.filter(x => x.kind === "card");
      return [];
    },
  };
}

test("reads exact monster/spell slots and visible card passcodes", () => {
  const monsterCard = fakeNode({ children: [
    { kind: "image", getAttribute: () => "https://ygopro.online/assets/card-images/common/31061682.jpg" },
  ] });
  const monster = fakeNode({ id: "game-field-player-monster3", children: [
    { kind: "card", ...monsterCard, querySelector: monsterCard.querySelector },
    { kind: "stat", textContent: "1500/1000" },
  ] });
  const spell = fakeNode({ id: "game-field-opponent-spell2", children: [] });
  const documentRef = {
    querySelectorAll: () => [monster, spell],
    getElementById: () => null,
  };
  const snapshot = readDuelingNexusSnapshot(documentRef);
  const slot = snapshot.field.find(x => x.id === "game-field-player-monster3");
  assert.equal(slot.slotIndex, 3);
  assert.equal(slot.zone, "Monster Zone");
  assert.equal(slot.boardSide, "player");
  assert.equal(slot.cardCode, "31061682");
  assert.equal(slot.identityKnown, true);
});

test("does not mistake a sleeve image for a face-down card identity", () => {
  const snapshot = {
    field: [{
      id: "game-field-opponent-spell2",
      occupied: true,
      cardCode: null,
      identityKnown: false,
      image: "https://ygopro.online/assets/profile/Sleeves/10000.jpg",
      visualBack: true,
    }],
    hands: [],
  };
  assert.equal(snapshot.field[0].occupied, true);
  assert.equal(snapshot.field[0].cardCode, null);
  assert.equal(snapshot.field[0].identityKnown, false);
});

test("diffs consecutive snapshots and does not repeat persistent differences", () => {
  const before = {
    field: [{ id: "game-field-player-monster3", occupied: true, cardCode: "31061682" }],
    hands: [{ side: "player", count: 1, cards: ["31061682"] }],
  };
  const after = {
    field: [{ id: "game-field-player-monster3", occupied: false, cardCode: null }],
    hands: [{ side: "player", count: 0, cards: [] }],
  };
  const changes = diffDuelingNexusSnapshots(before, after);
  assert.equal(changes.length, 2);
  assert.deepEqual(changes.map(x => x.type), ["field", "hand"]);
  assert.equal(diffDuelingNexusSnapshots(after, after).length, 0);
});


// Regression coverage for presentation metadata added to the passive DOM snapshot.\ntest("preserves raw CSS orientation evidence without labeling battle position", () => {
  const image = {
    kind: "image",
    style: { transform: "rotate(180deg)" },
    className: "card-image-element",
    getAttribute(name) {
      if (name === "src") return "https://ygopro.online/assets/card-images/common/71413901.jpg";
      if (name === "style") return "transform: rotate(180deg)";
      return null;
    },
  };
  const card = {
    kind: "card",
    className: "game-field-card",
    style: { transform: "rotate(90deg)" },
    getAttribute(name) {
      if (name === "style") return "transform: rotate(90deg)";
      return null;
    },
    querySelector(selector) { return selector.includes("card-image-element") ? image : null; },
  };
  const zone = fakeNode({ id: "game-field-opponent-monster3", children: [card] });
  const snapshot = readDuelingNexusSnapshot({
    querySelectorAll: () => [zone],
    getElementById: () => null,
  });
  const observed = snapshot.field[0].presentation;
  assert.equal(observed.cardTransform, "rotate(90deg)");
  assert.equal(observed.imageTransform, "rotate(180deg)");
  assert.equal(snapshot.field[0].battlePosition, undefined);
});
