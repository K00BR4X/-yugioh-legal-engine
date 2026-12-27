# OCGCore adapter: protocol boundary and compatibility findings

## Source inspection

This design is based on the public `edo9300/ygopro-core` API and its current source inspection. The inspected API reports version 11.0 in `ocgapi_types.h`; the adapter must record the exact core commit and API version used by any built binary.

Relevant source files:
- `ocgapi.h`: lifecycle, process, message, response and query API.
- `ocgapi_types.h`: `OCG_DuelOptions`, callbacks, `OCG_NewCardInfo`, statuses.
- `ocgapi_constants.h`: message opcode constants, phases, locations, ruleset flags.
- `ocgapi.cpp`: actual lifecycle implementation.
- `common.h`: internal symbolic locations and core constants.

Repository inspected: https://github.com/edo9300/ygopro-core
Inspected source commit: `e7f3e9b461c09c1aca63a291883bb33ac21d6f58`
License: AGPL-3.0-or-later. No upstream source code is copied into this prototype; the opcode names/numbers and API concepts are used as protocol interoperability metadata. Any future linking, vendoring, or distribution of the core and card scripts requires a deliberate AGPL compliance decision.

## Confirmed API lifecycle

1. `OCG_CreateDuel` creates a duel using callbacks for card data and scripts. The card reader and script reader are mandatory; the RNG seed must not be all zero.
2. `OCG_DuelNewCard` adds explicitly described cards to engine zones. The adapter must supply a complete, consistent deck/field setup; it cannot simply attach itself to an arbitrary live Dueling Nexus duel.
3. `OCG_StartDuel` starts the state machine.
4. `OCG_DuelProcess` advances processing and returns END, AWAITING, or CONTINUE.
5. `OCG_DuelGetMessage` returns a binary message buffer. The buffer must be copied before subsequent core calls invalidate it.
6. `OCG_DuelSetResponse` submits a binary response to the engine.
7. Query APIs expose counts and card/field information.

The public API describes a standalone simulation lifecycle, not an attach-to-existing-duel or import-live-state API. This means the initial integration is a *shadow simulation/replay harness*: reconstruct an engine-compatible state from observed public data and feed controlled actions/events. It cannot claim exact parity with Dueling Nexus until card database, scripts, ruleset, options, RNG and state import semantics are validated.

## Message protocol boundary

The public source defines numeric message opcodes such as `MSG_SELECT_CHAIN`, `MSG_SELECT_CARD`, `MSG_CHAINING`, `MSG_CHAIN_SOLVED`, `MSG_CHAIN_NEGATED`, `MSG_NEW_TURN`, and `MSG_NEW_PHASE`. The message buffer is framed as repeated little-endian 32-bit message lengths followed by that many bytes; a 2025 upstream issue includes a concrete consumer example reading the length prefix then copying the message bytes.

The prototype `ocgcore-protocol.mjs`:
- Parses and validates the outer length-prefixed framing.
- Exposes opcode names when known and preserves unknown opcodes.
- Copies opaque payload bytes so later buffer reuse cannot corrupt evidence.
- Recognizes that selection opcodes are decision requests.
- Does **not** decode selection candidates, chain link identity, card locations, or resolution semantics yet.
- Never returns a legal action list or legality certification.

This is intentional. Each opcode has its own binary payload layout; treating the first byte as a complete semantic event would be unsafe.

## Adapter contract and next steps

A native/WASM bridge must expose a stable host contract:

- `createDuel(options, callbacks)`
- `addCard(card)`
- `start()`
- `process()` -> `{ status, messageBuffer }`
- `respond(bytes)`
- `queryField()`, `queryLocation(query)`
- `destroy()`

The bridge must pin:
- exact `ygopro-core` commit and API version;
- matching CardScripts commit;
- matching card database version;
- Lua version/build configuration;
- duel flags and ruleset/banlist;
- message decoder version.

Then implement opcode-specific payload decoders from the matching core's definitions and client handling code. Selection messages must become typed prompts with candidate IDs and response encoders. Only after that can the legal-action generator treat core-generated candidates as engine-legal under that exact simulation configuration.

## Compatibility warning: Dueling Nexus

EDOPro's own client documentation says its core fork has accumulated changes and is incompatible with simulators not derived from that fork. The existence of the C API does not prove that Dueling Nexus uses this core, shares its card scripts, or has equivalent ruleset flags. No direct live attach/import interface was found in the inspected public API.

## Sources

- Core repository and README: https://github.com/edo9300/ygopro-core
- API header: https://github.com/edo9300/ygopro-core/blob/master/ocgapi.h
- API types: https://github.com/edo9300/ygopro-core/blob/master/ocgapi_types.h
- Constants and message opcodes: https://github.com/edo9300/ygopro-core/blob/master/ocgapi_constants.h
- API implementation: https://github.com/edo9300/ygopro-core/blob/master/ocgapi.cpp
- Upstream discussion with message-buffer parsing example: https://github.com/edo9300/ygopro-core/issues/169
- EDOPro incompatibility statement: https://github.com/ProjectIgnis/EDOPro

## Session lifecycle guard

The prototype `ocgcore-session-adapter.mjs` wraps a future native/WASM bridge and enforces the C API lifecycle: cards may be added before start, processing is allowed only while running, a response is required after an AWAITING status, responses must be binary, and the session cannot be reused after END/destroy. It copies response bytes before handing them to the bridge. It is a lifecycle guard with a mocked test bridge, not a compiled ocgcore binding.
