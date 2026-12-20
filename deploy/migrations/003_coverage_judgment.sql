-- Migration 003: optional post-result coverage-judgment question.
ALTER TABLE review_responses ADD COLUMN coverage_judgment TEXT;
