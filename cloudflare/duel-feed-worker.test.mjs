import test from "node:test";
import assert from "node:assert/strict";
import worker from "./duel-feed-worker.mjs";

function makeDb() {
  const sessions = new Map();
  const logs = new Map();
  const transitions = new Map();

  function statement(sql, values = []) {
    return {
      bind(...args) { return statement(sql, args); },
      async first() {
        if (sql.includes("FROM duel_sessions")) return sessions.get(values[0]) ?? null;
        return null;
      },
      async all() {
        if (sql.includes("FROM duel_logs")) {
          const rows = [...logs.values()].filter(row => row.channel === values[0]);
          rows.sort((a,b) => sql.includes("ORDER BY seq DESC") ? b.seq-a.seq : a.seq-b.seq);
          return { results: rows.slice(0,2000) };
        }
        if (sql.includes("FROM duel_transitions")) {
          return { results: [...transitions.values()].filter(row => row.channel === values[0]).sort((a,b) => b.seq-a.seq).slice(0,1000) };
        }
        return { results: [] };
      },
      async run() {
        if (sql.includes("DELETE FROM duel_logs")) {
          for (const [key, row] of logs) if (row.channel === values[0]) logs.delete(key);
        } else if (sql.includes("DELETE FROM duel_transitions")) {
          for (const [key, row] of transitions) if (row.channel === values[0]) transitions.delete(key);
        } else if (sql.includes("INSERT OR IGNORE INTO duel_logs")) {
          const [channel, seq, observed_at, text, certainty] = values;
          logs.set(channel + ":" + seq, { channel, seq, observed_at, text, certainty });
        } else if (sql.includes("INSERT OR IGNORE INTO duel_transitions")) {
          const [channel, seq, observed_at, payload_json] = values;
          transitions.set(channel + ":" + seq, { channel, seq, observed_at, payload_json });
        } else if (sql.includes("INSERT INTO duel_sessions")) {
          const [channel, started_at, updated_at, page, snapshot_count, transition_count, latest_snapshot_json, manual_facts_json] = values;
          sessions.set(channel, { channel, started_at, updated_at, page, snapshot_count, transition_count, latest_snapshot_json, manual_facts_json });
        }
        return { success: true };
      }
    };
  }

  return {
    prepare: sql => statement(sql),
    async batch(statements) {
      const results = [];
      for (const item of statements) results.push(await item.run());
      return results;
    },
    counts: () => ({ logs: logs.size, transitions: transitions.size })
  };
}

const channel = "0123456789abcdef".repeat(3);
const base = "https://ygo-duel-feed.example.workers.dev";

test("health and unknown routes are explicit", async () => {
  const env = { DB: makeDb() };
  const health = await worker.fetch(new Request(base + "/health"), env);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, service: "ygo-live-feed", schema: 1 });

  const missing = await worker.fetch(new Request(base + "/missing"), env);
  assert.equal(missing.status, 404);
});

test("push/read round-trip preserves ordered events, snapshot and manual facts", async () => {
  const DB = makeDb();
  const env = { DB };
  const payload = {
    startedAt: "2026-12-29T19:00:00.000Z",
    page: "https://duelingnexus.com/game",
    snapshotCount: 4,
    transitionCount: 1,
    latestSnapshot: { observedAt: "2026-12-29T19:01:00.000Z", zones: [{ id: "game-field-player-monster1", occupied: true, cardCode: "89631139" }] },
    manualFacts: [{ kind: "normal_summon_used", turn: 3, side: "player" }],
    logs: [
      { seq: 0, observedAt: "2026-12-29T19:00:01.000Z", text: "Duel started", certainty: "initial_visible_log_entry" },
      { seq: 1, observedAt: "2026-12-29T19:00:02.000Z", text: "Main Phase 1", certainty: "incremental_dom_event_entry" }
    ],
    transitions: [
      { seq: 0, observedAt: "2026-12-29T19:00:03.000Z", payload: { changes: [{ zone: "game-field-player-monster1" }] } }
    ]
  };

  const pushed = await worker.fetch(new Request(base + "/v1/push/" + channel, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
  }), env);
  assert.equal(pushed.status, 200);
  assert.equal((await pushed.json()).acceptedLogs, 2);

  const read = await worker.fetch(new Request(base + "/v1/read/" + channel), env);
  assert.equal(read.status, 200);
  const feed = await read.json();
  assert.equal(feed.schema, "ygo-live-feed-v1");
  assert.equal(feed.logLines.length, 2);
  assert.equal(feed.logLines[1].text, "Main Phase 1");
  assert.equal(feed.latestSnapshot.zones[0].cardCode, "89631139");
  assert.equal(feed.manualFacts[0].kind, "normal_summon_used");
  assert.equal(feed.transitions[0].changes[0].zone, "game-field-player-monster1");
  assert.deepEqual(DB.counts(), { logs: 2, transitions: 1 });

  const repeated = await worker.fetch(new Request(base + "/v1/push/" + channel, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
  }), env);
  assert.equal(repeated.status, 200);
  assert.deepEqual(DB.counts(), { logs: 2, transitions: 1 });
});

test("resets the same feed channel cleanly when a new duel starts", async () => {
  const env = { DB: makeDb() };
  const post = (body) => worker.fetch(new Request(base + "/v1/push/" + channel, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  }), env);

  await post({
    startedAt: "2026-12-29T19:00:00.000Z",
    snapshotCount: 1, transitionCount: 0, latestSnapshot: { duel: 1 },
    logs: [{ seq: 0, text: "Duel started" }, { seq: 1, text: "Turn 1: [A]" }],
    transitions: []
  });

  const reset = await post({
    reset: true,
    startedAt: "2026-12-29T20:00:00.000Z",
    snapshotCount: 1, transitionCount: 0, latestSnapshot: { duel: 2 },
    manualFacts: [],
    logs: [{ seq: 0, text: "Duel started" }, { seq: 1, text: "Turn 1: [B]" }],
    transitions: []
  });
  assert.equal(reset.status, 200);

  const read = await worker.fetch(new Request(base + "/v1/read/" + channel), env);
  const feed = await read.json();
  assert.equal(feed.logLines.length, 2);
  assert.equal(feed.logLines[1].text, "Turn 1: [B]");
  assert.deepEqual(feed.latestSnapshot, { duel: 2 });
});

test("rejects malformed channel, JSON and oversized batches", async () => {
  const env = { DB: makeDb() };
  const badChannel = await worker.fetch(new Request(base + "/v1/read/not-a-channel"), env);
  assert.equal(badChannel.status, 404);

  const badJson = await worker.fetch(new Request(base + "/v1/push/" + channel, {
    method: "POST", body: "{"
  }), env);
  assert.equal(badJson.status, 400);

  const tooMany = await worker.fetch(new Request(base + "/v1/push/" + channel, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ logs: Array.from({ length: 201 }, (_, seq) => ({ seq, text: "x" })), transitions: [] })
  }), env);
  assert.equal(tooMany.status, 413);
});

test("OPTIONS supports the userscript transport preflight", async () => {
  const response = await worker.fetch(new Request(base + "/v1/push/" + channel, { method: "OPTIONS" }), { DB: makeDb() });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
});
