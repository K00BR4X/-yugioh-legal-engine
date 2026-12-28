# Event Log parser prototype

This directory contains the first executable parsing slice and a full regression fixture for the real Dueling Nexus **Event Log** sample documented in [Case study 001](../docs/case-study-001-dueling-nexus-event-log.md). The first run's measurements are in the [parser results report](../docs/case-study-001-parser-results.md).

## Run tests

Requires Node.js 18 or newer. From the repository root:

```bash
node --test prototype/event-log-parser.test.mjs
```

## Deliberate limitations

- Parses observable text markers only; it does not simulate card effects.
- Does not infer hidden card identities.
- Does not equate repeated visible chain numbers with one chain or assign them global identity.
- Preserves unrecognized lines instead of dropping them.
- Does not reconstruct a complete Game State or certify legality.

The conservative observation reducer is in `event-state-reducer.mjs`; its focused and full-case tests are in `event-state-reducer.test.mjs`. It records explicit turn/phase, attacks, LP loss, named-card observations, anonymous observations, and candidate zone movements. It deliberately does not merge chain summaries or infer complete zones. Run both suites with `node --test prototype/*.test.mjs`. A legal-action generator must wait for a rules-backed state model.


## Live DOM observer prototype

CI downloads the source archive through the GitHub API rather than using Git checkout. This repository uses a SHA-256 Git object format, which is incompatible with the current `actions/checkout` fetch path in GitHub-hosted runners.

`live-dom-observer.mjs` is a passive adapter for the Dueling Nexus 3.0 DOM structure observed in Live Observation 001. It reads rendered field slots and hand contents, recognizes visible passcodes from card-image URLs, and preserves face-down cards as occupied with unknown identity.

It debounces DOM mutations and diffs each stable snapshot against the immediately previous committed snapshot. This avoids repeatedly reporting persistent differences against the original baseline. It does not inspect hidden game state, infer card effects, or establish chain causality.

The observer also captures board-relative bounding-box geometry for field cells, enabling later calibration of shared physical columns without guessing from local slot indices. It does not assign column coordinates until both sides and Extra Monster Zones have been calibrated. It captures rendered `.game-life-bar` values as raw observations. It assigns a side only when explicit `data-side` / `data-player` metadata exists; it never maps bars by their order. Card CSS, transforms, aria/title and explicit data-position attributes are retained as evidence but are not converted into Attack/Defense or face-up/face-down. See [DOM life-point and position evidence](../docs/dom-life-point-position-observation.md).

The browser-console entry point is:

```js
const { observeDuelingNexus } = await import("https://<your-served-module>/live-dom-observer.mjs");
window.ygoObserver?.disconnect();
window.ygoObserver = observeDuelingNexus({
  debounceMs: 300,
  onChange: event => console.log("[YGO TRANSITION]", event)
});
```

The module must be served from a location accessible to the browser; GitHub's raw file URL can be used for a temporary experiment. Stop observation with `window.ygoObserver.disconnect()`. Tests: `node --test prototype/live-dom-observer.test.mjs`.


## DOM / Event Log correlation prototype

`dom-event-correlator.mjs` compares DOM slot transitions with the reducer's `state.zoneMovements`. Supply a trusted card-name-to-passcode mapping (or resolver function); it will correlate only when identity and observed source/destination zones match uniquely.

Example:

```js
import { reduceEventLog } from "./event-state-reducer.mjs";
import { correlateDomWithEventLog } from "./dom-event-correlator.mjs";

const { state } = reduceEventLog(eventLogText);
const result = correlateDomWithEventLog(domTransition, state.zoneMovements, {
  "Kozmo Farmgirl": "31061682"
});
```

A correlation is an identity-and-zone-transition match, **not proof of effect causality, chain resolution, or exact timing**. Multiple candidate movements remain unresolved. Tests: `node --test prototype/dom-event-correlator.test.mjs`.

## Conservative duel-state accumulator

`duel-state-accumulator.mjs` combines successive normalized DOM snapshots into a current rendered-board view while keeping Event Log observations in a separate evidence ledger.

- Field slots retain exact observed DOM IDs, board side, zone, and slot index.
- Physical `column` remains `null` until the cross-side column convention is verified.
- Face-down cards remain occupied with unknown identity; opponent hand backs never become card identities.
- New DOM snapshots replace the current rendered board/hand view, while Event Log movements and card mentions remain evidence rather than being applied as current inventory.
- Event Log movements are not applied to the board until a future correlation layer can establish a sufficiently reliable match.

Run the accumulator tests with `node --test prototype/duel-state-accumulator.test.mjs`.

The accumulator also accepts correlation output through `appendCorrelationEvidence(state, result)`. Matches and unresolved candidates are retained in `eventEvidence.domEventCorrelations` and `eventEvidence.unresolvedCorrelations`; they do **not** rewrite board occupancy. Correlation now preserves observed DOM slot IDs/side/index and distinguishes the Extra Monster Zone from the Extra Deck. Column coordinates remain deliberately unset pending a verified board-coordinate mapping.


## Conservative physical card-instance tracking

The accumulator assigns local `card-instance-N` identifiers to occupied field slots. It preserves an instance across consecutive snapshots in the same slot, including a face-down observation, and can refine an anonymous slot observation when a passcode becomes visible. A visible passcode change creates a new instance. A known card can transfer between slots only when the observed transition has exactly one outgoing and one incoming slot for that passcode. Duplicate-copy ambiguity and moved face-down cards do not inherit identity. These IDs are local observation identities, not simulator/network card IDs. Each instance also keeps a snapshot history and observed slot transitions. A move to another observed field slot is recorded only when unique by visible passcode; leaving the rendered field records a null destination rather than guessing whether the card went to hand, Graveyard, or another zone. Opponent hand cards remain aggregate counts and never receive per-card IDs. Tests: `node --test prototype/duel-state-accumulator.test.mjs`.


## Event Log to physical-instance reconciliation

`appendCorrelationEvidence(state, result)` now attempts a second, stricter link after the DOM/Event Log correlator has matched card identity and both zone endpoints. It links the movement to a `card-instance-N` only when the instance history contains the exact observed source-slot to destination-slot transition for that passcode and exactly one instance matches. If either endpoint lacks a physical slot, the transition is absent, or multiple instances match, the correlation remains unlinked and an unresolved-evidence record is retained. This does not prove effect causality or chain resolution, and it does not rewrite the current board. The current DOM snapshot remains the authority for present occupancy.


## Canonical duel timeline and explicit uncertainty

The accumulator exposes a canonical duel header (turn, turn player, phase, winner, ruleset, chain and decision-window placeholders) and player ledgers. Explicit turn, turn player, phase and winner observations are merged from Event Log reductions. LP losses are retained with the exact player label from the log, without guessing which local side that label represents or inventing an initial LP total. Re-appending the same reduction does not duplicate movement, card-mention, anonymous-observation, ambiguity or LP-change evidence. Chain state and the current decision window remain explicitly unknown until chain/priority evidence is reconstructed; no links or legal responses are fabricated.


## Observed effect and chain ledger

The reducer and accumulator now retain explicit Event Log observations for activations/chaining, visible chain summaries, targets, negation markers and card state changes. These are evidence records, not a reconstructed Chain object: repeated chain numbers are not assigned a global chain identity, activation does not imply resolution, and a negation marker is not generalized into a resolved negation without a reliable link. Persistent effects, restrictions and once-per-turn usage counters remain empty until card-text/rules interpretation can establish their identity, scope, controller, reset condition and resolution status. The ledger is explicitly marked `observed_events_only`.


## Effect lifecycle runtime

`effect-runtime.mjs` is a conservative lifecycle ledger for normalized events emitted by a future rules adapter. It tracks effect definitions, count-limit scope and consumption timing, activation attempts, activation/effect negation, resolution, applied persistent effects/restrictions, and explicit expiry events. It does not parse or execute Lua and does not certify action legality. See [effect runtime and EDOPro integration research](../docs/effect-runtime-and-edopro-integration.md). Tests: `node --test prototype/effect-runtime.test.mjs`.


The canonical accumulator now includes an `effectRuntime` state, and `appendEffectRuntimeEvent(state, event)` applies normalized lifecycle events without conflating them with raw Event Log observations. A restriction enters the active state only after a resolved effect is explicitly reported as applied, and expires only on its declared reset event. This interface is an integration seam for a future ocgcore adapter, not proof that Dueling Nexus currently supplies these lifecycle facts.


## OCGCore binary protocol boundary

`ocgcore-protocol.mjs` parses the outer length-prefixed binary message buffer returned by `OCG_DuelGetMessage`, names known opcodes, and preserves opaque payload bytes. Selection opcodes are exposed as typed prompts when a version-pinned decoder exists; unsupported and malformed payloads remain opaque. The module never fabricates legal actions. Tests: `node --test prototype/ocgcore-protocol.test.mjs`. See [OCGCore adapter research](../docs/ocgcore-adapter-research.md).


## OCGCore binary protocol and session adapter

- `ocgcore-protocol.mjs` validates the length-prefixed binary message envelope, maps known opcodes, and preserves unknown/opaque payloads.
- `ocgcore-session-adapter.mjs` enforces the bridge lifecycle and only accepts binary responses after the engine reports AWAITING.
- Version-pinned selection prompts are decoded, and supported responses can be encoded; `legalActions` remains null because prompts are simulator choices, not strategic recommendations.
- These modules use an injected mockable bridge interface. No native or WASM ocgcore binary is included or compiled here.

Tests: `node --test prototype/ocgcore-*.test.mjs`. Research and compatibility boundary: [OCGCore adapter research](../docs/ocgcore-adapter-research.md).


## Typed OCGCore selection prompts

`ocgcore-selection-decoder.mjs` decodes version-pinned layouts for yes/no, effect yes/no, options, positions, chains, card/tribute selections, idle commands and battle commands. `normalizeOcgcoreBatch()` now includes these typed prompts in `decisionWindow.prompts`, while malformed and not-yet-supported payloads remain explicitly undecoded. This still does not turn prompts into strategy recommendations; prompt candidates are only the core's current choices. Tests: `node --test prototype/ocgcore-selection-decoder.test.mjs prototype/ocgcore-protocol.test.mjs`.


The typed selection decoder now also handles placement/disable-field masks, counter allocation, sum-selection mandatory/optional groups, select/unselect-card prompts, and card/chain sorting. The exact layouts are pinned to the EDOPro core source revision in `docs/ocgcore-selection-decoder.md`; unsupported messages remain opaque.


## OCGCore response encoding and session loop

`ocgcore-response-encoder.mjs` encodes the response layouts verified against the pinned EDOPro core source. `session.respondToPrompt(request, choice)` binds a response to the exact prompt object from the current awaiting batch, rejects stale prompt references, encodes the choice, and sends it to the injected bridge. Supported response families include yes/no, options, positions, chains, idle/battle commands, card/tribute/sum selections, select/unselect, placement, counters and sorting. See [response encoder research](../docs/ocgcore-response-encoder.md). Tests: `node --test prototype/ocgcore-response-encoder.test.mjs prototype/ocgcore-session-adapter.test.mjs`.

This is still a protocol/session harness. There is no compiled native/WASM core, no card database/script bundle, and no Dueling Nexus live-duel attachment.


## Bounded OCGCore sequence explorer

`ocgcore-sequence-explorer.mjs` builds a bounded response tree by branching only on decoded choices offered by the current core prompt. Its default enumerator exhausts yes/no, option, position, chain, idle-command and battle-command choices. Combinatorial prompts require a custom enumerator that explicitly declares whether its response set is exhaustive; heuristic subsets remain marked incomplete.

Each branch requires a fresh independent session from `createSessionAtPath(path)`, which must replay the initial duel setup and all prior prompt responses. The module does not pretend OCGCore can clone or rewind a duel. It marks opaque/multiple prompts, replay failures, depth/node budgets and incomplete enumerations explicitly. It is a simulator response tree, not a strategic move generator, and `legalityCertified` remains false. See [bounded sequence explorer](../docs/ocgcore-sequence-explorer.md). Tests: `node --test prototype/ocgcore-sequence-explorer.test.mjs`.


## OCGCore replay factory

`ocgcore-replay-factory.mjs` implements `createSessionAtPath(path)` for the sequence explorer. It creates a fresh bridge/session per branch, calls a supplied `configure(session)` callback to establish the exact same initial duel, replays prior responses through the typed prompt adapter, and fails closed if a prompt signature differs. See [replay factory documentation](../docs/ocgcore-replay-factory.md). Tests: `node --test prototype/ocgcore-replay-factory.test.mjs`. A real native/WASM bridge and deterministic duel setup are still external requirements.


## Prebuilt OCGCore WebAssembly research

A prebuilt EDOPro core WASM distribution is available as the npm package `ocgcore-wasm@0.1.7` (source commit pinned in the integration document). It exposes structured `OcgMessage` and `OcgResponse` objects, unlike the raw binary bridge contract currently used by this prototype. It therefore needs a separate typed bridge/normalizer; do not pass its messages through the binary protocol parser or its choices through the binary response encoder. The package still requires compatible card database and Lua scripts, and its EDOPro core is not proven compatible with Dueling Nexus. See [WASM integration research](../docs/ocgcore-wasm-integration.md). No WASM dependency or binary has been added to this repository yet.


## Typed OCGCore WebAssembly bridge

`ocgcore-wasm-bridge.mjs` adapts the structured `OcgMessage[]` / `OcgResponse` API exposed by `ocgcore-wasm@0.1.7` to the existing session and replay interfaces. It normalizes typed selection prompts into the shared prompt contract and maps validated choices back to typed responses. It deliberately does not serialize typed messages back into binary buffers.

Example wiring (after installing and initializing a pinned package version):

```js
import createCore, { OcgDuelMode } from "@n1xx1/ocgcore-wasm";
import { createOcgcoreWasmBridgeFactory } from "./ocgcore-wasm-bridge.mjs";
import { createOcgcoreReplayFactory } from "./ocgcore-replay-factory.mjs";

const core = await createCore({ sync: true });
const createBridge = createOcgcoreWasmBridgeFactory({
  core,
  createDuelOptions: () => ({
    flags: OcgDuelMode.MODE_MR5,
    seed: [1n, 2n, 3n, 4n],
    team1: { drawCountPerTurn: 1, startingDrawCount: 5, startingLP: 8000 },
    team2: { drawCountPerTurn: 1, startingDrawCount: 5, startingLP: 8000 },
    cardReader: code => cardDatabase.get(code) ?? null,
    scriptReader: name => scriptDatabase.get(name) ?? null,
  }),
});
const createSessionAtPath = createOcgcoreReplayFactory({
  createBridge,
  configure: session => {
    for (const card of exactInitialCards) session.addCard(card);
    session.start();
  },
});
```

The same initialized core may host multiple independent duel handles; each replay branch gets a new handle and must receive identical deterministic options, initial cards, database, scripts and seed. The caller owns card/script loading and must fail on missing data. The typed bridge supports current selection prompts except `SORT_CHAIN` responses, which the published wrapper's response union does not expose; that case fails closed. The included tests use a fake core API and do not prove the external WASM binary, database or scripts are operational. Tests: `node --test prototype/ocgcore-wasm-bridge.test.mjs`.


### Real WASM smoke test

GitHub Actions now has a separate `ocgcore-wasm-smoke` job. It fetches pinned upstream revisions of the JSR WASM package, ProjectIgnis/BabelCDB and CardScripts, creates a deterministic 40-normal-monster fixture, initializes the real synchronous WASM core, starts a duel, submits one typed response and verifies the core advances without rejecting it. The downloads stay in the ephemeral CI runner; no external card database, Lua scripts or WASM binary are committed.

The smoke test is intentionally narrow: vanilla monsters only, Master Rule 5, and no claim of Dueling Nexus parity. See [the integration research and pinned inputs](../docs/ocgcore-wasm-integration.md).


The same CI job now includes a second, effect-level smoke: Mystical Space Typhoon is activated from hand, the bridge answers the core's target-selection prompt, and the test verifies that the targeted face-down Pot of Greed is moved to the Graveyard by the real ProjectIgnis Lua script. This exercises a real effect script, not only duel startup and phase selection. See [effect smoke details](../docs/ocgcore-wasm-integration.md).


A third real-core smoke now exercises the actual replay/branching stack: it starts a fresh duel for each branch, replays the exact prior prompt choices, verifies deterministic prompt signatures, and explores one layer of choices from the real idle-command prompt. This validates the sequence explorer against the WASM engine rather than only a fake bridge. The result remains explicitly uncertified for legality and Nexus parity.


A fourth real-core smoke confirms that a known board snapshot can be preloaded before `startDuel` (deck, hand, monster zone, Spell/Trap zone, Graveyard, banished cards and starting LP). This is only a pre-start initialization path. OCGCore v11 does not expose setters for the live turn/phase/chain/effect-use history, so it cannot be attached to an arbitrary ongoing Dueling Nexus duel. See [the exact import boundary](../docs/ocgcore-wasm-integration.md).


## Fail-closed OCGCore snapshot importer

`ocgcore-snapshot-importer.mjs` builds a validated pre-duel import plan from the canonical accumulator and an explicitly complete, provenance-tagged inventory. It checks both players' zone completeness, card identities, positions, exact hand contents, deck sizes, visible DOM slots, LP, board-side mapping and the pre-duel/empty-chain boundary. Unknown identities remain unknown.

`initializeOcgcoreFromSnapshot(session, plan, {configuredStartingLifePoints})` refuses blocked plans before adding any card or starting the core. The normal live accumulator is currently expected to be blocked because it does not yet know full pile/deck contents, reliable battle positions, starting LP baselines or a pre-duel stage. This is intentional: no fake card identities or partial "successful" imports. See [importer boundary and blocker semantics](../docs/ocgcore-wasm-integration.md).

Tests: `node --test prototype/ocgcore-snapshot-importer.test.mjs`.


The real WASM snapshot smoke now routes its deterministic synthetic pre-duel state through `buildOcgcoreSnapshotImportPlan` and `initializeOcgcoreFromSnapshot`; it no longer manually reimplements the card insertion loop. The importer validates inventory provenance, both teams' complete zones, known identities, exact hand contents, observed field slots/positions, LP and empty pre-duel history before calling the real core. Main Deck size defaults to the configurable 40–60 range. Failed insertion destroys the partial handle. See [the real integration result and limitations](../docs/ocgcore-wasm-integration.md).


The canonical duel state now carries `duel.stage` (default `unknown`); only an explicitly established `pre_duel` stage can pass the importer. The importer also rejects non-null timeline fields, movement/LP history, and the actual keyed-object effect runtime counters/restrictions, not just array-shaped ledger entries.


Every inventory card now also requires `identityKnown: true` and explicit `identityProvenance`. The importer rejects unknown, inferred, placeholder or fabricated passcodes, including for hidden zones; a card database lookup alone does not prove that a card is actually present in a player's hidden deck/hand.


Import planning also requires at least one normalized DOM field snapshot and both players' hand observations. It cannot treat an empty/uninitialized accumulator as a board state.


## Live duel readiness diagnostics

`duel-state-readiness.mjs` exposes `buildDuelStateReadinessReport(state)` for the current live accumulator. It distinguishes a missing DOM zone node from an observed empty slot, lists unidentified occupied cards and opponent-hand cards, and reports missing battle positions, LP, timeline, chain/window, and complete pile inventory. It is deliberately diagnostic-only: even a report with no detected blockers would still return `importable: false`, because the live observer does not establish a complete pre-duel inventory or restorable effect history. It never assigns identities to hidden cards or treats a rendered Deck/Graveyard container as a complete card list.

Tests: `node --test prototype/duel-state-readiness.test.mjs`.


The live DOM observer now also preserves the card wrapper/image CSS class, inline style and transform as raw presentation evidence. The accumulator retains this metadata per occupied slot. These values are intentionally **not** translated into face-up/face-down or Attack/Defense position: board-side rendering (for example, a 180-degree opponent-side rotation) can be confused with game position. A later rules-aware normalizer must establish the mapping from observed DN markup before the importer can accept battle positions.


## Integrated live duel monitor

`duel-monitor.mjs` composes the passive DOM observer, canonical accumulator, Event Log reducer, optional trusted card-name/passcode resolver, DOM/Event Log correlator and readiness diagnostics. It applies the initial DOM snapshot immediately, accepts debounced DOM transitions, and exposes `ingestEventLog(text)`, `refresh()`, `getState()`, `getReadiness()` and `stop()`.

The monitor is append-only for Event Log evidence: pass the complete currently available log text when it changes; repeated lines are deduplicated by the accumulator's event keys. A supplied card-code resolver is required before text card names can be matched to visible passcodes. Correlations remain evidence links with `causalCertainty: "not_established"`; they never rewrite current board occupancy or establish chain resolution.

Raw card wrapper/image CSS class, style and transform evidence is retained in each canonical card observation. It is not interpreted as face-up/face-down or Attack/Defense until the Dueling Nexus presentation mapping is verified. The readiness report remains diagnostic-only and never certifies legality or live OCGCore importability.

Tests: `node --test prototype/duel-monitor.test.mjs prototype/live-dom-observer.test.mjs prototype/duel-state-accumulator.test.mjs`.


## Automatic Dueling Nexus capture userscript

`dueling-nexus-capture.user.js` is an experimental Tampermonkey userscript. Install it once; it starts automatically on Dueling Nexus, records rendered board/hand transitions and attempts to capture visible Game Log/Event Log text. It adds an **Exportar partida** button that downloads a JSON file. The current 3.0 log selector is not yet verified, so inspect `diagnostics.detectedLogContainers` and `logLines` in the first export before relying on log coverage. See [automatic capture installation and limitations](../docs/dueling-nexus-capture-userscript.md).

### Exported browser-capture analysis

`analyzeDuelCapture(capture)` in `capture-analysis.mjs` consumes the JSON exported by the Tampermonkey userscript. It filters individual `game-log-entry` records, preserves each entry's observation timestamp and capture certainty, runs the existing conservative Event Log parser/reducer, and reports board snapshot/transition counts. Adjacent identical text is reported as a diagnostic only; it is never silently deduplicated because repeated identical events can be legitimate.

Example:

```js
import { readFile } from "node:fs/promises";
import { analyzeDuelCapture } from "./capture-analysis.mjs";

const capture = JSON.parse(await readFile("duel-capture.json", "utf8"));
const analysis = analyzeDuelCapture(capture);
console.log(analysis.metrics, analysis.state);
```

This is offline analysis of an exported capture. It does not upload data or claim that DOM changes are causally linked to Event Log entries.
