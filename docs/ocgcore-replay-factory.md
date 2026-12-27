# OCGCore replay factory

`prototype/ocgcore-replay-factory.mjs` implements the replay-factory contract used by the bounded sequence explorer.

`createOcgcoreReplayFactory({ createBridge, configure, ...limits })` returns `createSessionAtPath(path)`. Each invocation first enforces `maxReplaySteps` against the number of recorded decisions, then creates a fresh bridge and session adapter, calls `configure(session)` to add the same initial cards/settings and start the duel, and replays each prior `{ request, choice }` pair. The limit is checked before allocating the branch.

For every replay step it:
1. processes the core until a prompt or terminal state, within a call budget;
2. requires exactly one decoded prompt;
3. compares the current prompt signature (opcode, name and decoded prompt payload) with the recorded prompt;
4. submits the recorded choice through `respondToPrompt`, retaining the adapter's binary encoding and prompt-binding checks.

A mismatch fails closed and destroys the branch session. The helper does not guess how to build a duel: the caller must provide the exact same seed, rules, card database, scripts, card ordering and initial state in `configure` for every branch. The bridge factory must allocate a genuinely independent core instance.

Example:

```js
const createSessionAtPath = createOcgcoreReplayFactory({
  createBridge: () => nativeBridgeFactory.create(),
  configure: async session => {
    for (const card of initialCards) session.addCard(card);
    session.start();
  },
});
const tree = await exploreOcgcoreDecisionTree({ createSessionAtPath });
```

The included tests use a fake bridge to verify the replay contract. They do not constitute a compiled native/WASM OCGCore integration.
