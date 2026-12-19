-- Migration 002: stable review-attempt identifier, separate from per-payload submission_id.
ALTER TABLE review_responses ADD COLUMN attempt_id TEXT;
CREATE INDEX IF NOT EXISTS idx_review_responses_attempt
  ON review_responses(attempt_id);
