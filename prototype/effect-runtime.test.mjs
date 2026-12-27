import test from "node:test";
import assert from "node:assert/strict";
import {
  createEffectRuntimeState,
  registerEffectDefinition,
  canUseEffect,
  applyEffectRuntimeEvent,
} from "./effect-runtime.mjs";

const oncePerTurnDefinition = (overrides = {}) => ({
  effectId: "card-100-effect-1",
  cardCode: "100",
  usage: { limit: 1, scope: "per_card_name", consumeOn: "on_attempt", reset: "each_turn" },
  ...overrides,
});

test("registers effect definitions and rejects unsupported or incomplete metadata", () => {
  const state = registerEffectDefinition(createEffectRuntimeState(), oncePerTurnDefinition());
  assert.ok(state.definitions["card-100-effect-1"]);
  assert.throws(() => registerEffectDefinition(state, { effectId: "bad", cardCode: "1", usage: { limit: 1 } }), TypeError);
});

test("tracks a once-per-turn use by card name and turn token", () => {
  let state = registerEffectDefinition(createEffectRuntimeState(), oncePerTurnDefinition());
  assert.equal(canUseEffect(state, "card-100-effect-1", { controller: 0 }).legal, true);
  state = applyEffectRuntimeEvent(state, { type: "turn_start", turnToken: "turn-1" });
  state = applyEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "card-100-effect-1", activationId: "a1", controller: 0, sourceInstanceId: "copy-a" });
  assert.equal(canUseEffect(state, "card-100-effect-1", { controller: 0, turnToken: "turn-1" }).legal, false);
  assert.equal(canUseEffect(state, "card-100-effect-1", { controller: 0, turnToken: "turn-2" }).legal, true);
});

test("distinguishes use-count consumption from activation-count consumption", () => {
  let state = registerEffectDefinition(createEffectRuntimeState(), oncePerTurnDefinition({
    effectId: "activation-counted", usage: { limit: 1, scope: "per_effect", consumeOn: "on_activation_not_negated", reset: "each_turn" }
  }));
  state = applyEffectRuntimeEvent(state, { type: "turn_start", turnToken: "t1" });
  state = applyEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "activation-counted", activationId: "a1", controller: 0 });
  assert.equal(canUseEffect(state, "activation-counted", { controller: 0 }).legal, true);
  state = applyEffectRuntimeEvent(state, { type: "activation_negated", activationId: "a1" });
  assert.equal(canUseEffect(state, "activation-counted", { controller: 0 }).legal, true);
  state = applyEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "activation-counted", activationId: "a2", controller: 0 });
  state = applyEffectRuntimeEvent(state, { type: "activation_not_negated", effectId: "activation-counted", activationId: "a2", controller: 0 });
  assert.equal(canUseEffect(state, "activation-counted", { controller: 0 }).legal, false);
});

test("does not apply a persistent restriction when activation or effect is negated", () => {
  let state = registerEffectDefinition(createEffectRuntimeState(), {
    effectId: "restriction-source", cardCode: "200",
    application: { kind: "restriction", payload: { specialSummonLocked: true }, duration: { event: "turn_end" } }
  });
  state = applyEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "restriction-source", activationId: "a1" });
  state = applyEffectRuntimeEvent(state, { type: "activation_negated", activationId: "a1" });
  assert.deepEqual(state.restrictions, {});
  state = applyEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "restriction-source", activationId: "a2" });
  state = applyEffectRuntimeEvent(state, { type: "effect_resolved", activationId: "a2", applied: true });
  assert.equal(state.restrictions.a2.status, "active");
  assert.equal(state.restrictions.a2.payload.specialSummonLocked, true);
});

test("expires restrictions only on their declared event", () => {
  let state = registerEffectDefinition(createEffectRuntimeState(), {
    effectId: "turn-lock", cardCode: "300",
    application: { kind: "restriction", payload: { specialSummonLocked: true }, duration: { event: "turn_end" } }
  });
  state = applyEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "turn-lock", activationId: "a1" });
  state = applyEffectRuntimeEvent(state, { type: "effect_resolved", activationId: "a1", applied: true });
  state = applyEffectRuntimeEvent(state, { type: "phase_end" });
  assert.equal(state.restrictions.a1.status, "active");
  state = applyEffectRuntimeEvent(state, { type: "turn_end" });
  assert.equal(state.restrictions.a1, undefined);
});

test("source-leave expiry is scoped to the exact physical source instance", () => {
  let state = registerEffectDefinition(createEffectRuntimeState(), {
    effectId: "source-bound", cardCode: "400",
    application: { kind: "continuous_effect", payload: { attackBonus: 500 }, duration: { event: "source_leaves_field" } }
  });
  state = applyEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "source-bound", activationId: "a1", sourceInstanceId: "instance-a" });
  state = applyEffectRuntimeEvent(state, { type: "effect_resolved", activationId: "a1", applied: true });
  state = applyEffectRuntimeEvent(state, { type: "source_leaves_field", sourceInstanceId: "instance-b" });
  assert.equal(state.persistentEffects.a1.status, "active");
  state = applyEffectRuntimeEvent(state, { type: "source_leaves_field", sourceInstanceId: "instance-a" });
  assert.equal(state.persistentEffects.a1, undefined);
});

test("records missing definitions and unmatched lifecycle events as uncertainty", () => {
  let state = applyEffectRuntimeEvent(createEffectRuntimeState(), { type: "activation_attempt", effectId: "missing", activationId: "a1" });
  state = applyEffectRuntimeEvent(state, { type: "effect_resolved", activationId: "no-such-activation", applied: true });
  assert.equal(state.uncertainty.length, 2);
});

test("shares a per-card-name count limit across effects using the same name key", () => {
  let state = createEffectRuntimeState();
  state = registerEffectDefinition(state, oncePerTurnDefinition({ effectId: "name-effect-a", usage: { limit: 1, scope: "per_card_name", key: "shared-name", consumeOn: "on_attempt", reset: "each_turn" } }));
  state = registerEffectDefinition(state, oncePerTurnDefinition({ effectId: "name-effect-b", usage: { limit: 1, scope: "per_card_name", key: "shared-name", consumeOn: "on_attempt", reset: "each_turn" } }));
  state = applyEffectRuntimeEvent(state, { type: "turn_start", turnToken: "t1" });
  state = applyEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "name-effect-a", activationId: "a1", controller: 0 });
  assert.equal(canUseEffect(state, "name-effect-b", { controller: 0 }).legal, false);
});

test("does not consume an activation-count limit twice for duplicate confirmation events", () => {
  let state = registerEffectDefinition(createEffectRuntimeState(), oncePerTurnDefinition({
    effectId: "confirmed-once", usage: { limit: 1, scope: "per_effect", consumeOn: "on_activation_not_negated", reset: "each_turn" }
  }));
  state = applyEffectRuntimeEvent(state, { type: "turn_start", turnToken: "t1" });
  state = applyEffectRuntimeEvent(state, { type: "activation_attempt", effectId: "confirmed-once", activationId: "a1", controller: 0 });
  state = applyEffectRuntimeEvent(state, { type: "activation_not_negated", effectId: "confirmed-once", activationId: "a1", controller: 0 });
  const afterFirst = Object.values(state.usageCounters).reduce((sum, count) => sum + count, 0);
  state = applyEffectRuntimeEvent(state, { type: "activation_not_negated", effectId: "confirmed-once", activationId: "a1", controller: 0 });
  const afterDuplicate = Object.values(state.usageCounters).reduce((sum, count) => sum + count, 0);
  assert.equal(afterFirst, 1);
  assert.equal(afterDuplicate, 1);
});
