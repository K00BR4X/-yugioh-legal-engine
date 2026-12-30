CREATE TABLE IF NOT EXISTS duel_sessions (
  channel TEXT PRIMARY KEY,
  started_at TEXT,
  updated_at TEXT NOT NULL,
  page TEXT,
  snapshot_count INTEGER NOT NULL DEFAULT 0,
  transition_count INTEGER NOT NULL DEFAULT 0,
  latest_snapshot_json TEXT,
  manual_facts_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS duel_logs (
  channel TEXT NOT NULL,
  seq INTEGER NOT NULL,
  observed_at TEXT,
  text TEXT NOT NULL,
  certainty TEXT NOT NULL,
  PRIMARY KEY (channel, seq)
);

CREATE INDEX IF NOT EXISTS idx_duel_logs_channel_seq
  ON duel_logs(channel, seq);

CREATE TABLE IF NOT EXISTS duel_transitions (
  channel TEXT NOT NULL,
  seq INTEGER NOT NULL,
  observed_at TEXT,
  payload_json TEXT NOT NULL,
  PRIMARY KEY (channel, seq)
);

CREATE INDEX IF NOT EXISTS idx_duel_transitions_channel_seq
  ON duel_transitions(channel, seq);
