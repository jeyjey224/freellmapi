-- Core: accounts, sessions, consent, encrypted photo index, AI plumbing, audit.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT,
  locale TEXT NOT NULL DEFAULT 'en',
  adult_attested_at TEXT,
  wrapped_key BLOB NOT NULL,
  supportive_mode INTEGER NOT NULL DEFAULT 0,
  supportive_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  version TEXT NOT NULL,
  provider_host TEXT,
  granted_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX idx_consents_user ON consents(user_id, scope);

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  pose TEXT,
  content_hash TEXT NOT NULL,
  blob_ref TEXT NOT NULL,
  thumb_ref TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  quality_json TEXT,
  comparability_json TEXT,
  geometry_json TEXT,
  meta_json TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_photos_dedupe ON photos(user_id, kind, content_hash);
CREATE INDEX idx_photos_user_kind ON photos(user_id, kind, created_at);

CREATE TABLE ai_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  progress REAL NOT NULL DEFAULT 0,
  stage TEXT,
  input_json TEXT,
  result_json TEXT,
  error_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX idx_jobs_user ON ai_jobs(user_id, created_at);

CREATE TABLE ai_cache (
  cache_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_ai_cache_user ON ai_cache(user_id);

CREATE TABLE ai_usage (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  action TEXT NOT NULL,
  detail_json TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_user ON audit_log(user_id, created_at);
