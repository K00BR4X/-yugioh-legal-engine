const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function validChannel(value) {
  return /^[a-f0-9]{48}$/.test(value || "");
}

function parsePath(pathname) {
  const match = pathname.match(/^\/v1\/(push|read)\/([a-f0-9]{48})$/);
  return match ? { action: match[1], channel: match[2] } : null;
}

function safeJson(value, fallback = null) {
  try { return value == null ? fallback : JSON.parse(value); }
  catch { return fallback; }
}

function summarizeTransition(row) {
  const payload = safeJson(row.payload_json, {});
  const changes = Array.isArray(payload.changes) ? payload.changes : null;
  return {
    seq: row.seq,
    observedAt: row.observed_at,
    type: payload.type ?? payload.kind ?? payload.event ?? null,
    reason: payload.reason ?? payload.label ?? null,
    changeCount: changes ? changes.length : null,
    summary: JSON.stringify(payload).slice(0, 500),
  };
}

async function readFeedSummary(db, channel) {
  const session = await db.prepare(
    "SELECT started_at, updated_at, page, snapshot_count, transition_count, latest_snapshot_json FROM duel_sessions WHERE channel = ?"
  ).bind(channel).first();

  if (!session) return null;

  const [logResult, transitionResult, logStats, transitionStats] = await Promise.all([
    db.prepare(
      "SELECT seq, observed_at, text, certainty FROM duel_logs WHERE channel = ? ORDER BY seq DESC LIMIT 5"
    ).bind(channel).all(),
    db.prepare(
      "SELECT seq, observed_at, payload_json FROM duel_transitions WHERE channel = ? ORDER BY seq DESC LIMIT 5"
    ).bind(channel).all(),
    db.prepare(
      "SELECT COUNT(*) AS total, MAX(seq) AS maxSeq FROM duel_logs WHERE channel = ?"
    ).bind(channel).first(),
    db.prepare(
      "SELECT COUNT(*) AS total, MAX(seq) AS maxSeq FROM duel_transitions WHERE channel = ?"
    ).bind(channel).first(),
  ]);

  const snapshot = safeJson(session.latest_snapshot_json);
  const zones = Array.isArray(snapshot?.zones) ? snapshot.zones : [];

  return {
    schema: "ygo-live-feed-summary-v1",
    updatedAt: session.updated_at,
    session: {
      startedAt: session.started_at,
      page: session.page,
      snapshotCount: session.snapshot_count,
      transitionCount: session.transition_count,
    },
    snapshot: {
      observedAt: snapshot?.observedAt ?? null,
      zoneCount: zones.length,
      occupiedZoneCount: zones.filter(zone => zone?.occupied === true).length,
    },
    logs: {
      total: logStats?.total ?? 0,
      maxSeq: logStats?.maxSeq ?? null,
      latest: (logResult.results ?? []).map(row => ({
        seq: row.seq,
        observedAt: row.observed_at,
        text: String(row.text ?? "").slice(0, 500),
        certainty: row.certainty,
      })),
    },
    transitions: {
      total: transitionStats?.total ?? 0,
      maxSeq: transitionStats?.maxSeq ?? null,
      latest: (transitionResult.results ?? []).map(summarizeTransition),
    },
  };
}

async function readFeed(db, channel) {
  const session = await db.prepare(
    "SELECT channel, started_at, updated_at, page, snapshot_count, transition_count, latest_snapshot_json, manual_facts_json FROM duel_sessions WHERE channel = ?"
  ).bind(channel).first();

  if (!session) return null;

  const [logResult, transitionResult] = await Promise.all([
    db.prepare(
      "SELECT seq, observed_at, text, certainty FROM duel_logs WHERE channel = ? ORDER BY seq DESC LIMIT 2000"
    ).bind(channel).all(),
    db.prepare(
      "SELECT seq, observed_at, payload_json FROM duel_transitions WHERE channel = ? ORDER BY seq DESC LIMIT 1000"
    ).bind(channel).all(),
  ]);

  const logs = (logResult.results ?? []).reverse();
  const transitions = (transitionResult.results ?? []).reverse();

  return {
    schema: "ygo-live-feed-v1",
    updatedAt: session.updated_at,
    session: {
      startedAt: session.started_at,
      page: session.page,
      snapshotCount: session.snapshot_count,
      transitionCount: session.transition_count,
    },
    latestSnapshot: session.latest_snapshot_json
      ? JSON.parse(session.latest_snapshot_json)
      : null,
    logLines: logs,
    transitions: transitions.map(row => ({
      seq: row.seq,
      observedAt: row.observed_at,
      ...JSON.parse(row.payload_json),
    })),
    manualFacts: JSON.parse(session.manual_facts_json || "[]"),
    limits: {
      returnedLogEntries: logs.length,
      returnedTransitions: transitions.length,
      logHistoryMayBeTruncated: logs.length === 2000,
      transitionHistoryMayBeTruncated: transitions.length === 1000,
    },
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "ygo-live-feed", schema: 1 });
    }

    const route = parsePath(url.pathname);
    if (!route) return json({ error: "not_found" }, 404);
    if (!env.DB) return json({ error: "database_binding_missing", expectedBinding: "DB" }, 500);

    if (request.method === "GET" && route.action === "read") {
      const summaryOnly = url.searchParams.get("summary") === "1";
      const feed = summaryOnly
        ? await readFeedSummary(env.DB, route.channel)
        : await readFeed(env.DB, route.channel);
      return feed ? json(feed) : json({ error: "feed_not_found" }, 404);
    }

    if (request.method !== "POST" || route.action !== "push") {
      return json({ error: "method_not_allowed" }, 405);
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 900_000) return json({ error: "payload_too_large" }, 413);

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "invalid_json" }, 400);
    }

    if (!body || typeof body !== "object" ||
        !Array.isArray(body.logs) || !Array.isArray(body.transitions)) {
      return json({ error: "invalid_payload" }, 400);
    }
    if (body.logs.length > 200 || body.transitions.length > 100) {
      return json({ error: "batch_limit_exceeded", maxLogs: 200, maxTransitions: 100 }, 413);
    }

    const logs = body.logs;
    const transitions = body.transitions;
    for (const entry of logs) {
      if (!Number.isInteger(entry.seq) || entry.seq < 0 ||
          typeof entry.text !== "string" || entry.text.length > 4000) {
        return json({ error: "invalid_log_entry" }, 400);
      }
    }
    for (const entry of transitions) {
      if (!Number.isInteger(entry.seq) || entry.seq < 0 || !entry.payload || typeof entry.payload !== "object") {
        return json({ error: "invalid_transition_entry" }, 400);
      }
    }

    if (body.reset === true) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM duel_logs WHERE channel = ?").bind(route.channel),
        env.DB.prepare("DELETE FROM duel_transitions WHERE channel = ?").bind(route.channel),
      ]);
    }

    const statements = [];
    for (const entry of logs) {
      statements.push(env.DB.prepare(
        "INSERT OR IGNORE INTO duel_logs (channel, seq, observed_at, text, certainty) VALUES (?, ?, ?, ?, ?)"
      ).bind(route.channel, entry.seq, entry.observedAt ?? null, entry.text, entry.certainty ?? "unspecified"));
    }
    for (const entry of transitions) {
      statements.push(env.DB.prepare(
        "INSERT OR IGNORE INTO duel_transitions (channel, seq, observed_at, payload_json) VALUES (?, ?, ?, ?)"
      ).bind(route.channel, entry.seq, entry.observedAt ?? null, JSON.stringify(entry.payload)));
    }

    for (let i = 0; i < statements.length; i += 40) {
      await env.DB.batch(statements.slice(i, i + 40));
    }

    const now = new Date().toISOString();
    const snapshotJson = body.latestSnapshot == null ? null : JSON.stringify(body.latestSnapshot);
    const manualFactsJson = JSON.stringify(Array.isArray(body.manualFacts) ? body.manualFacts.slice(-100) : []);
    await env.DB.prepare(`
      INSERT INTO duel_sessions
        (channel, started_at, updated_at, page, snapshot_count, transition_count, latest_snapshot_json, manual_facts_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(channel) DO UPDATE SET
        updated_at = excluded.updated_at,
        page = excluded.page,
        snapshot_count = excluded.snapshot_count,
        transition_count = excluded.transition_count,
        latest_snapshot_json = excluded.latest_snapshot_json,
        manual_facts_json = excluded.manual_facts_json
    `).bind(
      route.channel,
      body.startedAt ?? now,
      now,
      typeof body.page === "string" ? body.page.slice(0, 500) : null,
      Number.isInteger(body.snapshotCount) ? body.snapshotCount : 0,
      Number.isInteger(body.transitionCount) ? body.transitionCount : 0,
      snapshotJson,
      manualFactsJson,
    ).run();

    return json({
      ok: true,
      resetDone: body.reset === true,
      acceptedLogs: logs.length,
      acceptedTransitions: transitions.length,
      lastLogSeq: logs.length ? logs[logs.length - 1].seq : null,
      lastTransitionSeq: transitions.length ? transitions[transitions.length - 1].seq : null,
      updatedAt: now,
    });
  },
};
