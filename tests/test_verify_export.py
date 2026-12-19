"""Tests for the key-free exported-audit verifier (scripts/verify_export.py)."""

from __future__ import annotations

import copy
import importlib.util
import json
import math
import subprocess
import sys
from functools import lru_cache
from hashlib import sha256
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
def _comparison() -> list[dict]:
    return [
        {
            "candidate": report["candidate"],
            "metrics": report["metrics"],
            "task_id": report["task"]["task_id"],
        }
        for report in _well_pair()
    ]


@lru_cache(maxsize=1)
def _real_export() -> dict:
    _, filtered = _well_pair()
    # UI default: band containing the worst absolute error.
    worst = filtered["metrics"]["max_error_depth_ft"]
    index = max(
        i for i, band in enumerate(filtered["windows"]) if band["start"] <= worst
    )
    return _wrap(filtered, index, copy.deepcopy(_comparison()))


@lru_cache(maxsize=1)
def _gap_export() -> dict:
    report = evidence(synthetic_las("gap", TASK_ID), "gap", TASK_ID)
    return _wrap(report, 3, copy.deepcopy(_comparison()))


def _tamper_metric(export: dict, field: str, value) -> None:
    """Change a metric in both the selected response and its comparison entry."""
    export["response"]["metrics"][field] = value
    digest = export["response"]["candidate"]["sha256"]
    for entry in export.get("comparison") or []:
        if entry["candidate"].get("sha256") == digest:
            entry["metrics"][field] = value


def _run_cli(tmp_path: Path, export: dict, las: Path | None = None, verify: bool = False):
    path = tmp_path / "report.json"
    path.write_text(json.dumps(export), encoding="utf-8")
    command = [sys.executable, str(ROOT / "scripts" / "verify_export.py"), str(path)]
    if las is not None:
        command += ["--las", str(las)]
    if verify:
        command += ["--verify-las"]
    return subprocess.run(command, capture_output=True, text=True, check=False)


# ---------- tiny synthetic fixture for source-data failure modes ----------


def _tiny_las(candidate_values: list[float | None]) -> bytes:
    lines = [
        "~Version",
        "VERS. 2.0 : LAS",
        "WRAP. NO : One sample per line",
        "~Well",
        "STRT.FT 100 : Start",
        "STOP.FT 102 : Stop",
        "STEP.FT 0.5 : Step",
        "NULL. -9999 : Missing",
        "~Curve",
        "DEPT.FT : Depth",
        "GR.GAPI : Gamma ray",
        "~ASCII",
    ]
    for i, value in enumerate(candidate_values):
        depth = 100 + i * 0.5
        lines.append(f"{depth} {-9999 if value is None else value}")
    return ("\n".join(lines) + "\n").encode("ascii")


def _tiny_export(las_bytes: bytes, exported: list[float | None]) -> dict:
    depths = [100 + i * 0.5 for i in range(5)]
    references = [100.0] * 5
    tolerance = 12.5
    span = 250.0

    def stats(indices: list[int]) -> dict:
        errors = []
        missing = outside = 0
        focus = None
        for i in indices:
            ref, cand = references[i], exported[i]
            if cand is None:
                missing += 1
                continue
            error = abs(cand - ref)
            errors.append(error)
            if error > tolerance:
                outside += 1
        if outside:
            worst_i = max(
                (i for i in indices if exported[i] is not None),
                key=lambda i: abs(exported[i] - references[i]),  # type: ignore[operator]
            )
            focus = {
                "depth_ft": depths[worst_i],
                "reference_gapi": references[worst_i],
                "candidate_gapi": exported[worst_i],
                "reason": "outside_tolerance",
            }
        elif missing:
            missing_i = next(i for i in indices if exported[i] is None)
            focus = {
                "depth_ft": depths[missing_i],
                "reference_gapi": references[missing_i],
                "candidate_gapi": None,
                "reason": "missing",
            }
        return {
            "samples": len(indices),
            "missing": missing,
            "outside": outside,
            "errors": errors,
            "focus": focus,
        }

    bands = [(0, 1), (2, 3, 4)]
    windows = []
    for b, indices in enumerate(bands):
        band_stats = stats(list(indices))
        errors = band_stats["errors"]
        windows.append(
            {
                "start": 100.0 if b == 0 else 101.0,
                "stop": 101.0 if b == 0 else 102.0,
                "missing": band_stats["missing"],
                "outside_5pct": band_stats["outside"],
                "flagged": band_stats["missing"] + band_stats["outside"],
                "samples": band_stats["samples"],
                "focus": band_stats["focus"],
                "mae": math.fsum(errors) / len(errors) if errors else None,
            }
        )
    totals = stats(list(range(5)))
    errors = totals["errors"]
    paired = len(errors)
    max_error = max(errors) if errors else 0.0
    max_index = None
    if max_error > 0:
        max_index = next(
            i
            for i in range(5)
            if exported[i] is not None
            and abs(exported[i] - references[i]) == max_error
        )
    missing_indices = [i for i in range(5) if exported[i] is None]
    gap = 0
    current = 0
    for i in range(5):
        if exported[i] is None:
            current += 1
            gap = max(gap, current)
        else:
            current = 0
    metrics = {
        "curve": "GR",
        "candidate_curve": "GR",
        "depth_start": 100.0,
        "depth_stop": 102.0,
        "depth_step": 0.5,
        "samples": 5,
        "paired_samples": paired,
        "coverage": paired / 5,
        "hallucinated_share": 0.0,
        "largest_missing_gap_depth": gap * 0.5,
        "mae": math.fsum(errors) / paired if paired else None,
        "rmse": math.sqrt(math.fsum(e * e for e in errors) / paired) if paired else None,
        "scale_span": span,
        "mae_pct_scale": 100 * (math.fsum(errors) / paired) / span if paired else None,
        "rmse_pct_scale": 100 * math.sqrt(math.fsum(e * e for e in errors) / paired) / span
        if paired
        else None,
        "within_2pct_scale": sum(e <= 0.02 * span for e in errors) / paired if paired else None,
        "within_5pct_scale": (paired - totals["outside"]) / paired if paired else None,
        "pearson_r": None,
        "best_lag_depth": None,
        "pearson_r_after_lag": None,
        "max_abs_error": max_error,
        "max_error_depth_ft": None
        if max_index is None
        else depths[max_index],
        "offscale_samples": sum(
            1
            for i in range(5)
            if exported[i] is not None and not 0.0 <= exported[i] <= 250.0
        ),
        "reference_offscale_samples": 0,
        "missing_samples": len(missing_indices),
        "outside_5pct_samples": totals["outside"],
        "delivered_samples": paired - totals["outside"],
        "delivered_within_5pct": (paired - totals["outside"]) / 5,
    }
    response = {
        "task": {
            "task_id": "tiny",
            "depth_start_ft": 100.0,
            "depth_stop_ft": 102.0,
            "track": {
                "scale_min": 0.0,
                "scale_max": 250.0,
                "scale_type": "linear",
            },
        },
        "review_order": [
            i
            for i in sorted(
                (i for i, w in enumerate(windows) if w["flagged"]),
                key=lambda i: -windows[i]["flagged"],
            )
        ],
        "tolerance_gapi": tolerance,
        "candidate": {
            "case": None,
            "synthetic": False,
            "sha256": sha256(las_bytes).hexdigest(),
        },
        "metrics": metrics,
        "windows": windows,
        "samples": [
            [depths[i], references[i], exported[i]] for i in range(5)
        ],
    }
    return {
        "schema_version": 1,
        "generated_by": "inkwell web audit",
        "sample_columns": list(COLUMNS),
        "active_interval_ft": [100.0, 101.0],
        "interval_bar_definition": "",
        "delivered_definition": "",
        "comparison": [],
        "response": response,
    }


# ---------- baseline passes ----------


def test_real_export_passes_and_reports_counts(tmp_path: Path) -> None:
    export = copy.deepcopy(_real_export())
    summary = verify_export.verify_export(export)
    assert summary["task_id"] == TASK_ID
    assert summary["schema_version"] == 1
    assert summary["depth_lattice"] == {
        "start": 1400.0,
        "stop": 1900.0,
        "step": 0.25,
        "samples": 2001,
    }
    assert summary["totals"] == {
        "samples": 2001,
        "delivered": 1546,
        "missing": 61,
        "outside": 394,
    }
    result = _run_cli(tmp_path, export)
    assert result.returncode == 0, result.stderr
    assert "PASS: schema 1 export for wvges-4700101200-gr" in result.stdout
    assert "depth lattice 1400-1900 ft, step 0.25 ft, 2001 samples" in result.stdout
    assert "internal consistency only" in result.stdout


def test_real_export_accepts_matching_las_digest(tmp_path: Path) -> None:
    export = copy.deepcopy(_real_export())
    summary = verify_export.verify_export(
        export, (WEB / "grid-filtered.las").read_bytes()
    )
    assert summary["digest_checked"] is True
    assert summary["source_checked"] is False
    result = _run_cli(tmp_path, export, las=WEB / "grid-filtered.las")
    assert result.returncode == 0, result.stderr
    assert "matches supplied LAS; sample values not compared" in result.stdout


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


# ---------- depth lattice integrity ----------


@pytest.mark.parametrize(
    "mutate,match",
    [
        (lambda e: e["response"]["samples"][100].__setitem__(0, 1425.1), "depth lattice"),
        (lambda e: e["response"]["samples"][0].__setitem__(0, 1399.75), "depth lattice"),
        (lambda e: e["response"]["samples"][-1].__setitem__(0, 1900.25), "depth lattice"),
        (lambda e: e["response"]["metrics"].__setitem__("depth_step", 0.5), "depth lattice"),
        (lambda e: e["response"]["task"].__setitem__("depth_start_ft", 1400.25), "depth_start"),
        (lambda e: e["response"]["metrics"].__setitem__("depth_stop", 1900.25), "depth_stop"),
        (lambda e: e["response"]["samples"].pop(), "depth lattice expects"),
        (
            lambda e: e["response"]["windows"][0].__setitem__("start", 1399.75),
            "first window starts",
        ),
    ],
)
def test_depth_lattice_tampering_is_rejected(mutate, match: str) -> None:
    export = copy.deepcopy(_real_export())
    mutate(export)
    with pytest.raises(verify_export.ExportError, match=match):
        verify_export.verify_export(export)


# ---------- derived metrics ----------


@pytest.mark.parametrize(
    "field,delta",
    [
        ("paired_samples", 1),
        ("largest_missing_gap_depth", 1.0),
        ("offscale_samples", 1),
        ("reference_offscale_samples", 1),
        ("within_2pct_scale", 0.01),
        ("within_5pct_scale", 0.01),
        ("pearson_r", 0.01),
        ("hallucinated_share", 0.01),
        ("scale_span", 1.0),
        ("mae_pct_scale", 0.01),
        ("rmse_pct_scale", 0.01),
        ("coverage", 0.01),
        ("delivered_within_5pct", 0.01),
        ("mae", 0.01),
        ("rmse", 0.01),
        ("max_abs_error", 0.01),
    ],
)
def test_derived_metric_tampering_is_rejected(field: str, delta: float) -> None:
    export = copy.deepcopy(_real_export())
    current = export["response"]["metrics"][field]
    _tamper_metric(export, field, current + delta)
    with pytest.raises(verify_export.ExportError):
        verify_export.verify_export(export)


def test_worst_error_depth_tampering_is_rejected() -> None:
    export = copy.deepcopy(_real_export())
    _tamper_metric(
        export,
        "max_error_depth_ft",
        export["response"]["metrics"]["max_error_depth_ft"] + 0.25,
    )
    with pytest.raises(verify_export.ExportError, match="max_error_depth_ft"):
        verify_export.verify_export(export)


def test_focus_row_tampering_is_rejected() -> None:
    export = copy.deepcopy(_gap_export())
    export["response"]["windows"][3]["focus"]["candidate_gapi"] = 0.0
    with pytest.raises(verify_export.ExportError, match="focus"):
        verify_export.verify_export(export)

    export = copy.deepcopy(_gap_export())
    export["response"]["windows"][3]["focus"]["depth_ft"] = 1575.25
    with pytest.raises(verify_export.ExportError, match="focus depth"):
        verify_export.verify_export(export)

    export = copy.deepcopy(_gap_export())
    export["response"]["windows"][3]["focus"]["reason"] = "outside_tolerance"
    with pytest.raises(verify_export.ExportError, match="focus reason"):
        verify_export.verify_export(export)


def test_focus_must_be_null_when_nothing_flagged() -> None:
    export = copy.deepcopy(_gap_export())
    export["response"]["windows"][0]["focus"] = {
        "depth_ft": 1400.0,
        "reference_gapi": 100.0,
        "candidate_gapi": 100.0,
        "reason": "missing",
    }
    with pytest.raises(verify_export.ExportError, match="focus must be null"):
        verify_export.verify_export(export)


# ---------- comparison summary ----------


def test_known_fixture_requires_matching_comparison_entry() -> None:
    export = copy.deepcopy(_real_export())
    digest = export["response"]["candidate"]["sha256"]
    export["comparison"] = [
        entry
        for entry in export["comparison"]
        if entry["candidate"]["sha256"] != digest
    ]
    with pytest.raises(verify_export.ExportError, match="no entry matching"):
        verify_export.verify_export(export)

    export = copy.deepcopy(_real_export())
    export["comparison"] = None
    with pytest.raises(verify_export.ExportError, match="comparison is required"):
        verify_export.verify_export(export)


@pytest.mark.parametrize(
    "mutate,match",
    [
        (
            lambda e: _tamper_metric(
                e,
                "coverage",
                e["response"]["metrics"]["coverage"] + 0.01,
            ),
            "coverage",
        ),
        (
            lambda e: [
                entry["candidate"].__setitem__("method", "other-v1")
                for entry in e["comparison"]
                if entry["candidate"]["sha256"]
                == e["response"]["candidate"]["sha256"]
            ],
            "candidate disagrees",
        ),
        (
            lambda e: [
                entry["metrics"].__setitem__("mae", entry["metrics"]["mae"] + 1)
                for entry in e["comparison"]
                if entry["candidate"]["sha256"]
                == e["response"]["candidate"]["sha256"]
            ],
            "comparison",
        ),
        (
            lambda e: [
                entry.__setitem__("task_id", "other-task")
                for entry in e["comparison"]
            ],
            "task_id",
        ),
    ],
)
def test_comparison_tampering_is_rejected(mutate, match: str) -> None:
    export = copy.deepcopy(_real_export())
    mutate(export)
    with pytest.raises(verify_export.ExportError, match=match):
        verify_export.verify_export(export)


def test_uploaded_candidate_does_not_require_comparison_match() -> None:
    # A changed copy of a fixture is no longer a known fixture: no method tag,
    # no matching comparison entry, and it must still verify.
    raw = (WEB / "grid-filtered.las").read_bytes().replace(b"177.6447", b"177.6448", 1)
    report = evidence(raw)
    assert report["candidate"].get("method") is None
    export = _wrap(report, 0, copy.deepcopy(_comparison()))
    summary = verify_export.verify_export(export, raw)
    assert summary["task_id"] == TASK_ID


# ---------- digest and source-data verification ----------


def test_swapped_candidate_las_is_rejected(tmp_path: Path) -> None:
    export = copy.deepcopy(_real_export())
    with pytest.raises(verify_export.ExportError, match="candidate digest mismatch"):
        verify_export.verify_export(export, (WEB / "scan-only.las").read_bytes())
    result = _run_cli(tmp_path, export, las=WEB / "scan-only.las")
    assert result.returncode == 1
    assert "candidate digest mismatch" in result.stderr


def test_source_data_verification_passes_for_real_and_gap(tmp_path: Path) -> None:
    real = copy.deepcopy(_real_export())
    summary = verify_export.verify_export(
        real, (WEB / "grid-filtered.las").read_bytes(), verify_source=True
    )
    assert summary["source_checked"] is True
    assert summary["source"]["samples"] == 2001
    assert summary["source"]["nulls"] == 61
    result = _run_cli(
        tmp_path, real, las=WEB / "grid-filtered.las", verify=True
    )
    assert result.returncode == 0, result.stderr
    assert "source data: all 2001 exported candidate readings match" in result.stdout
    assert "candidate source data verified" in result.stdout

    gap = copy.deepcopy(_gap_export())
    gap_las = synthetic_las("gap", TASK_ID)
    summary = verify_export.verify_export(gap, gap_las, verify_source=True)
    assert summary["source"]["nulls"] == 100
    assert summary["source"]["samples"] == 2001


def test_source_data_mismatch_is_rejected() -> None:
    # Internal consistency and digest match, but exported readings do not come
    # from the supplied LAS.
    las = _tiny_las([100.0, 100.0, 100.0, 100.0, 100.0])
    export = _tiny_export(las, [100.0, 100.0, 101.0, 100.0, 100.0])
    assert verify_export.verify_export(export, las)["digest_checked"] is True
    with pytest.raises(verify_export.ExportError, match="disagree with supplied LAS"):
        verify_export.verify_export(export, las, verify_source=True)


def test_source_data_checks_nulls_and_missing_intervals() -> None:
    las_null = _tiny_las([100.0, 100.0, None, 100.0, 100.0])
    matching = _tiny_export(las_null, [100.0, 100.0, None, 100.0, 100.0])
    summary = verify_export.verify_export(matching, las_null, verify_source=True)
    assert summary["source"]["nulls"] == 1

    export_claims_value = _tiny_export(las_null, [100.0, 100.0, 100.0, 100.0, 100.0])
    with pytest.raises(verify_export.ExportError, match="LAS has no reading"):
        verify_export.verify_export(export_claims_value, las_null, verify_source=True)

    las_value = _tiny_las([100.0, 100.0, 100.0, 100.0, 100.0])
    export_claims_null = _tiny_export(las_value, [100.0, 100.0, None, 100.0, 100.0])
    with pytest.raises(verify_export.ExportError, match="export is null"):
        verify_export.verify_export(export_claims_null, las_value, verify_source=True)


def test_source_data_checks_lag_fields() -> None:
    export = copy.deepcopy(_real_export())
    las = (WEB / "grid-filtered.las").read_bytes()
    lag = export["response"]["metrics"]["best_lag_depth"]
    assert lag is not None
    _tamper_metric(export, "best_lag_depth", lag + 0.25)
    with pytest.raises(verify_export.ExportError, match="best_lag_depth"):
        verify_export.verify_export(export, las, verify_source=True)


def test_verify_las_requires_las(tmp_path: Path) -> None:
    path = tmp_path / "report.json"
    path.write_text(json.dumps(_real_export()), encoding="utf-8")
    result = subprocess.run(
        [
            sys.executable,
            str(ROOT / "scripts" / "verify_export.py"),
            str(path),
            "--verify-las",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 2
    assert "--verify-las requires --las" in result.stderr


# ---------- other tampering ----------


def test_edited_sample_value_is_rejected_even_without_count_change() -> None:
    export = copy.deepcopy(_real_export())
    rows = export["response"]["samples"]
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
