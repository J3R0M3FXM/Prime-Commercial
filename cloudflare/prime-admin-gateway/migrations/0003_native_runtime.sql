CREATE TABLE IF NOT EXISTS native_runtime_credentials (
  user_id TEXT PRIMARY KEY,
  encrypted_credential TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS native_runtime_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0
);
