"""Non-destructive migration tests for the deployed D1 schema."""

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


def _table_info(db: sqlite3.Connection) -> list[tuple]:
    return [
        (row[1], row[2], row[3], row[4], row[5])
        for row in db.execute("PRAGMA table_info(review_responses)")
    ]


def test_migrations_preserve_rows_and_match_fresh_schema_contract() -> None:
    db = sqlite3.connect(":memory:")
    db.executescript(OLD_SCHEMA)
    db.execute(
        "INSERT INTO review_responses (created_at, reviewer_id, role, well, assignment,"
        " condition, choice, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ("2026-12-19T00:00:00.000Z", "web-old", "researcher", "4700100668",
         "A=candidate_2", "hosted-inkwell", "A", "old-hash"),
    )
    db.execute(
        "INSERT INTO review_responses (created_at, reviewer_id, role, well, assignment,"
        " condition, choice, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ("2026-12-19T00:00:01.000Z", "web-null", "researcher", "4700100668",
         "A=candidate_2", "hosted-inkwell", "A", None),
    )
    db.executescript(
        (ROOT / "deploy" / "migrations" / "001_submission_id.sql").read_text()
    )
    db.executescript((ROOT / "deploy" / "migrations" / "002_attempt_id.sql").read_text())
    db.executescript(
        (ROOT / "deploy" / "migrations" / "003_coverage_judgment.sql").read_text()
    )
    rows = db.execute(
        "SELECT id, submission_id, attempt_id FROM review_responses ORDER BY id"
    ).fetchall()
    assert rows == [(1, "old-hash", None), (2, "legacy-2", None)]
    columns = {row[0]: row for row in _table_info(db)}
    assert "submission_id" in columns and "dedupe_key" not in columns
    assert "attempt_id" in columns
    assert "coverage_judgment" in columns
    assert columns["submission_id"][2] == 1  # NOT NULL parity with fresh schema
    fresh = sqlite3.connect(":memory:")
    fresh.executescript((ROOT / "deploy" / "schema.sql").read_text())
    assert _table_info(db) == _table_info(fresh)
    indexes = {row[1] for row in db.execute("PRAGMA index_list(review_responses)")}
    assert "idx_review_responses_submission" in indexes
    assert "idx_review_responses_attempt" in indexes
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


def test_fresh_schema_uses_submission_id_and_attempt_id() -> None:
    db = sqlite3.connect(":memory:")
    db.executescript((ROOT / "deploy" / "schema.sql").read_text())
    columns = [row[1] for row in db.execute("PRAGMA table_info(review_responses)")]
    assert "submission_id" in columns
    assert "attempt_id" in columns
    assert "coverage_judgment" in columns
    assert "dedupe_key" not in columns
