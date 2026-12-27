# Live Observation 001 — Normal Summon and Bottomless Trap Hole

## Purpose

Record an empirical correlation between the Dueling Nexus 3.0 Event Log and live DOM mutations. This is a partial, in-progress duel observation, not a complete duel reconstruction.

## Observed Event Log

The user reported that the complete Event Log available so far contains:

```text
Turn 2: [K0BR4X]
Main Phase 1
[K0BR4X]: Kozmo Farmgirl was Summoned from the Hand
Bottomless Trap Hole has been changed to Face-up position
[Nyx]: Bottomless Trap Hole was chained from the Spell & Trap Zone (chain 1)
Chain 1: Bottomless Trap Hole
[K0BR4X]: Kozmo Farmgirl was banished from the Monster Zone
[Nyx]: Bottomless Trap Hole was sent from the Spell & Trap Zone to the Graveyard
```

Earlier in the same available log, K0BR4X drew Kozmo Farmgirl from the Deck. The opponent's opening turn and K0BR4X's draw are also present, but are omitted here because this observation focuses on the response to the Normal Summon.

## Observed DOM transitions

The user's live DOM observer reported these transitions:

1. `game-field-player-monster3`
   - Before: occupied by passcode `31061682`, image URL ending in `/31061682.jpg`, stats `1500/1000`, `L3`.
   - After: empty.
2. `game-field-player-banished`
   - Before: empty.
   - After: occupied by passcode `31061682`, same image URL, counter/stat text `1`.
3. `game-field-opponent-spell2`
   - Before: occupied by passcode `29401950`.
   - After: empty.
4. `game-field-opponent-graveyard`
   - Before: empty.
   - After: occupied by passcode `29401950`.

The first observer output showed the player's monster leaving Monster Zone 3 and appearing in banishment. A later output additionally showed the opponent's Spell Zone 2 card moving to the opponent's Graveyard. Because the observer compared each mutation against its original baseline, later output repeated earlier persistent differences. These outputs are not independent semantic events.

## Correlation and interpretation

The Event Log identifies the actions and their sequence:
- Kozmo Farmgirl was Normal Summoned from the hand.
- Bottomless Trap Hole was activated/chained by Nyx in response.
- Kozmo Farmgirl was banished from the Monster Zone.
- Bottomless Trap Hole was sent from the Spell & Trap Zone to the Graveyard.

The DOM supplies spatial and visible-card evidence:
- Farmgirl occupied the player's physical Monster Zone 3.
- The card moved to the player's banishment zone.
- Bottomless Trap Hole occupied the opponent's Spell Zone 2.
- It moved to the opponent's Graveyard.

The visible passcodes are consistent with the observed cards: `31061682` for Kozmo Farmgirl and `29401950` for Bottomless Trap Hole.

Rules clarification: Bottomless Trap Hole does not negate the Summon. The Summon succeeds; the Trap is activated in response and, when it resolves successfully and its activation conditions are met, destroys and banishes the summoned monster. Do not represent this as a Summon-negation event.

## Engineering conclusions

1. The current DOM structure exposes exact physical field-cell IDs for occupied cards, including `monster3` and `spell2`.
2. Visible card identity can be read from `/assets/card-images/common/{passcode}.jpg`.
3. DOM transitions alone show state changes, not their causal rules meaning or complete chain ordering. Correlate them with Event Log events.
4. A MutationObserver can emit many intermediate updates for one game action. The current baseline-diff script also repeats persistent differences on subsequent mutations.
5. Implement a debounced, normalized snapshot pipeline and derive transitions from the immediately previous committed snapshot, not a fixed initial snapshot.
6. Keep raw DOM observations and Event Log events separate, each with timestamp/sequence and provenance. Correlation should produce a higher-level inferred action with explicit confidence/evidence.
7. Do not infer a Summon negation from the monster leaving the field. In this case the Event Log explicitly says it was Summoned, then banished.

## Limits

- This is a single observed interaction, not proof that all Dueling Nexus 3.0 layouts or card effects behave identically.
- The observer output supplied so far did not include a timestamped event stream, so exact temporal alignment between individual DOM mutations and Event Log lines is not established.
- The full duel has not yet been provided; this record covers only the Event Log available at the time of observation.
- No parser, reducer, automated tests, or CI run is validated by this observation alone.
