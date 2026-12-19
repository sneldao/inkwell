-- Migration: b633afa deployed schema (dedupe_key) -> submission_id idempotency.
-- Non-destructive: existing rows keep their old content hash as submission_id.
ALTER TABLE review_responses RENAME COLUMN dedupe_key TO submission_id;
DROP INDEX IF EXISTS idx_review_responses_dedupe;
CREATE UNIQUE INDEX IF NOT EXISTS idx_review_responses_submission
  ON review_responses(submission_id);
