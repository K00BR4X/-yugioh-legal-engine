# OCGCore bounded sequence explorer

`prototype/ocgcore-sequence-explorer.mjs` explores a bounded decision tree by branching only on choices offered in the current decoded OCGCore selection prompt.

## Replay contract

OCGCore's exposed lifecycle does not provide a snapshot/rewind/clone operation. The explorer therefore requires `createSessionAtPath(path)`: it must create a **fresh independent duel session** and replay the root setup plus every response in `path`, leaving the new session immediately before the next call to `process()`. The path is an ordered array of `{ request, choice }` entries. A caller must implement and verify this replay factory against the exact card database, scripts, ruleset, seed and initial state. The explorer does not claim to clone or rewind a live session.

Every created session is destroyed after its node is inspected. A replay mismatch becomes a branch error rather than silently reusing another branch's state.

## Candidate enumeration and completeness

The default enumerator exhaustively enumerates the simple decoded prompt families:
- yes/no and effect yes/no;
- options and offered positions;
- chain candidates and pass only when pass is allowed;
- idle commands and battle commands actually offered by the core.

Combinatorial prompts (card subsets, tributes, sum selections, counters, placements, sorting, select/unselect) require a custom `enumerateChoices(request, context)` callback. It must return `{ choices, complete }`; set `complete: true` only if it enumerated every response legal under that exact prompt. Returning an array is treated as incomplete. This prevents a heuristic shortlist from being misreported as exhaustive.

The explorer rejects batches with no decoded prompt, multiple prompts, or opaque/malformed prompts. It applies depth, node and per-node process-call budgets. Terminal states, unresolved leaves, truncation and replay errors are explicit.

## API

```js
import { exploreOcgcoreDecisionTree } from "./ocgcore-sequence-explorer.mjs";

const result = await exploreOcgcoreDecisionTree({
  createSessionAtPath: async path => {
    // Create a fresh OCGCore session, add the exact initial cards/settings,
    // start it, replay path entries with the same core build, then return it.
    return session;
  },
  maxDepth: 4,
  maxNodes: 250,
  enumerateChoices: async (request, context) => ({
    choices: /* responses validated against this prompt */,
    complete: false
  }),
});
```

The module records the prompt and response choice on each edge. It does not encode responses itself; the replay factory should use `session.respondToPrompt(request, choice)`, which enforces prompt identity and delegates response validation/encoding to the session adapter.

## Important boundaries

- This is a simulator-level response tree, not a strategic move generator.
- Only core-offered prompt candidates are considered; no hidden opponent cards are guessed.
- A response encoder accepting a choice does not mean it is a strategic recommendation.
- Completeness is relative to the enumerator's explicit claim and the replay factory's correctness.
- No native/WASM OCGCore bridge, card database, scripts or Dueling Nexus live attach is included yet.
- `legalityCertified` remains false; the core's own response processing is the final authority.

Tests: `node --test prototype/ocgcore-sequence-explorer.test.mjs`.
