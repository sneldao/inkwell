"""Non-destructive migration test for the deployed D1 schema."""

from __future__ import annotations

import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OLD_SCHEMA = """
CREATE TABLE review_responses (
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
  dedupe_key TEXT
);
CREATE UNIQUE INDEX idx_review_responses_dedupe ON review_responses(dedupe_key);
"""


def test_migration_preserves_rows_and_adds_submission_id() -> None:
    db = sqlite3.connect(":memory:")
    db.executescript(OLD_SCHEMA)
    db.execute(
        "INSERT INTO review_responses (created_at, reviewer_id, role, well, assignment,"
        " condition, choice, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ("2026-12-19T00:00:00.000Z", "web-old", "researcher", "4700100668",
         "A=candidate_2", "hosted-inkwell", "A", "old-hash"),
    )
    migration = (ROOT / "deploy" / "migrations" / "001_submission_id.sql").read_text()
    db.executescript(migration)
    columns = [row[1] for row in db.execute("PRAGMA table_info(review_responses)")]
    assert "submission_id" in columns
    assert "dedupe_key" not in columns
    rows = db.execute("SELECT submission_id, reviewer_id FROM review_responses").fetchall()
    assert rows == [("old-hash", "web-old")]
    indexes = {row[1] for row in db.execute("PRAGMA index_list(review_responses)")}
    assert "idx_review_responses_submission" in indexes
    assert "idx_review_responses_dedupe" not in indexes
    try:
        db.execute(
            "INSERT INTO review_responses (created_at, reviewer_id, role, well,"
            " assignment, condition, choice, submission_id) VALUES"
            " ('x','y','z','4700100668','a','c','A','old-hash')"
        )
    except sqlite3.IntegrityError:
        pass
    else:  # pragma: no cover
        raise AssertionError("submission_id unique index was not enforced")


def test_fresh_schema_uses_submission_id() -> None:
    db = sqlite3.connect(":memory:")
    db.executescript((ROOT / "deploy" / "schema.sql").read_text())
    columns = [row[1] for row in db.execute("PRAGMA table_info(review_responses)")]
    assert "submission_id" in columns
    assert "dedupe_key" not in columns
