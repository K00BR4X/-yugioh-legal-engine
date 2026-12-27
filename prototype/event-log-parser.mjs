/**
 * Dueling Nexus Event Log parser — first textual prototype.
 *
 * Scope: tokenize observable log lines. This is NOT a rules engine and does
 * not claim to reconstruct a complete duel state or determine legality.
 * Unknown/ambiguous lines are preserved verbatim.
 */

const phaseNames = new Set([
  "Draw Phase", "Standby Phase", "Main Phase 1", "Battle Phase",
  "Main Phase 2", "End Phase"
]);

function classify(line) {
  if (line === "Duel started") return "duel_started";
  if (line.startsWith("Turn ")) return "turn";
  if (phaseNames.has(line)) return "phase";
  if (line.startsWith("Chain ")) return "chain_summary";
  if (line.startsWith("Target: ")) return "target";
  if (line.startsWith("Negated: ")) return "negation";
  if (line.startsWith("Effect selected: ")) return "effect_choice";
  if (/^Duel ended \\| Winner: /.test(line)) return "duel_ended";
  if (/ lost \\d+ LP$/.test(line)) return "life_point_loss";
  if (/ attacked .* directly$/.test(line)) return "direct_attack";
  if (/ was (?:chained|activated) from /.test(line)) return "activation_or_chain";
  if (/ was (?:Summoned|Set) from /.test(line)) return "summon_or_set";
  if (/ was (?:revealed|added|drawn|sent|banished|returned|destroyed|shuffled|changed|flipped) /.test(line)) return "card_or_zone_event";
  if (/ was sent from /.test(line)) return "zone_move";
  if (/^\\[.*\\]: /.test(line)) return "player_event";
  return "unknown";
}

function extractActor(line) {
  const m = line.match(/^\\[([^\\]]+)\\]: /);
  if (m) return m[1];
  const attack = line.match(/^([^']+)'s /);
  if (attack) return attack[1];
  const loss = line.match(/^\\[([^\\]]+)\\] lost /);
  return loss ? loss[1] : null;
}

function extractChainNumber(line) {
  const m = line.match(/\\(chain (\\d+)\\)$/);
  return m ? Number(m[1]) : null;
}

function extractCard(line) {
  const patterns = [
    /^\\[[^\\]]+\\]: (.+?) was /,
    /^Chain \\d+: (.+)$/,
    /^Target: (.+)$/,
    /^Negated: (.+)$/,
    /^Effect selected: (.+)$/,
    /^([^']+)'s .+ attacked /
  ];
  for (const pattern of patterns) {
    const m = line.match(pattern);
    if (m) return m[1];
  }
  return null;
}

function parseTurn(line) {
  const m = line.match(/^Turn (\\d+): \\[([^\\]]+)\\]$/);
  return m ? { number: Number(m[1]), player: m[2] } : null;
}

function parse(line, index) {
  const raw = line.trim();
  const turn = parseTurn(raw);
  const damage = raw.match(/^\\[([^\\]]+)\\] lost (\\d+) LP$/);
  const winner = raw.match(/^Duel ended \\| Winner: \\[([^\\]]+)\\]$/);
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
    winner: winner?.[1] ?? null,
    certainty: classify(raw) === "unknown" ? "unclassified" : "observed_text",
  };
}

export function parseEventLog(input) {
  if (typeof input !== "string") throw new TypeError("Event Log must be a string");
  return input.split(/\\r?\\n/).filter(line => line.trim().length > 0).map(parse);
}
