import test from "node:test";
import assert from "node:assert/strict";
import { exploreOcgcoreDecisionTree, enumerateOfferedOcgcoreChoices } from "./ocgcore-sequence-explorer.mjs";

function yesNoBatch() {
  return { status: "awaiting_response", selectionRequests: [{
    decoded: true, opcode: 13, prompt: { kind: "yes_no", options: [false, true] },
  }] };
}
function endedBatch() { return { status: "ended", selectionRequests: [] }; }

test("enumerates only the options offered by a yes/no prompt", () => {
  const result = enumerateOfferedOcgcoreChoices(yesNoBatch().selectionRequests[0]);
  assert.deepEqual(result, { choices: [{ value: false }, { value: true }], complete: true });
});

test("builds branches through fresh replay sessions and reaches terminal nodes", async () => {
  const created = [];
  const result = await exploreOcgcoreDecisionTree({
    createSessionAtPath: async path => {
      created.push(path.map(step => step.choice));
      let calls = 0;
      return {
        process() {
          calls++;
          return path.length === 0 ? yesNoBatch() : endedBatch();
        },
        destroy() {},
      };
    },
    maxDepth: 2,
  });
  assert.equal(result.root.kind, "decision");
  assert.equal(result.root.children.length, 2);
  assert.deepEqual(result.root.children.map(x => x.node.kind), ["terminal", "terminal"]);
  assert.equal(result.root.complete, true);
  assert.equal(result.completeness, "complete_within_declared_enumerators");
  assert.deepEqual(created, [[], [{ value: false }], [{ value: true }]]);
});

test("requires explicit completeness for custom candidate subsets", async () => {
  const result = await exploreOcgcoreDecisionTree({
    createSessionAtPath: async path => ({
      process: () => path.length ? endedBatch() : yesNoBatch(),
      destroy() {},
    }),
    enumerateChoices: () => ({ choices: [{ value: true }], complete: false, reason: "heuristic_subset" }),
  });
  assert.equal(result.root.children.length, 1);
  assert.equal(result.root.enumeration.complete, false);
  assert.equal(result.root.complete, false);
  assert.equal(result.completeness, "partial_or_bounded");
});

test("does not explore opaque or multi-prompt batches", async () => {
  for (const selectionRequests of [[], [{ decoded: false }], [{ decoded: true }, { decoded: true }]]) {
    const result = await exploreOcgcoreDecisionTree({
      createSessionAtPath: async () => ({ process: () => ({ status: "awaiting_response", selectionRequests }), destroy() {} }),
    });
    assert.equal(result.root.kind, "unresolved_prompt_leaf");
    assert.equal(result.root.children.length, 0);
  }
});

test("marks depth and node budgets as incomplete", async () => {
  const depth = await exploreOcgcoreDecisionTree({
    createSessionAtPath: async path => ({
      process: () => yesNoBatch(),
      destroy() {},
    }),
    maxDepth: 1,
  });
  assert.equal(depth.root.children.every(x => x.node.kind === "depth_budget_leaf"), true);
  assert.equal(depth.root.complete, false);

  const nodes = await exploreOcgcoreDecisionTree({
    createSessionAtPath: async path => ({
      process: () => path.length ? endedBatch() : yesNoBatch(),
      destroy() {},
    }),
    maxNodes: 2,
  });
  assert.equal(nodes.stats.truncated, true);
  assert.equal(nodes.completeness, "partial_or_bounded");
});

test("destroys every branch session even when replay fails", async () => {
  let destroyed = 0;
  const result = await exploreOcgcoreDecisionTree({
    createSessionAtPath: async path => ({
      process: () => { if (path.length) throw new Error("replay mismatch"); return yesNoBatch(); },
      destroy: () => { destroyed++; },
    }),
  });
  assert.equal(destroyed, 3);
  assert.equal(result.stats.pathErrors.length, 2);
});
