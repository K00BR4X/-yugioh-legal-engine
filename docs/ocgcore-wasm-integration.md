# OCGCore WebAssembly integration research

## Finding: a prebuilt EDOPro core WASM distribution exists

The repository [n1xx1/ocgcore-wasm](https://github.com/n1xx1/ocgcore-wasm) builds ProjectIgnis/EDOPro's `edo9300/ygopro-core` for WebAssembly with Emscripten. The real-core smoke job uses the npm distribution `ocgcore-wasm@0.1.7`, whose provenance points to wrapper source commit `70003ac4ffc55c32f4061d405a926a693ee2cc6a`. The JSR mirror is published at `@n1xx1/ocgcore-wasm@0.1.6`, but its `mod.ts` barrel omits the default `createCore` export documented by the upstream README; use the npm distribution for the current runner.

This gives the project a more practical route than compiling C++ locally or writing a new Emscripten build immediately. It does **not** yet provide a drop-in implementation of this repository's injected binary bridge.

## API shape and required adapter change

The WASM wrapper exposes a typed JavaScript API:
- `createCore({ sync: true })` initializes the synchronous build.
- `createDuel(options)` creates a duel using callbacks for card data and scripts, duel flags, a four-word nonzero seed, and team settings.
- `duelNewCard(handle, cardInfo)`, `startDuel(handle)`, `duelProcess(handle)`, `duelGetMessage(handle)`, `duelSetResponse(handle, response)`, `destroyDuel(handle)`.
- `duelQueryField`, `duelQueryLocation`, `duelQueryCount`, `duelQuery`, and `getVersion` expose state/query operations.

Important difference from the current prototype bridge contract:
- The current injected bridge returns `{ status, messageBuffer }` and accepts encoded binary response bytes.
- The WASM package returns a list of already-decoded `OcgMessage` objects and accepts a typed `OcgResponse` object.
- Therefore, do not route its messages through `parseOcgcoreMessageBuffer()` or its responses through `encodeOcgcoreSelectionResponse()`. That would add an unnecessary binary round-trip and could corrupt prompt semantics.
- The integration should add a separate typed-message normalization path that maps package message discriminants and fields into the project's versioned prompt model, plus a typed response mapper from the existing choice objects to the package's `OcgResponse` union. Keep the current raw C-API bridge path intact for native builds.

The package's documented `OcgMessage` union includes selection prompts such as `SELECT_YESNO`, `SELECT_IDLECMD`, `SELECT_BATTLECMD`, card/chain/tribute/sum/counter/place/disfield and sorting prompts. Its response union includes corresponding typed responses. The package docs describe these as structured objects, not binary payloads.

## Card data and scripts remain a hard prerequisite

The core asks `cardReader(code)` for `OcgCardData` and `scriptReader(name)` for Lua script contents. The example uses a card database loaded from a `cards.cdb` and a local script directory. The repository does not currently provide a version-matched card database or card-script collection. A core that starts without complete, compatible data is not a valid rules oracle.

For every test/replay configuration, pin and record:
- exact npm/JSR package version and package integrity;
- exact upstream `edo9300/ygopro-core` submodule commit and core version;
- matching card database revision and source;
- matching CardScripts revision and source;
- duel flags/ruleset and seed;
- script-reader resolution behavior.

Never silently substitute an unrelated or partial card database. Missing card data/scripts must fail closed and be surfaced in diagnostics.

## License review

The wrapper repository and JSR page advertise MIT for the wrapper package. However, its `.gitmodules` points to `https://github.com/edo9300/ygopro-core.git`, whose core is AGPL-3.0-or-later. The wrapper's package license metadata must not be treated as proof that the linked/compiled core is MIT. Before distributing a bundled WASM/core, inspect the exact source revision's license files, notices and build artifacts and determine the project's AGPL obligations. This repository has not copied or vendored that implementation.

## Compatibility boundary with Dueling Nexus

This WASM build is an EDOPro core, not evidence that Dueling Nexus uses the same core, scripts, card database, ruleset or SEGOC behavior. It cannot attach to a running Nexus duel. Its first legitimate role is an isolated shadow simulator, initialized from a sufficiently complete reconstructed state. Legal actions are certified only relative to the exact pinned simulator configuration, not automatically as proof of Dueling Nexus parity.

## Implementation status in this repository

Implemented in `prototype/ocgcore-wasm-bridge.mjs`:
- `createOcgcoreWasmBridgeFactory({ core, createDuelOptions })` creates a new duel handle for each replay branch while allowing one initialized WASM module to be reused.
- Typed `OcgMessage` selection prompts are normalized into the shared prompt contract; typed `OcgResponse` objects are produced directly after reusing the project's response-choice validation.
- The existing session adapter accepts a bridge-provided typed `respondToPrompt` method; the binary bridge path remains unchanged.
- The bridge exposes field queries and fails closed for `SORT_CHAIN` response because the published wrapper's response union does not provide that response type.
- Fake-core tests cover typed yes/no prompts, idle-command normalization, typed response submission, fresh duel handles and fail-closed unsupported responses.

Not yet completed: the external WASM package is not installed or pinned in this repository, no real WASM binary has been instantiated in CI, and no compatible card database or script collection is bundled or loaded. The fake-core tests verify our adapter contract only.

## Recommended integration sequence

1. Pin an exact `@n1xx1/ocgcore-wasm` release and integrity hash, then add a CI smoke test that instantiates the actual WASM binary.
2. Add a reproducible, explicitly sourced card database and matching scripts; fail on missing card/script lookups.
3. Build deterministic deck/field fixtures and test core startup, prompt processing, query results and cleanup against the real package.
4. Run known rulings/duel fixtures through the core and compare results with Dueling Nexus observations. Keep parity status per feature/ruleset; do not claim general compatibility prematurely.

## Sources inspected

- WASM wrapper repository and README: https://github.com/n1xx1/ocgcore-wasm
- Wrapper package metadata (version, exports and build scripts): https://github.com/n1xx1/ocgcore-wasm/blob/main/package.json
- Wrapper submodule declaration: https://github.com/n1xx1/ocgcore-wasm/blob/main/.gitmodules
- JSR API reference: https://jsr.io/@n1xx1/ocgcore-wasm/doc
- Upstream core repository and AGPL license: https://github.com/edo9300/ygopro-core
- Emscripten WebAssembly compilation documentation: https://emscripten.org/docs/compiling/WebAssembly.html


## Pinned real-core smoke fixture

The repository now includes a GitHub Actions job that downloads the following exact upstream revisions into the ephemeral runner (nothing is committed or uploaded as an artifact). The smoke runner uses the npm distribution rather than the JSR mirror: JSR 0.1.6 currently exposes the source module through an `export *` barrel that omits the default `createCore` initializer, whereas npm 0.1.7 exposes the documented default import.

| Component | Pinned revision |
|---|---|
| `ocgcore-wasm` | npm `0.1.7`; wrapper source commit `70003ac4ffc55c32f4061d405a926a693ee2cc6a` |
| EDOPro `ygopro-core` submodule | `1e3bcfd95560eea7bddd00ef79a13b247d9a6585` |
| ProjectIgnis/BabelCDB | `16eb696437fafa64de5c35b9149ca74fa2f6a4ad` |
| ProjectIgnis/CardScripts | `ca76cb2d7c7cffb886d6dea1548a34129e9cb8c4` |

The fixture extracts 40 distinct cards with `type = 17` (normal monsters) and an OCG/TCG legality bit from the pinned `cards.cdb`. It adds the same 40-card list to both teams, loads `constant.lua` and `utility.lua`, starts a Master Rule 5 duel, waits for a typed decision prompt, submits an available End Phase or pass response through the bridge, and verifies that the core advances without a RETRY message. This tests the real WASM binary and typed bridge path without depending on effect scripts for the chosen normal monsters.

Files:
- `prototype/prepare-ocgcore-smoke-data.py`: deterministic SQLite CDB extraction.
- `prototype/ocgcore-wasm-smoke.ts`: real WASM startup, duel, prompt, response and cleanup.
- `.github/workflows/prototype-tests.yml`: `ocgcore-wasm-smoke` job.

The fixture is a simulator smoke test, not a banlist-valid constructed deck and not a ruling/parity suite. It does not test effect-script execution, Extra Deck mechanics, modern TCG/OCG differences, hidden-information reconstruction, or Dueling Nexus compatibility. Passing it establishes only that this pinned EDOPro core distribution can initialize, process a vanilla-monster duel and accept a typed response with the pinned data files.

The database and script repositories are fetched only in CI and are not redistributed by this project. ProjectIgnis CardScripts is AGPL-3.0-or-later; the core is AGPL-3.0-or-later. Review their notices and source obligations before distributing a combined executable or service. BabelCDB card data is likewise treated as an external upstream resource, not copied into this repository.


The JSR 0.1.6 mirror remains documented as an alternative distribution, but the smoke job intentionally uses the npm 0.1.7 build because it provides the default initializer required by the example API. Package provenance identifies wrapper source commit `70003ac4ffc55c32f4061d405a926a693ee2cc6a`; its submodule pointer is the EDOPro core revision listed above.


## Real effect-script smoke test

The CI smoke suite now also runs a deterministic card-effect scenario using the pinned Lua scripts:
- Each player starts with Mystical Space Typhoon in hand and a face-down Pot of Greed on their own Spell/Trap field.
- The runner reaches the real `SELECT_IDLECMD` prompt and selects Mystical Space Typhoon from the core-offered activatable candidates.
- It answers the real `SELECT_CARD` target prompt by selecting that player's own set Spell/Trap.
- It processes the chain and requires a typed `MOVE` event showing Pot of Greed entering the Graveyard.

The scenario uses the canonical ProjectIgnis script `official/c5318639.lua` for Mystical Space Typhoon. This proves that the pinned Lua script was loaded and that the core executed a card effect through the typed prompt/response bridge. It remains a narrow integration fixture, not a complete effect corpus, full ruling validation or Dueling Nexus parity proof.


## Real-core replay and branching smoke test

The CI job also runs `ocgcore-wasm-explorer-smoke.ts` against the real WASM binary. It creates a fresh core duel for every branch, re-adds the same deterministic 40-card initial decks, reloads the base Lua environment, and uses `createOcgcoreReplayFactory` to replay each recorded prompt/response path. The sequence explorer enumerates only choices offered by the current `SELECT_IDLECMD` prompt and explores one decision layer. It fails if a replay prompt differs, a branch throws, or no choices are produced.

This verifies the real package → typed bridge → session adapter → replay factory → sequence explorer path, including fresh duel handles and deterministic prompt matching. It remains a bounded simulator test; the explorer explicitly reports `legalityCertified: false` and does not establish Nexus parity or full action-space completeness beyond the prompt enumerator.


## Known-state pre-start import boundary

A fourth real-core smoke test verifies that `OCG_DuelNewCard` can construct a known snapshot **before** `startDuel`: for each team it inserts 40 deck cards, one hand card, one face-up monster, one set Spell/Trap, one Graveyard card and one banished card. It sets different starting LP totals and disables opening/turn draws. After the core reaches its first decision window, `duelQueryCount` confirms every requested zone count was preserved exactly.

Observed CI result (run #141, commit `846adba096fd21aca23e820ec807eea589929a4a0523f1e0022ac9a1f40bb387`): both players retained the expected 40/1/1/1/1/1 counts across Deck/Hand/Monster Zone/Spell-Trap Zone/Graveyard/Banished.

This is useful for a future snapshot adapter, but it is not a live mid-duel import. `OcgDuelOptions` only exposes starting LP, opening draw count and draw-per-turn settings; `OcgNewCardInfo` inserts cards before the duel starts. The inspected API does not expose setters for the current turn number/player, current phase, active chain, resolved continuous effects, once-per-turn usage counts or other historical state. The core then begins its own turn/phase flow. Any snapshot-derived simulation must therefore label those missing dimensions and must not claim exact legal-action parity for an arbitrary in-progress Dueling Nexus duel.


## Fail-closed snapshot importer

Implemented in `prototype/ocgcore-snapshot-importer.mjs`:
- `buildOcgcoreSnapshotImportPlan(state, options)` converts a canonical accumulator plus an explicitly complete two-team card inventory into exact `OCG_DuelNewCard` records.
- Requires every team to certify complete Deck, Hand, Monster Zone, Spell/Trap Zone, Extra Deck, Graveyard and banished inventories, plus a non-empty provenance string. Main Deck size is checked against the configurable 40–60 range (or an explicitly requested exact size).
- Requires exact card passcodes with per-card identity evidence/provenance (unknown, inferred, placeholder or fabricated identities are rejected), OCGCore location/position constants, sequence numbers, controller/team, both starting LP values and explicit board-side mapping.
- Cross-checks visible DOM monster/spell slots and known hand identities against the complete inventory.
- Refuses unknown hand identities, any card code without explicit identity evidence, unknown occupied-card identities, missing card positions, unsupported/shared slots, duplicate occupied slots, inventory/count mismatches, and unverified deck/pile completeness.
- Requires explicit `duel.stage === "pre_duel"`, null turn/player/phase/winner, empty chain and no pending decision window. It rejects observed card-movement/LP history, effect activations, runtime usage-counter objects, persistent restrictions/effects and unresolved runtime uncertainty that the pre-start API cannot restore.
- `initializeOcgcoreFromSnapshot(session, plan, {configuredStartingLifePoints})` adds cards and starts only a `ready` plan; on any blocker it adds zero cards and does not start. It also verifies the LP options match the plan and destroys the handle if insertion/start fails partway through.

The accumulator now has an explicit `duel.stage` field defaulting to `unknown`; it does not silently label a live snapshot as pre-duel. The importer also requires an actual normalized DOM snapshot and both hand observations before it will cross-check the inventory. The existing live accumulator intentionally does not meet these requirements: it does not capture full Deck/Extra Deck/Graveyard/banished inventories, reliable battle positions, complete hand identities, starting LP baselines, or a proven pre-duel stage. Therefore its normal output is rejected with explicit blocker codes. This is the correct behavior; the importer does not turn missing information into fabricated cards or a falsely exact simulator state.

The importer creates a **new pre-duel** core state only. It is not a live-duel attach, rewind, or arbitrary mid-duel restore. A future Nexus bridge must first supply a versioned, complete inventory and the missing state dimensions, or use a separately validated replay-from-start strategy.


### Real-core importer integration result

The pinned WASM snapshot smoke now constructs the same canonical accumulator shape and provenance-tagged complete inventory, passes them through `buildOcgcoreSnapshotImportPlan`, and calls `initializeOcgcoreFromSnapshot` to preload the real engine. It then queries both teams' Deck/Hand/MZONE/SZONE/Graveyard/banished counts to verify the import. This exercises the actual importer rather than manually duplicating its `addCard` loop.

The smoke fixture is deliberately a complete synthetic pre-duel state. It validates the importer-to-core integration contract, not the ability to reconstruct a live Nexus game. Normal live accumulator output is still rejected until the missing observations/inventory are genuinely available.


Observed end-to-end importer run: GitHub Actions run #168, commit `30aed429dc95513fec9159b3fe541f25739e42e80a550f90dbe01dbb05d34d8b`, completed both jobs successfully. Node suite: 110/110. Real OCGCore WASM importer smoke: `canonical_snapshot_imported_and_verified_in_real_ocgcore`, 90 card instances inserted; each team retained Deck 40, Hand 1, Monster Zone 1, Spell/Trap Zone 1, Graveyard 1 and banished 1. Starting LP 6200/7300 matched. The fixture uses known test identities with explicit provenance and a fully attested synthetic inventory; it does not reveal or substitute any real opponent hidden cards.
