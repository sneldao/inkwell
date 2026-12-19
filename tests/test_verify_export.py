"""Tests for the key-free exported-audit verifier (scripts/verify_export.py)."""

from __future__ import annotations

import copy
import importlib.util
import json
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "verify_export", ROOT / "scripts" / "verify_export.py"
)
assert SPEC and SPEC.loader
verify_export = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(verify_export)

from inkwell.app import TASK_ID, evidence  # noqa: E402
from inkwell.audit import synthetic_las  # noqa: E402

WEB = ROOT / "web" / "static"
COLUMNS = ["depth_ft", "reference_gapi", "candidate_gapi"]


def _wrap(response: dict, active_index: int, comparison: list[dict]) -> dict:
    """Mirror the Export JSON payload built by web/static/app.js."""
    band = response["windows"][active_index]
    return {
        "schema_version": 1,
        "generated_by": "inkwell web audit",
        "sample_columns": list(COLUMNS),
        "active_interval_ft": [band["start"], band["stop"]],
        "interval_bar_definition": (
            "Bars count missing samples or errors over 12.5 GAPI (5% of scale)."
        ),
        "delivered_definition": (
            "Delivered = within 12.5 GAPI of the reference, out of all 2,001 depths. "
            "Missing readings count against it."
        ),
        "comparison": comparison,
        "response": response,
    }


@lru_cache(maxsize=1)
def _well_pair() -> tuple[dict, dict]:
    return (
        evidence((WEB / "scan-only.las").read_bytes()),
        evidence((WEB / "grid-filtered.las").read_bytes()),
    )


@lru_cache(maxsize=1)
def _real_export() -> dict:
    baseline, filtered = _well_pair()
    comparison = [
        {
            "candidate": report["candidate"],
            "metrics": report["metrics"],
            "task_id": report["task"]["task_id"],
        }
        for report in (baseline, filtered)
    ]
    # UI default: band containing the worst absolute error.
    worst = filtered["metrics"]["max_error_depth_ft"]
    index = max(
        i for i, band in enumerate(filtered["windows"]) if band["start"] <= worst
    )
    return _wrap(filtered, index, comparison)


@lru_cache(maxsize=1)
def _gap_export() -> dict:
    baseline, filtered = _well_pair()
    comparison = [
        {
            "candidate": report["candidate"],
            "metrics": report["metrics"],
            "task_id": report["task"]["task_id"],
        }
        for report in (baseline, filtered)
    ]
    report = evidence(synthetic_las("gap", TASK_ID), "gap", TASK_ID)
    return _wrap(report, 3, comparison)


def _run_cli(tmp_path: Path, export: dict, las: Path | None = None):
    path = tmp_path / "report.json"
    path.write_text(json.dumps(export), encoding="utf-8")
    command = [sys.executable, str(ROOT / "scripts" / "verify_export.py"), str(path)]
    if las is not None:
        command += ["--las", str(las)]
    return subprocess.run(command, capture_output=True, text=True, check=False)


def test_real_export_passes_and_reports_counts(tmp_path: Path) -> None:
    export = copy.deepcopy(_real_export())
    summary = verify_export.verify_export(export)
    assert summary["task_id"] == TASK_ID
    assert summary["schema_version"] == 1
    assert summary["totals"] == {
        "samples": 2001,
        "delivered": 1546,
        "missing": 61,
        "outside": 394,
    }
    result = _run_cli(tmp_path, export)
    assert result.returncode == 0, result.stderr
    assert "PASS: schema 1 export for wvges-4700101200-gr" in result.stdout
    assert "internal consistency only" in result.stdout


def test_real_export_accepts_matching_las_digest(tmp_path: Path) -> None:
    export = copy.deepcopy(_real_export())
    summary = verify_export.verify_export(
        export, (WEB / "grid-filtered.las").read_bytes()
    )
    assert summary["las_checked"] is True
    result = _run_cli(tmp_path, export, las=WEB / "grid-filtered.las")
    assert result.returncode == 0, result.stderr
    assert "matches supplied LAS" in result.stdout


def test_gap_export_passes_with_active_band_counts(tmp_path: Path) -> None:
    export = copy.deepcopy(_gap_export())
    summary = verify_export.verify_export(export)
    assert summary["totals"] == {
        "samples": 2001,
        "delivered": 1901,
        "missing": 100,
        "outside": 0,
    }
    assert summary["active_interval_ft"] == [1550.0, 1600.0]
    assert summary["active"] == {
        "samples": 200,
        "delivered": 100,
        "missing": 100,
        "outside": 0,
    }
    result = _run_cli(tmp_path, export)
    assert result.returncode == 0, result.stderr


def test_swapped_candidate_las_is_rejected(tmp_path: Path) -> None:
    export = copy.deepcopy(_real_export())
    with pytest.raises(verify_export.ExportError, match="candidate digest mismatch"):
        verify_export.verify_export(
            export, (WEB / "scan-only.las").read_bytes()
        )
    result = _run_cli(tmp_path, export, las=WEB / "scan-only.las")
    assert result.returncode == 1
    assert "candidate digest mismatch" in result.stderr


def test_edited_sample_value_is_rejected_even_without_count_change() -> None:
    export = copy.deepcopy(_real_export())
    rows = export["response"]["samples"]
    # Move one in-tolerance reading by a small amount: counts stay identical but
    # paired MAE and max error change.
    index = next(
        i
        for i, (_, ref, cand) in enumerate(rows)
        if ref is not None and cand is not None and abs(ref - cand) < 5
    )
    rows[index][2] += 1.0
    with pytest.raises(verify_export.ExportError, match="disagrees"):
        verify_export.verify_export(export)


def test_edited_sample_that_changes_counts_is_rejected() -> None:
    export = copy.deepcopy(_real_export())
    rows = export["response"]["samples"]
    index = next(
        i
        for i, (_, ref, cand) in enumerate(rows)
        if ref is not None and cand is not None and abs(ref - cand) < 1
    )
    rows[index][2] = rows[index][1] + 1000.0
    with pytest.raises(verify_export.ExportError, match="outside|delivered"):
        verify_export.verify_export(export)


def test_edited_metric_number_is_rejected() -> None:
    export = copy.deepcopy(_real_export())
    export["response"]["metrics"]["delivered_samples"] += 1
    with pytest.raises(verify_export.ExportError, match="delivered_samples"):
        verify_export.verify_export(export)


def test_edited_window_count_is_rejected() -> None:
    export = copy.deepcopy(_gap_export())
    export["response"]["windows"][3]["missing"] -= 1
    with pytest.raises(verify_export.ExportError, match="missing"):
        verify_export.verify_export(export)


def test_edited_tolerance_is_rejected() -> None:
    export = copy.deepcopy(_real_export())
    export["response"]["tolerance_gapi"] = 10.0
    with pytest.raises(verify_export.ExportError, match="tolerance_gapi"):
        verify_export.verify_export(export)


def test_invalid_active_interval_is_rejected() -> None:
    export = copy.deepcopy(_real_export())
    export["active_interval_ft"] = [1425.0, 1475.0]
    with pytest.raises(verify_export.ExportError, match="does not match exactly one window"):
        verify_export.verify_export(export)
    export["active_interval_ft"] = [1400.0]
    with pytest.raises(verify_export.ExportError, match="two-number"):
        verify_export.verify_export(export)


def test_reordered_sample_columns_are_rejected() -> None:
    export = copy.deepcopy(_real_export())
    export["sample_columns"] = [
        "depth_ft",
        "candidate_gapi",
        "reference_gapi",
    ]
    with pytest.raises(verify_export.ExportError, match="sample_columns"):
        verify_export.verify_export(export)


def test_unsupported_schema_version_is_rejected() -> None:
    export = copy.deepcopy(_real_export())
    export["schema_version"] = 2
    with pytest.raises(verify_export.ExportError, match="schema_version"):
        verify_export.verify_export(export)


def test_review_order_tampering_is_rejected() -> None:
    export = copy.deepcopy(_gap_export())
    export["response"]["review_order"] = []
    with pytest.raises(verify_export.ExportError, match="review_order"):
        verify_export.verify_export(export)


def test_cli_reports_unreadable_and_invalid_json(tmp_path: Path) -> None:
    missing = tmp_path / "missing.json"
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "verify_export.py"), str(missing)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 1
    assert "cannot read file" in result.stderr

    bad = tmp_path / "bad.json"
    bad.write_text("{not json", encoding="utf-8")
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "verify_export.py"), str(bad)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 1
    assert "not valid JSON" in result.stderr
