# OCGCore selection payload decoder

## Pinned source basis

Layouts implemented here were read from `playerop.cpp` in `edo9300/ygopro-core`, source commit `e7f3e9b461c09c1aca63a291883bb33ac21d6f58`, API 11.0. The location tuple `loc_info` is defined in `card.h` as controller (u8), location (u8), sequence (u32), position (u32). Multi-byte values are little-endian in the message writer.

Relevant source:
- https://github.com/edo9300/ygopro-core/blob/e7f3e9b461c09c1aca63a291883bb33ac21d6f58/playerop.cpp
- https://github.com/edo9300/ygopro-core/blob/e7f3e9b461c09c1aca63a291883bb33ac21d6f58/card.h
- https://github.com/edo9300/ygopro-core/blob/e7f3e9b461c09c1aca63a291883bb33ac21d6f58/ocgapi_constants.h

## Implemented selection decoders

- `SELECT_EFFECTYN`, `SELECT_YESNO`, `SELECT_OPTION`
- `SELECT_POSITION`
- `SELECT_CHAIN`
- `SELECT_CARD`, `SELECT_TRIBUTE`
- `SELECT_IDLECMD`
- `SELECT_BATTLECMD`
- `SELECT_PLACE`, `SELECT_DISFIELD` (decoded zone masks and available slots)
- `SELECT_COUNTER`, `SELECT_SUM`
- `SELECT_UNSELECT_CARD`
- `SORT_CARD`, `SORT_CHAIN`

The decoders preserve player, card code, location tuple, candidate order, count bounds, chain forced/pass semantics, client mode, attack direct-eligibility and phase choices where the source protocol exposes them. The decoder validates complete payload consumption and rejects truncated or trailing bytes.

## Explicitly not implemented yet

Other prompts not yet implemented remain opaque. Decoded placement slots are derived from the pinned v11.0 zone mask; consumers must still respect the requested number of placements and the engine's own response validation. Do not treat a decoded prompt as a standalone strategic action or assume a selected card's code uniquely identifies a physical copy. Candidate references are positional and must be bound to the exact engine snapshot/request.

This is a decoder for the pinned EDOPro core protocol, not Dueling Nexus protocol compatibility. No core is compiled or linked by this module.
