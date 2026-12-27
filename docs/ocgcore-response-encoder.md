# OCGCore selection response encoder

This module encodes response byte layouts for the pinned EDOPro core protocol revision documented in [the selection decoder research](./ocgcore-selection-decoder.md). The layouts were checked against `playerop.cpp` response validation and EDOPro's `DuelClient::SetResponseI` / `SetResponseB` implementation.

Supported:
- Signed 32-bit integer responses: yes/no, effect yes/no, option index, position mask, chain candidate index or optional pass.
- Packed 32-bit action type/index: idle and battle command menus.
- Candidate index arrays: card, tribute, sum, and select/unselect prompts.
- Placement triplets: player, location, sequence.
- Signed 16-bit counter allocations, one per candidate.
- Sort permutations as byte indices, or one-byte cancellation.

The encoder validates prompt bounds, candidate indexes, duplicate selections, offered phase transitions, available placement slots, counter capacities and exact counter totals. It does not claim that a strategy choice is good or that the core will accept it. The core remains authoritative and can still reject responses.

Unsupported prompt responses throw; no fallback bytes are guessed. Do not reuse response bytes for a different prompt or session. This is an EDOPro/OCGCore response adapter, not Dueling Nexus compatibility.


## Session integration

`createOcgcoreSessionAdapter()` exposes `respondToPrompt(request, choice)`. It accepts only the exact decoded request object from the current awaiting batch, encodes the choice with this module, and sends the bytes through the bridge. Prompt objects from earlier batches and unsupported/malformed requests are rejected before bytes reach the core.
