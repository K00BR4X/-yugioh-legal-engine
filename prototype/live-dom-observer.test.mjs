import test from "node:test";
import assert from "node:assert/strict";
import {
  diffDuelingNexusSnapshots,
  readDuelingNexusSnapshot,
} from "./live-dom-observer.mjs";

function fakeNode({ id = "", src = "", text = "", children = [], attrs = {}, className = "", rect = null } = {}) {
  return {
    id,
    className,
    textContent: text,
    innerText: text,
    getBoundingClientRect: rect ? () => rect : undefined,
    getAttribute(name) { return name === "src" ? src : (attrs[name] ?? null); },
    querySelector(selector) {
      if (selector.includes("card-image-element")) return children.find(x => x.kind === "image") ?? null;
      if (selector.includes("game-field-zone-content")) return children.find(x => x.kind === "card") ?? null;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === ".game-field-stats-text") return children.filter(x => x.kind === "stat");
      if (selector === ".game-field-card") return children.filter(x => x.kind === "card");
      if (selector === ".game-life-bar-part") return children.filter(x => x.kind === "life-part");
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
    querySelectorAll: selector => selector === "td.game-field-zone[id]" ? [monster, spell] : [],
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


test("preserves raw CSS orientation evidence without labeling battle position", () => {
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
    querySelectorAll: selector => selector === "td.game-field-zone[id]" ? [zone] : [],
    getElementById: () => null,
  });
  const observed = snapshot.field[0].presentation;
  assert.equal(observed.cardTransform, "rotate(90deg)");
  assert.equal(observed.imageTransform, "rotate(180deg)");
  assert.equal(snapshot.field[0].battlePosition, undefined);
});


test("captures rendered life-point values without guessing player side", () => {
  const playerLife = fakeNode({
    id: "life-display-a",
    className: "game-life-bar",
    text: "7,500",
    attrs: { "aria-label": "Life points", "data-side": "player" },
  });
  const opponentLife = fakeNode({
    id: "life-display-b",
    className: "game-life-bar",
    text: "6,200",
  });
  const snapshot = readDuelingNexusSnapshot({
    querySelectorAll: selector => selector === ".game-life-bar"
      ? [playerLife, opponentLife]
      : [],
    getElementById: () => null,
  });
  assert.deepEqual(snapshot.lifePoints.map(item => item.value), [7500, 6200]);
  assert.equal(snapshot.lifePoints[0].side, "player");
  assert.equal(snapshot.lifePoints[1].side, null);
});

test("preserves explicit data-position as evidence but does not infer battle position", () => {
  const image = {
    kind: "image",
    style: {},
    className: "card-image-element",
    getAttribute: name => name === "src" ? "/assets/card-images/common/71413901.jpg" : null,
  };
  const card = {
    kind: "card",
    className: "game-field-card",
    style: {},
    getAttribute: name => name === "data-position" ? "defense" : null,
    querySelector: selector => selector.includes("card-image-element") ? image : null,
  };
  const zone = fakeNode({
    id: "game-field-player-monster2",
    children: [{ kind: "card", ...card }],
  });
  const snapshot = readDuelingNexusSnapshot({
    querySelectorAll: selector => selector === "td.game-field-zone[id]" ? [zone] : [],
    getElementById: () => null,
  });
  assert.equal(snapshot.field[0].presentation.dataPosition, "defense");
  assert.equal(snapshot.field[0].battlePosition, undefined);
});


test("captures board-relative field cell geometry without assigning columns", () => {
  const board = fakeNode({
    id: "game-field",
    rect: { left: 100, top: 200, width: 900, height: 600 },
  });
  const zone = fakeNode({
    id: "game-field-player-monster3",
    rect: { left: 460, top: 500, width: 100, height: 100 },
  });
  const snapshot = readDuelingNexusSnapshot({
    querySelectorAll: selector => selector === "td.game-field-zone[id]" ? [zone] : [],
    getElementById: id => id === "game-field" ? board : null,
  });
  assert.deepEqual(snapshot.field[0].geometry, {
    left: 460,
    top: 500,
    width: 100,
    height: 100,
    centerX: 510,
    centerY: 550,
    boardRelativeCenterX: 410,
    boardRelativeCenterY: 350,
    coordinateSpace: "game_field_relative",
  });
});


test("emits a semantic diff when rendered life points change", () => {
  const before = { field: [], hands: [], lifePoints: [{ side: "player", value: 8000 }] };
  const after = { field: [], hands: [], lifePoints: [{ side: "player", value: 7500 }] };
  const changes = diffDuelingNexusSnapshots(before, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].type, "life_points");
  assert.equal(changes[0].after[0].value, 7500);
});
