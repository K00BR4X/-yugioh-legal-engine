/**
 * Bounded decision-tree explorer for an injected OCGCore replay factory.
 *
 * Each branch MUST be created as a fresh simulator session at the exact
 * state reached after replaying its path. OCGCore has no snapshot/rewind API
 * in this adapter; this module never pretends that one session can be cloned.
 *
 * Only choices offered by a decoded current OCGCore prompt are explored.
 * Complex combinatorial prompts require a caller-supplied enumerator and an
 * explicit completeness flag. This explores simulator responses, not strategy
 * moves inferred outside the core.
 */

function offeredChoices(request) {
  if (!request?.decoded || !request.prompt) return { choices: [], complete: false, reason: "opaque_prompt" };
  const p = request.prompt;
  switch (p.kind) {
    case "yes_no":
    case "effect_yes_no":
      return { choices: p.options.map(value => ({ value })), complete: true };
    case "option":
      return { choices: p.options.map((_, index) => ({ index })), complete: true };
    case "position":
      return { choices: p.positions.map(position => ({ position })), complete: true };
    case "chain":
      return {
        choices: [
          ...p.candidates.map((_, index) => ({ index })),
          ...(p.canPass ? [{ pass: true }] : []),
        ],
        complete: true,
      };
    case "idle_commands": {
      const choices = [];
      const groups = [
        ["summon", p.actions.summon],
        ["specialSummon", p.actions.specialSummon],
        ["reposition", p.actions.reposition],
        ["monsterSet", p.actions.monsterSet],
        ["spellSet", p.actions.spellSet],
        ["activate", p.actions.activatable],
      ];
      for (const [action, candidates] of groups) {
        candidates.forEach((_, index) => choices.push({ action, index }));
      }
      if (p.phaseChoices.toBattlePhase) choices.push({ action: "battlePhase" });
      if (p.phaseChoices.toEndPhase) choices.push({ action: "endPhase" });
      if (p.shuffleHand) choices.push({ action: "shuffleHand" });
      return { choices, complete: true };
    }
    case "battle_commands": {
      const choices = [];
      p.actions.activatable.forEach((_, index) => choices.push({ action: "activate", index }));
      p.actions.attackable.forEach((_, index) => choices.push({ action: "attack", index }));
      if (p.phaseChoices.toMain2) choices.push({ action: "main2" });
      if (p.phaseChoices.toEndPhase) choices.push({ action: "endPhase" });
      return { choices, complete: true };
    }
    default:
      return { choices: [], complete: false, reason: "choice_enumerator_required" };
  }
}

function normalizeEnumeration(result) {
  if (Array.isArray(result)) return { choices: result, complete: false };
  if (!result || !Array.isArray(result.choices) || typeof result.complete !== "boolean") {
    throw new TypeError("enumerateChoices must return { choices: [], complete: boolean }");
  }
  return result;
}

export async function exploreOcgcoreDecisionTree({
  createSessionAtPath,
  enumerateChoices = offeredChoices,
  evaluate = null,
  maxDepth = 4,
  maxNodes = 250,
  maxProcessCallsPerNode = 100,
} = {}) {
  if (typeof createSessionAtPath !== "function") {
    throw new TypeError("createSessionAtPath(path) factory is required");
  }
  for (const [name, value] of Object.entries({ maxDepth, maxNodes, maxProcessCallsPerNode })) {
    if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive integer`);
  }
  if (typeof enumerateChoices !== "function") throw new TypeError("enumerateChoices must be a function");
  if (evaluate !== null && typeof evaluate !== "function") throw new TypeError("evaluate must be a function or null");

  let nodesCreated = 0;
  let truncated = false;
  const pathErrors = [];

  async function visit(path, depth) {
    if (nodesCreated >= maxNodes) {
      truncated = true;
      return { kind: "budget_leaf", depth, pathLength: path.length, complete: false, reason: "max_nodes" };
    }
    nodesCreated++;
    const node = {
      id: nodesCreated,
      depth,
      path: path.map(step => ({ request: step.request, choice: step.choice })),
      kind: "unknown",
      complete: false,
      prompts: [],
      children: [],
    };
    let session;
    try {
      session = await createSessionAtPath(node.path);
      if (!session || typeof session.process !== "function" || typeof session.destroy !== "function") {
        throw new TypeError("Replay factory must return a session with process() and destroy()");
      }
      let batch = null;
      for (let call = 0; call < maxProcessCallsPerNode; call++) {
        batch = await session.process();
        if (batch?.status === "continuing") continue;
        break;
      }
      if (!batch) throw new Error("Replay session produced no OCGCore batch");
      if (batch.status === "continuing") {
        node.kind = "process_budget_leaf";
        node.reason = "max_process_calls_per_node";
        return node;
      }
      if (batch.status === "ended") {
        node.kind = "terminal";
        node.complete = true;
        node.batch = batch;
        if (evaluate) node.evaluation = await evaluate({ path: node.path, batch, terminal: true });
        return node;
      }
      if (batch.status !== "awaiting_response") {
        node.kind = "invalid_batch_leaf";
        node.reason = "unknown_batch_status";
        node.batch = batch;
        return node;
      }

      node.kind = "decision";
      node.batch = batch;
      node.prompts = batch.selectionRequests ?? [];
      if (node.prompts.length !== 1 || !node.prompts[0]?.decoded) {
        node.kind = "unresolved_prompt_leaf";
        node.reason = node.prompts.length === 0 ? "awaiting_without_selection_prompt" :
          node.prompts.length > 1 ? "multiple_prompts_in_one_batch" : "opaque_or_malformed_prompt";
        return node;
      }
      if (depth >= maxDepth) {
        node.kind = "depth_budget_leaf";
        node.reason = "max_depth";
        return node;
      }

      const enumeration = normalizeEnumeration(await enumerateChoices(node.prompts[0], {
        path: node.path, depth, batch,
      }));
      node.enumeration = { complete: enumeration.complete, reason: enumeration.reason ?? null };
      if (enumeration.choices.length === 0) {
        node.kind = "no_enumerated_choices_leaf";
        node.reason = enumeration.reason ?? "no_choices_enumerated";
        node.complete = enumeration.complete;
        return node;
      }
      for (const choice of enumeration.choices) {
        if (nodesCreated >= maxNodes) {
          truncated = true;
          node.children.push({
            kind: "budget_leaf", depth: depth + 1,
            pathLength: path.length + 1, complete: false, reason: "max_nodes",
          });
          break;
        }
        const nextPath = [...path, { request: node.prompts[0], choice }];
        try {
          const child = await visit(nextPath, depth + 1);
          node.children.push({ choice, node: child });
        } catch (error) {
          pathErrors.push({ pathLength: nextPath.length, error: error instanceof Error ? error.message : String(error) });
          node.children.push({
            choice, node: {
              kind: "branch_error", depth: depth + 1, complete: false,
              reason: error instanceof Error ? error.message : String(error),
            },
          });
        }
      }
      node.complete = enumeration.complete && !truncated &&
        node.children.length === enumeration.choices.length &&
        node.children.every(child => child.node.complete);
      if (evaluate) node.evaluation = await evaluate({ path: node.path, batch, terminal: false, children: node.children });
      return node;
    } finally {
      if (session) await session.destroy();
    }
  }

  const root = await visit([], 0);
  return {
    engine: "ocgcore",
    exploration: "prompt_bound_response_tree",
    root,
    stats: { nodesCreated, maxNodes, truncated, pathErrors },
    completeness: root.complete && !truncated ? "complete_within_declared_enumerators" : "partial_or_bounded",
    legalityCertified: false,
    provenance: "fresh_session_replayed_from_root_for_each_branch",
  };
}

export { offeredChoices as enumerateOfferedOcgcoreChoices };
