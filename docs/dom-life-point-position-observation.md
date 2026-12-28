# DOM observation 002 — Life points and battle-position evidence

## Purpose

Extend the passive Dueling Nexus observer without turning ambiguous presentation details into game facts.

## Life points

The observer now samples rendered elements matching `.game-life-bar`. A public Dueling Nexus userscript uses this class in its styling rules, which is evidence that the selector has existed in the site's UI, but it is not proof that every current Dueling Nexus 3.0 layout uses it.

For each matching element, the observer retains:
- DOM id and class;
- rendered text;
- a numeric value only when the entire normalized text is one integer from 0 to 999999;
- child `.game-life-bar-part` text/value observations;
- aria-label, title and explicit `data-side` / `data-player` metadata.

The observer assigns a player side only when the element explicitly exposes `data-side="player"`, `data-side="opponent"`, `data-player="player"` or `data-player="opponent"`. It never assumes that the first or second matching element belongs to a particular duelist. The accumulator stores all raw observations and updates a player's canonical LP value only when the side is explicit and the numeric value is unambiguous.

If the current UI does not expose those selectors or explicit side metadata, the values remain unavailable/unmapped. This is intentional.

## Physical geometry

Each rendered field cell now records its bounding rectangle and center relative to `#game-field` when that element is available; otherwise it records viewport coordinates. This supplies measurable horizontal/vertical evidence for later column calibration. The accumulator preserves the geometry, but does not yet assign a canonical physical column. A mapping must be calibrated against simultaneous player/opponent Monster and Spell/Trap slots and both Extra Monster Zones before it is trusted.

## Battle position

The card observer preserves the card/image class, inline style, transform, aria-label, title and any explicit `data-position` / `data-pos` attributes. These are raw presentation evidence only. The engine does not translate a 90/180-degree rotation, CSS class, or image orientation into face-up/face-down or Attack/Defense.

A verified current-client DOM sample is still required to establish a stable mapping from rendered attributes to actual battle position. Until then, the canonical card battle-position field remains unknown.

## Regression tests

The observer tests cover:
- a fully rendered integer LP value;
- explicit side mapping versus an unlabelled value;
- preservation of explicit position metadata without deriving battle position;
- preservation of CSS transforms as raw evidence.

## Compatibility boundary

This extension reads only the visible DOM. It does not access hidden game state, framework stores, network messages, or private opponent information. It does not reconstruct LP history from a single displayed value and does not establish the cause of a change.

## Reference

- Dueling Nexus Theme public userscript, which styles `.game-life-bar` and `.game-life-bar-part`: https://greasyfork.org/en/scripts/392638-dueling-nexus-theme/code

The userscript is historical/secondary evidence for selector names, not a current official DOM specification.
