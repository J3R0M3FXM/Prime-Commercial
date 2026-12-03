CREATE TABLE IF NOT EXISTS maya_receipts (
  environment TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
  event_key TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  received_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (environment, event_key)
);
