CREATE TABLE IF NOT EXISTS review_responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  reviewer_id TEXT NOT NULL,
  role TEXT NOT NULL,
  well TEXT NOT NULL,
  assignment TEXT NOT NULL,
  condition TEXT NOT NULL,
  elapsed_seconds INTEGER,
  choice TEXT NOT NULL,
  missing_count INTEGER,
  flagged_depth_ft REAL NOT NULL,
  flagged_reference_gapi REAL NOT NULL,
  flagged_candidate_gapi REAL,
  flagged_status TEXT,
  assistance TEXT,
  explanation TEXT,
  quote_permission INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_review_responses_created
  ON review_responses(created_at);
