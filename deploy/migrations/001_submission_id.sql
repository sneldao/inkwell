-- Migration 001: b633afa schema (nullable dedupe_key) -> submission_id NOT NULL.
-- Rebuilds the table so legacy NULL rows are preserved and the constraint
-- matches a fresh database created from schema.sql.
CREATE TABLE review_responses_new (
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
  submission_id TEXT NOT NULL
);

INSERT INTO review_responses_new (
  id, created_at, reviewer_id, role, well, assignment, condition, record_type,
  prior_exposure, elapsed_seconds, completed, choice, missing_count,
  missing_count_derived, flagged_depth_ft, flagged_reference_gapi,
  flagged_candidate_gapi, flagged_status, evidence_sufficiency,
  evidence_missing, assistance, explanation, quote_permission, submission_id
)
SELECT
  id, created_at, reviewer_id, role, well, assignment, condition, record_type,
  prior_exposure, elapsed_seconds, completed, choice, missing_count,
  missing_count_derived, flagged_depth_ft, flagged_reference_gapi,
  flagged_candidate_gapi, flagged_status, evidence_sufficiency,
  evidence_missing, assistance, explanation, quote_permission,
  COALESCE(dedupe_key, 'legacy-' || id)
FROM review_responses;

DROP TABLE review_responses;
ALTER TABLE review_responses_new RENAME TO review_responses;

CREATE UNIQUE INDEX idx_review_responses_submission
  ON review_responses(submission_id);
CREATE INDEX idx_review_responses_created
  ON review_responses(created_at);
CREATE INDEX idx_review_responses_reviewer
  ON review_responses(reviewer_id, created_at);
