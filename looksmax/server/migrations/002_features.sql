-- Feature tables. Every table is owned by a user and cascades on account deletion.
CREATE TABLE analyses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  locale TEXT NOT NULL,
  photo_ids_json TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_analyses_user ON analyses(user_id, version);

CREATE TABLE roadmap_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  analysis_id TEXT REFERENCES analyses(id) ON DELETE SET NULL,
  horizon TEXT NOT NULL,
  priority REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo',
  item_json TEXT NOT NULL,
  generation INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_roadmap_user ON roadmap_items(user_id, generation);

CREATE TABLE roadmap_meta (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  summary TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE roadmap_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id TEXT NOT NULL REFERENCES roadmap_items(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE TABLE grooming_plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  locale TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE hair_previews (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES grooming_plans(id) ON DELETE CASCADE,
  style_key TEXT NOT NULL,
  base_photo_id TEXT NOT NULL,
  result_photo_id TEXT,
  status TEXT NOT NULL,
  verdict_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE lifestyle_assessments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answers_json TEXT NOT NULL,
  scores_json TEXT NOT NULL,
  recommendations_json TEXT,
  elevated_risk INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE wardrobe_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  cutout_photo_id TEXT REFERENCES photos(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  attrs_json TEXT NOT NULL,
  user_edited INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_wardrobe_user ON wardrobe_items(user_id, archived);

CREATE TABLE body_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  photo_id TEXT REFERENCES photos(id) ON DELETE SET NULL,
  height_cm REAL,
  weight_kg REAL,
  measurements_json TEXT,
  proportions_json TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE style_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  quiz_json TEXT NOT NULL,
  result_json TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE outfits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_ids_json TEXT NOT NULL,
  score REAL NOT NULL,
  detail_json TEXT NOT NULL,
  critique_json TEXT,
  aesthetic TEXT,
  name TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE tryon_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id TEXT,
  person_photo_id TEXT NOT NULL,
  item_ids_json TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  result_photo_id TEXT,
  raw_photo_id TEXT,
  similarity_json TEXT,
  verdict_json TEXT,
  warning TEXT,
  favourite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_tryon_user ON tryon_jobs(user_id, created_at);

CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  note TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE collection_items (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  note TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (collection_id, kind, ref_id)
);

CREATE TABLE progress_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  photo_id TEXT REFERENCES photos(id) ON DELETE SET NULL,
  aligned_photo_id TEXT REFERENCES photos(id) ON DELETE SET NULL,
  entry_date TEXT NOT NULL,
  checkin_json TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_progress_user ON progress_entries(user_id, entry_date);

CREATE TABLE progress_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  value REAL NOT NULL,
  at TEXT NOT NULL,
  source TEXT NOT NULL
);
CREATE INDEX idx_metrics_user ON progress_metrics(user_id, kind, at);
