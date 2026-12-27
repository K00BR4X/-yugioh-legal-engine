# OCGCore WebAssembly integration research

## Finding: a prebuilt EDOPro core WASM distribution exists

The repository [n1xx1/ocgcore-wasm](https://github.com/n1xx1/ocgcore-wasm) builds ProjectIgnis/EDOPro's `edo9300/ygopro-core` for WebAssembly with Emscripten. Its published JSR package is `@n1xx1/ocgcore-wasm`; JSR documents browser, Node.js and Deno support. The GitHub repository's current `package.json` reports version `0.1.7`, while the JSR documentation page inspected during this research showed `0.1.6`. Pin an exact published version and integrity hash before adopting it; do not use a floating latest dependency.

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

## Recommended integration sequence

1. Add a typed WASM bridge behind the existing session/replay factory without changing the binary bridge.
2. Add fixture tests for every supported typed prompt and response family, comparing the normalized prompt semantics with the existing binary decoder/encoder where layouts overlap.
3. Pin the package and core version; add a CI smoke test that creates, starts, processes and destroys a tiny deterministic duel.
4. Add a reproducible, explicitly sourced card database and matching scripts; fail on missing card/script lookups.
5. Run known rulings/duel fixtures through the core and compare results with Dueling Nexus observations. Keep parity status per feature/ruleset; do not claim general compatibility prematurely.

## Sources inspected

- WASM wrapper repository and README: https://github.com/n1xx1/ocgcore-wasm
- Wrapper package metadata (version, exports and build scripts): https://github.com/n1xx1/ocgcore-wasm/blob/main/package.json
- Wrapper submodule declaration: https://github.com/n1xx1/ocgcore-wasm/blob/main/.gitmodules
- JSR API reference: https://jsr.io/@n1xx1/ocgcore-wasm/doc
- Upstream core repository and AGPL license: https://github.com/edo9300/ygopro-core
- Emscripten WebAssembly compilation documentation: https://emscripten.org/docs/compiling/WebAssembly.html
