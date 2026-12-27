# Effect runtime and EDOPro script integration research

## Findings from Project Ignis / EDOPro

Project Ignis CardScripts states that its card scripts are written in Lua 5.3 and target the embedded interpreter in ocgcore. Each effect script can define executable condition, cost, target and operation callbacks. The scripting guide describes `Effect.SetCountLimit`, `SetCondition`, `SetCost`, `SetTarget` and `SetOperation` as separate mechanisms. Consequently, card scripts are not declarative effect descriptions that can safely be converted to legal actions by regex or static text parsing.

Sources:
- ProjectIgnis/CardScripts README: https://github.com/ProjectIgnis/CardScripts
- SCRAPI book, card scripts: https://projectignis.github.io/scrapi-book/getting-started/setup.html
- Understanding a Card Script: https://github-wiki-see.page/m/ProjectIgnis/CardScripts/wiki/4-%E2%80%90-Understanding-a-Card-Script
- EDOPro chain helper: https://github.com/ProjectIgnis/CardScripts/blob/master/chain.lua

The scripts are useful as the authoritative executable card-behavior layer for the matching EDOPro/ocgcore build. They are not, by themselves, a safe static database of activation legality. The eventual adapter should ask ocgcore to evaluate condition/cost/target/operation callbacks and translate its decision prompts and lifecycle messages into normalized events.

## Implemented prototype: `effect-runtime.mjs`

The prototype is a conservative lifecycle ledger, not a Lua interpreter and not an independent Yu-Gi-Oh! rules engine. It accepts normalized events from a future rules adapter and tracks:

- Effect definitions with stable IDs and card passcodes.
- Usage limits, scopes and consumption timing.
- Activation attempts, activation negation, effect negation and resolution.
- Restrictions and persistent applications created only when a resolved effect is explicitly marked as applied.
- Explicit expiry events such as turn end, phase end, chain end, source leaving the field, source flipping face-down, or duel end.
- Uncertainty when an activation has no registered definition or a lifecycle event has no matching activation.

Usage metadata distinguishes `on_attempt` from `on_activation_not_negated`, because "use" and "activate" count limits can behave differently when an activation is negated. Scopes are explicit: per physical copy, per card name, per effect, or per player. Each-turn counters are namespaced by a supplied turn token; duel counters persist for the duel.

## Adapter contract

The next adapter must emit canonical events only after obtaining them from a compatible rules core or a verified manual ruling layer:

- `turn_start`: `{ turnToken }`
- `activation_attempt`: `{ effectId, activationId, sourceInstanceId, controller, chainId }`
- `activation_not_negated`: same identity fields, emitted only when activation is not negated
- `activation_negated`: `{ activationId }`
- `effect_negated`: `{ activationId }`
- `effect_resolved`: `{ activationId, applied: boolean }`
- Expiry events: `turn_end`, `phase_end`, `chain_end`, `source_leaves_field`, `source_flips_face_down`, `duel_end`

The `applied` flag must mean the effect operation actually applied its declared application, not merely that the chain link reached resolution. If the adapter cannot determine that, it must omit the flag; the runtime will preserve `application_unknown`.

## Deliberate limitations

- No arbitrary Lua execution or static Lua-to-rules translation.
- No effect definitions are invented from card names or prose.
- No usage count is consumed if the relevant identity/scope is unknown.
- No restriction or persistent effect is created from activation alone.
- No action is declared legal by this module.
- EDOPro and Dueling Nexus compatibility, format/ruleset alignment, card database alignment and licensing remain to be validated before relying on the core for recommendations.
