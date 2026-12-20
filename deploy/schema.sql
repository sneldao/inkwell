CREATE TABLE IF NOT EXISTS review_responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  reviewer_id TEXT NOT NULL,
  role TEXT NOT NULL,
  well TEXT NOT NULL,
  assignment TEXT NOT NULL,
  condition TEXT NOT NULL,
  record_type TEXT NOT NULL DEFAULT 'hosted-walkthrough',
  prior_exposure TEXT,
  elapsed_seconds INTEGER,
  completed INTEGER,
  choice TEXT NOT NULL,
  missing_count INTEGER,
  missing_count_derived INTEGER NOT NULL DEFAULT 1,
  flagged_depth_ft REAL,
  flagged_reference_gapi REAL,
  flagged_candidate_gapi REAL,
  flagged_status TEXT,
  evidence_sufficiency TEXT,
  evidence_missing TEXT,
  assistance TEXT,
  explanation TEXT,
  quote_permission INTEGER NOT NULL DEFAULT 0,
  submission_id TEXT NOT NULL,
  attempt_id TEXT,
  coverage_judgment TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_review_responses_submission
  ON review_responses(submission_id);

CREATE INDEX IF NOT EXISTS idx_review_responses_created
  ON review_responses(created_at);

CREATE INDEX IF NOT EXISTS idx_review_responses_reviewer
  ON review_responses(reviewer_id, created_at);

CREATE INDEX IF NOT EXISTS idx_review_responses_attempt
  ON review_responses(attempt_id);
