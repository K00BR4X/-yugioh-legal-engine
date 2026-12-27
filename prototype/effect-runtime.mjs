/**
 * Conservative runtime for effect lifecycle facts supplied by a rules adapter.
 *
 * This module does NOT parse or execute EDOPro Lua. Card scripts contain
 * executable condition/cost/target/operation callbacks; only a rules engine
 * can evaluate those callbacks faithfully. This runtime tracks normalized
 * definitions and lifecycle events emitted by such an adapter.
 */

const clone = value => structuredClone(value);

const VALID_SCOPES = new Set(["per_copy", "per_card_name", "per_effect", "per_player"]);
const VALID_CONSUMPTION = new Set(["on_attempt", "on_activation_not_negated"]);
const VALID_RESETS = new Set(["each_turn", "duel"]);
const VALID_APPLICATIONS = new Set(["restriction", "continuous_effect", "replacement", "modifier"]);
const VALID_EXPIRY_EVENTS = new Set([
  "turn_end", "phase_end", "chain_end", "source_leaves_field",
  "source_flips_face_down", "duel_end"
]);

export function createEffectRuntimeState() {
  return {
    schemaVersion: 1,
    turnToken: null,
    definitions: {},
    activations: {},
    usageCounters: {},
    persistentEffects: {},
    restrictions: {},
    uncertainty: [],
    provenance: "normalized_rules_adapter_events",
  };
}

function validateDefinition(definition) {
  if (!definition || typeof definition.effectId !== "string" || !definition.effectId.trim()) {
    throw new TypeError("Effect definition requires a non-empty effectId");
  }
  if (definition.cardCode == null) throw new TypeError("Effect definition requires cardCode");
  if (definition.usage) {
    const { limit, scope, consumeOn, reset } = definition.usage;
    if (!Number.isInteger(limit) || limit < 1) throw new TypeError("usage.limit must be a positive integer");
    if (!VALID_SCOPES.has(scope)) throw new TypeError("Unsupported usage scope");
    if (!VALID_CONSUMPTION.has(consumeOn)) throw new TypeError("Unsupported usage consumption timing");
    if (!VALID_RESETS.has(reset)) throw new TypeError("Unsupported usage reset");
  }
  if (definition.application) {
    if (!VALID_APPLICATIONS.has(definition.application.kind)) throw new TypeError("Unsupported application kind");
    const expiry = definition.application.duration?.event;
    if (!VALID_EXPIRY_EVENTS.has(expiry)) throw new TypeError("Application requires a supported explicit expiry event");
  }
}

export function registerEffectDefinition(previousState, definition) {
  validateDefinition(definition);
  const state = clone(previousState ?? createEffectRuntimeState());
  const existing = state.definitions[definition.effectId];
  if (existing && JSON.stringify(existing) !== JSON.stringify(definition)) {
    throw new Error("An effectId cannot be redefined with different semantics");
  }
  state.definitions[definition.effectId] = clone(definition);
  return state;
}

function usageCounterKey(definition, event, turnToken) {
  const usage = definition.usage;
  if (!usage) return null;
  let subject;
  if (usage.scope === "per_copy") {
    if (event.sourceInstanceId == null) return null;
    subject = String(event.sourceInstanceId) + ":" + definition.effectId;
  } else if (usage.scope === "per_card_name") {
    subject = String(usage.key ?? definition.cardCode);
  } else if (usage.scope === "per_effect") {
    subject = definition.effectId;
  } else {
    subject = usage.key ?? definition.effectId;
    if (event.controller == null) return null;
    subject = String(event.controller) + ":" + subject;
  }
  if (subject == null) return null;
  const period = usage.reset === "duel" ? "duel" : String(event.turnToken ?? turnToken ?? "turn_unknown");
  return [period, usage.scope, subject].join("|");
}

export function canUseEffect(state, effectId, context = {}) {
  const definition = state?.definitions?.[effectId];
  if (!definition) return { legal: false, reason: "effect_definition_unknown" };
  if (!definition.usage) return { legal: true, reason: "no_declared_usage_limit" };
  const key = usageCounterKey(definition, context, state.turnToken);
  if (!key) return { legal: false, reason: "usage_scope_identity_unknown" };
  const used = state.usageCounters[key] ?? 0;
  return {
    legal: used < definition.usage.limit,
    reason: used < definition.usage.limit ? "usage_available" : "usage_limit_reached",
    used,
    limit: definition.usage.limit,
    counterKey: key,
  };
}

function consumeUsage(state, definition, event) {
  if (!definition.usage) return;
  const key = usageCounterKey(definition, event, state.turnToken);
  if (!key) {
    state.uncertainty.push({
      kind: "usage_not_counted_missing_scope_identity",
      effectId: definition.effectId,
      activationId: event.activationId,
      eventType: event.type,
    });
    return;
  }
  state.usageCounters[key] = (state.usageCounters[key] ?? 0) + 1;
}

function expireApplications(state, event) {
  for (const bucket of ["persistentEffects", "restrictions"]) {
    for (const [id, application] of Object.entries(state[bucket])) {
      const expiry = application.duration?.event;
      const sourceScopedExpiry = expiry === "source_leaves_field" || expiry === "source_flips_face_down";
      const matchesEvent = expiry === event.type && !sourceScopedExpiry;
      const matchesSource = expiry === "source_leaves_field" &&
        event.type === "source_leaves_field" &&
        event.sourceInstanceId != null &&
        event.sourceInstanceId === application.sourceInstanceId;
      const matchesFaceDown = expiry === "source_flips_face_down" &&
        event.type === "source_flips_face_down" &&
        event.sourceInstanceId != null &&
        event.sourceInstanceId === application.sourceInstanceId;
      if (matchesEvent || matchesSource || matchesFaceDown) {
        application.status = "expired";
        application.expiredBy = event.type;
        application.expiredAt = event.eventId ?? null;
        delete state[bucket][id];
      }
    }
  }
}

export function applyEffectRuntimeEvent(previousState, event) {
  if (!event || typeof event.type !== "string") throw new TypeError("A normalized effect runtime event is required");
  const state = clone(previousState ?? createEffectRuntimeState());

  if (event.type === "turn_start" && event.turnToken != null) {
    state.turnToken = String(event.turnToken);
  }
  expireApplications(state, event);

  if (event.type === "activation_attempt" || event.type === "activation_not_negated") {
    const definition = state.definitions[event.effectId];
    if (!definition) {
      state.uncertainty.push({ kind: "activation_without_effect_definition", effectId: event.effectId ?? null, eventId: event.eventId ?? null });
      return state;
    }
    if (!event.activationId) throw new TypeError("Activation events require activationId");
    const prior = state.activations[event.activationId];
    if (prior) {
      if (event.type === "activation_not_negated" && prior.status === "attempted") {
        prior.status = "activation_not_negated";
        if (definition.usage && definition.usage.consumeOn === "on_activation_not_negated" && prior.usageConsumed !== true) {
          consumeUsage(state, definition, { ...event, ...prior });
          prior.usageConsumed = true;
        }
      }
      return state;
    }
    const activation = {
      activationId: event.activationId,
      effectId: event.effectId,
      sourceInstanceId: event.sourceInstanceId ?? null,
      controller: event.controller ?? null,
      turnToken: event.turnToken ?? state.turnToken,
      chainId: event.chainId ?? null,
      status: event.type === "activation_attempt" ? "attempted" : "activation_not_negated",
      provenance: event.provenance ?? "rules_adapter",
    };
    state.activations[event.activationId] = activation;
    if (definition.usage &&
        ((definition.usage.consumeOn === "on_attempt" && event.type === "activation_attempt") ||
         (definition.usage.consumeOn === "on_activation_not_negated" && event.type === "activation_not_negated"))) {
      consumeUsage(state, definition, { ...event, ...activation });
      activation.usageConsumed = true;
    }
    return state;
  }

  if (event.type === "activation_negated" || event.type === "effect_negated" ||
      event.type === "effect_resolved") {
    const activation = state.activations[event.activationId];
    if (!activation) {
      state.uncertainty.push({ kind: "lifecycle_event_without_activation", eventType: event.type, activationId: event.activationId ?? null });
      return state;
    }
    if (event.type === "activation_negated") {
      activation.status = "activation_negated";
      activation.resolution = "not_resolved";
      return state;
    }
    if (event.type === "effect_negated") {
      activation.status = "effect_negated";
      activation.resolution = "negated";
      return state;
    }
    activation.status = "resolved";
    activation.resolution = event.applied === true ? "applied" : event.applied === false ? "resolved_without_application" : "application_unknown";
    if (event.applied !== true) return state;

    const definition = state.definitions[activation.effectId];
    const application = definition?.application;
    if (!application) return state;
    const id = event.applicationId ?? activation.activationId;
    const record = {
      id,
      effectId: activation.effectId,
      sourceInstanceId: activation.sourceInstanceId,
      controller: activation.controller,
      kind: application.kind,
      payload: clone(application.payload ?? {}),
      duration: clone(application.duration),
      appliedAt: event.eventId ?? null,
      status: "active",
      provenance: event.provenance ?? "rules_adapter_resolution",
    };
    if (application.kind === "restriction") state.restrictions[id] = record;
    else state.persistentEffects[id] = record;
    return state;
  }

  if (event.type === "duel_end") {
    state.activations = {};
  }
  return state;
}
