CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  sync_token_hash TEXT NOT NULL UNIQUE,
  mcp_token_hash TEXT NOT NULL UNIQUE,
  email TEXT,
  password_hash TEXT,
  google_sub TEXT,
  display_name TEXT,
  auth_provider TEXT DEFAULT 'anon',
  mcp_token_enc TEXT,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users (google_sub);

CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  source TEXT NOT NULL,
  external_id TEXT,
  dedup_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  sport TEXT NOT NULL,
  start_time INTEGER NOT NULL,
  duration_sec REAL NOT NULL,
  distance_meters REAL NOT NULL,
  elevation_gain_meters REAL NOT NULL,
  avg_pace_sec_per_km REAL NOT NULL,
  avg_heart_rate REAL,
  start_lon REAL NOT NULL,
  start_lat REAL NOT NULL,
  thumbnail_points_json TEXT,
  has_full_streams INTEGER NOT NULL DEFAULT 0,
  best_efforts_json TEXT,
  pace_buckets_json TEXT,
  pace_hist_json TEXT,
  splits_summary_json TEXT,
  hr_zones_json TEXT,
  cardiac_drift_json TEXT,
  trace_sample_json TEXT,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activities_user_time
  ON activities (user_id, start_time DESC);

CREATE INDEX IF NOT EXISTS idx_activities_user_updated
  ON activities (user_id, updated_at);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY,
  hr_zone_config_json TEXT NOT NULL,
  athlete_profile_json TEXT,
  updated_at INTEGER NOT NULL
);
