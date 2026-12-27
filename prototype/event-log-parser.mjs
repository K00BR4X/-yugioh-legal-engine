/**
 * Dueling Nexus Event Log parser — textual event extraction.
 * This is not a rules engine and does not reconstruct a complete duel state.
 * Ambiguous and unknown lines remain available verbatim.
 */
const phaseNames = new Set([
  "Draw Phase", "Standby Phase", "Main Phase 1", "Battle Phase",
  "Main Phase 2", "End Phase"
]);

function classify(line) {
  if (line === "Duel started") return "duel_started";
  if (line.startsWith("Turn ")) return "turn";
  if (phaseNames.has(line)) return "phase";
  if (/^\[[^\]]+\]: \d+ cards? were drawn from the Deck$/.test(line)) return "draw_count";
  if (/^\[[^\]]+\]: Deck shuffled$/.test(line)) return "deck_shuffle";
  if (/^\[[^\]]+\]: A card was drawn from (?:the )?Deck$/.test(line)) return "anonymous_draw";
  if (/ has been changed to /.test(line)) return "card_state_change";
  if (line.startsWith("Chain ")) return "chain_summary";
  if (line.startsWith("Target: ")) return "target";
  if (line.startsWith("Negated: ")) return "negation";
  if (line.startsWith("Effect selected: ")) return "effect_choice";
  if (/^Duel ended \| Winner: /.test(line)) return "duel_ended";
  if (/^\[[^\]]+\] lost \d+ LP$/.test(line)) return "life_point_loss";
  if (/^[^']+'s .+ attacked .+ directly$/.test(line)) return "direct_attack";
  if (/ was (?:chained|activated) from /.test(line)) return "activation_or_chain";
  if (/ was (?:Summoned|Set) from /.test(line)) return "summon_or_set";
  if (/ has been drawn from /.test(line)) return "card_drawn";
  if (/ was (?:revealed|added|drawn|sent|banished|returned|destroyed|shuffled|changed|flipped) /.test(line)) return "card_or_zone_event";
  if (/^\[[^\]]+\]: /.test(line)) return "player_event";
  return "unknown";
}

function extractActor(line) {
  const tagged = line.match(/^\[([^\]]+)\]: /);
  if (tagged) return tagged[1];
  const attack = line.match(/^([^']+)'s /);
  if (attack) return attack[1];
  const loss = line.match(/^\[([^\]]+)\] lost /);
  return loss ? loss[1] : null;
}

function extractChainNumber(line) {
  const m = line.match(/\(chain (\d+)\)$/);
  return m ? Number(m[1]) : null;
}

function extractCard(line) {
  const drawn = line.match(/^\[[^\]]+\]: (.+?) has been drawn from the Deck$/);
  const changed = line.match(/^(.+?) has been changed to /);
  if (changed) return changed[1];
  if (drawn) return drawn[1];
  const tagged = line.match(/^\[[^\]]+\]: (.+?) was /);
  if (tagged) return tagged[1];
  const chain = line.match(/^Chain \d+: (.+)$/);
  if (chain) return chain[1];
  const target = line.match(/^Target: (.+)$/);
  if (target) return target[1];
  const negated = line.match(/^Negated: (.+?)(?: \(chain \d+\))?$/);
  if (negated) return negated[1];
  const attack = line.match(/^[^']+'s (.+?) attacked /);
  return attack ? attack[1] : null;
}

function parseTurn(line) {
  const m = line.match(/^Turn (\d+): \[([^\]]+)\]$/);
  return m ? { number: Number(m[1]), player: m[2] } : null;
}

function parse(line, index) {
  const raw = line.trim();
  const turn = parseTurn(raw);
  const damage = raw.match(/^\[([^\]]+)\] lost (\d+) LP$/);
  const winner = raw.match(/^Duel ended \| Winner: \[([^\]]+)\]$/);
  const drawCount = raw.match(/^\[([^\]]+)\]: (\d+) cards? were drawn from the Deck$/);
  const attack = raw.match(/^([^']+)'s (.+?) attacked (.+?) directly$/);
  return {
    index,
    raw,
    type: classify(raw),
    actor: extractActor(raw),
    card: extractCard(raw),
    turn: turn?.number ?? null,
    turnPlayer: turn?.player ?? null,
    phase: phaseNames.has(raw) ? raw : null,
    chainNumber: extractChainNumber(raw),
    amount: damage ? Number(damage[2]) : null,
    count: drawCount ? Number(drawCount[2]) : null,
    targetPlayer: attack ? attack[3] : null,
    winner: winner?.[1] ?? null,
    certainty: classify(raw) === "unknown" ? "unclassified" : "observed_text",
  };
}

export function parseEventLog(input) {
  if (typeof input !== "string") throw new TypeError("Event Log must be a string");
  return input.split(/\r?\n/).filter(line => line.trim().length > 0).map(parse);
}
