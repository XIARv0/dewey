(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweySchema = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const SQL = `
PRAGMA foreign_keys = ON;
PRAGMA user_version = 2;

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
  path        TEXT PRIMARY KEY,
  sha256      TEXT NOT NULL,
  size        INTEGER NOT NULL,
  kind        TEXT NOT NULL,
  title       TEXT,
  business    TEXT,
  private     INTEGER NOT NULL DEFAULT 0,
  archived    INTEGER NOT NULL DEFAULT 0,
  frontmatter TEXT,
  indexed_at  TEXT NOT NULL,
  zone        TEXT NOT NULL DEFAULT 'brain'
);

CREATE TABLE IF NOT EXISTS chunks (
  chunk_id     INTEGER PRIMARY KEY,
  path         TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,
  ord          INTEGER NOT NULL,
  heading_path TEXT,
  anchor       TEXT,
  text         TEXT NOT NULL,
  chunk_sha256 TEXT NOT NULL,
  token_est    INTEGER NOT NULL,
  UNIQUE (path, ord)
);
CREATE INDEX IF NOT EXISTS chunks_by_path ON chunks(path);
CREATE INDEX IF NOT EXISTS chunks_by_hash ON chunks(chunk_sha256);

CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  title, heading_path, text, tags,
  tokenize = 'porter unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS chunks_vec (
  chunk_id     INTEGER NOT NULL REFERENCES chunks(chunk_id) ON DELETE CASCADE,
  model_id     TEXT NOT NULL,
  dims         INTEGER NOT NULL,
  dtype        TEXT NOT NULL,
  vec          BLOB NOT NULL,
  scale        REAL NOT NULL,
  norm         REAL NOT NULL,
  source_sha256 TEXT NOT NULL,
  PRIMARY KEY (chunk_id, model_id)
);

CREATE TABLE IF NOT EXISTS sync_manifest (
  target_id TEXT NOT NULL,
  path      TEXT NOT NULL,
  sha256    TEXT NOT NULL,
  state     TEXT NOT NULL,
  PRIMARY KEY (target_id, path)
);

CREATE TABLE IF NOT EXISTS runs (
  run_id     TEXT PRIMARY KEY,
  path       TEXT NOT NULL,
  workflow   TEXT,
  business   TEXT,
  status     TEXT NOT NULL,
  stage      TEXT,
  private    INTEGER NOT NULL DEFAULT 0,
  tokens_in  INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_estimate REAL
);

CREATE TABLE IF NOT EXISTS decision_log (
  id         INTEGER PRIMARY KEY,
  run_id     TEXT,
  at         TEXT NOT NULL,
  question   TEXT NOT NULL,
  options    TEXT NOT NULL,
  answer     TEXT,
  confidence REAL,
  band       TEXT,
  backend    TEXT,
  reason     TEXT,
  owner_override TEXT,
  model_id   TEXT,
  probabilities TEXT,
  confidence_raw REAL,
  calibrated_by TEXT,
  flags      TEXT,
  fallback_chain TEXT,
  latency_ms INTEGER,
  card_id    TEXT,
  owner_label TEXT,
  label_source TEXT
);

CREATE TABLE IF NOT EXISTS swipe_cards (
  card_id     TEXT PRIMARY KEY,
  decision_id TEXT,
  question_id TEXT NOT NULL,
  kind        TEXT NOT NULL,
  status      TEXT NOT NULL,
  proposed    TEXT,
  owner_label TEXT,
  private     INTEGER NOT NULL DEFAULT 0,
  business    TEXT
);

CREATE TABLE IF NOT EXISTS calibration (
  question_id TEXT NOT NULL,
  version     INTEGER NOT NULL,
  backend     TEXT NOT NULL,
  method      TEXT NOT NULL,
  params      TEXT NOT NULL,
  labels_used INTEGER NOT NULL,
  heldback_accuracy REAL,
  heldback_ece REAL,
  active      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (question_id, version, backend)
);

CREATE TABLE IF NOT EXISTS proposals (
  proposal_id TEXT PRIMARY KEY,
  path        TEXT NOT NULL,
  kind        TEXT NOT NULL,
  target      TEXT NOT NULL,
  base_sha256 TEXT,
  status      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id     INTEGER PRIMARY KEY,
  at     TEXT NOT NULL,
  actor  TEXT NOT NULL,
  action TEXT NOT NULL,
  path   TEXT,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS created_items (
  id             TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  category       TEXT NOT NULL,
  kind           TEXT NOT NULL,
  business       TEXT,
  tags           TEXT,
  summary        TEXT,
  run_id         TEXT,
  skill          TEXT,
  agent          TEXT,
  sha256         TEXT NOT NULL,
  size           INTEGER NOT NULL,
  media_type     TEXT,
  private        INTEGER NOT NULL DEFAULT 0,
  storage_target TEXT NOT NULL,
  storage_type   TEXT NOT NULL,
  location       TEXT NOT NULL,
  local_path     TEXT,
  status         TEXT NOT NULL,
  created        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS created_by_category ON created_items(category);
CREATE INDEX IF NOT EXISTS created_by_run ON created_items(run_id);
CREATE INDEX IF NOT EXISTS created_by_sha ON created_items(sha256);

CREATE VIRTUAL TABLE IF NOT EXISTS created_fts USING fts5(
  title, category, business, tags, summary, run_id, sha256, storage,
  tokenize = 'porter unicode61 remove_diacritics 2'
);
CREATE TABLE IF NOT EXISTS created_fts_map (
  fts_rowid INTEGER PRIMARY KEY,
  id        TEXT NOT NULL
);
`;
  return { SQL: SQL, VERSION: 2 };
});
