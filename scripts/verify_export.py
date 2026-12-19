#!/usr/bin/env python3
"""Verify an exported Inkwell audit JSON without the app or a model call.

The verifier reads a local export produced by **Export JSON** in the web audit,
recognizes schema version 1, checks the declared sample-column order, validates
the selected interval against the report's window list, recomputes delivered,
missing and outside-tolerance counts (plus paired MAE/RMSE and worst-error
depth) from the original sample rows, and checks the candidate SHA-256 against
a supplied LAS file when one is given.

A pass proves internal consistency of the exported evidence only. It does not
prove the reference LAS, scan calibration or scoring inputs are trustworthy,
and it does not call a model or the scoring module.

Usage:
    python scripts/verify_export.py REPORT.json [--las CANDIDATE.las]

Exit status is 0 when the export passes and 1 when it is rejected.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from hashlib import sha256
from pathlib import Path
from typing import Any

SCHEMA_VERSION = 1
SAMPLE_COLUMNS = ["depth_ft", "reference_gapi", "candidate_gapi"]
COUNT_KEYS = ("samples", "missing_samples", "outside_5pct_samples", "delivered_samples")


class ExportError(ValueError):
    """Raised when an exported audit fails verification."""


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ExportError(message)


def _is_number(value: Any) -> bool:
    return (
        isinstance(value, int | float)
        and not isinstance(value, bool)
        and math.isfinite(float(value))
    )


def _close(actual: Any, expected: float) -> bool:
    return _is_number(actual) and math.isclose(
        float(actual), expected, rel_tol=1e-9, abs_tol=1e-9
    )


def _same(a: Any, b: Any) -> bool:
    return _is_number(a) and _is_number(b) and math.isclose(
        float(a), float(b), rel_tol=0.0, abs_tol=1e-9
    )


def _count(container: dict[str, Any], key: str, where: str) -> int:
    value = container.get(key)
    _require(
        isinstance(value, int) and not isinstance(value, bool) and value >= 0,
        f"{where}.{key} must be a non-negative integer",
    )
    return value


def _read_samples(response: dict[str, Any]) -> list[tuple[float, float | None, float | None]]:
    raw = response.get("samples")
    _require(isinstance(raw, list) and raw, "response.samples must be a non-empty list")
    rows: list[tuple[float, float | None, float | None]] = []
    for i, row in enumerate(raw):
        _require(
            isinstance(row, list) and len(row) == 3,
            f"samples[{i}] must be a three-value row matching sample_columns",
        )
        depth, reference, candidate = row
        _require(_is_number(depth), f"samples[{i}] has a non-finite depth")
        _require(
            reference is None or _is_number(reference),
            f"samples[{i}] has an invalid reference value",
        )
        _require(
            candidate is None or _is_number(candidate),
            f"samples[{i}] has an invalid candidate value",
        )
        rows.append(
            (
                float(depth),
                None if reference is None else float(reference),
                None if candidate is None else float(candidate),
            )
        )
    for i in range(1, len(rows)):
        _require(
            rows[i - 1][0] < rows[i][0],
            f"samples are not in strictly increasing depth order at index {i}",
        )
    return rows


def _recompute(
    rows: list[tuple[float, float | None, float | None]],
    tolerance: float,
    require_paired: bool = True,
) -> dict[str, Any]:
    ref_valid = missing = paired = outside = delivered = 0
    errors: list[float] = []
    max_error = 0.0
    max_depth: float | None = None
    for depth, reference, candidate in rows:
        if reference is None:
            continue
        ref_valid += 1
        if candidate is None:
            missing += 1
            continue
        paired += 1
        error = abs(candidate - reference)
        errors.append(error)
        if error > max_error:
            max_error = error
            max_depth = depth
        if error > tolerance:
            outside += 1
        else:
            delivered += 1
    if require_paired:
        _require(paired >= 3, f"only {paired} paired samples; scoring needs at least three")
    mae = math.fsum(errors) / paired if paired else None
    rmse = math.sqrt(math.fsum(error * error for error in errors) / paired) if paired else None
    return {
        "samples": len(rows),
        "ref_valid": ref_valid,
        "paired": paired,
        "missing": missing,
        "outside": outside,
        "delivered": delivered,
        "mae": mae,
        "rmse": rmse,
        "max_error": max_error if paired else None,
        "max_depth": max_depth if max_error > 0 else None,
    }


def _band_rows(
    rows: list[tuple[float, float | None, float | None]],
    start: float,
    stop: float,
    is_last: bool,
) -> list[tuple[float, float | None, float | None]]:
    # Matches the scoring window boundary rule: [start, stop) except the final
    # band, which includes its stop depth.
    return [
        row for row in rows if start <= row[0] < stop or (is_last and row[0] == stop)
    ]


def _check_task(response: dict[str, Any]) -> tuple[str, float]:
    task = response.get("task")
    _require(isinstance(task, dict), "response.task must be an object")
    task_id = task.get("task_id")
    _require(isinstance(task_id, str) and task_id, "response.task.task_id must be a string")
    track = task.get("track")
    _require(isinstance(track, dict), "response.task.track must be an object")
    _require(track.get("scale_type") == "linear", "response.task.track must be linear")
    low, high = track.get("scale_min"), track.get("scale_max")
    _require(
        _is_number(low) and _is_number(high) and high > low,
        "response.task.track has invalid scale bounds",
    )
    tolerance = response.get("tolerance_gapi")
    expected = 0.05 * (float(high) - float(low))
    _require(
        _close(tolerance, expected),
        f"tolerance_gapi {tolerance!r} is not 5% of the printed scale ({expected:g} GAPI)",
    )
    return task_id, float(tolerance)


def _check_windows(
    response: dict[str, Any], rows: list[tuple[float, float | None, float | None]]
) -> list[dict[str, Any]]:
    windows = response.get("windows")
    _require(isinstance(windows, list) and windows, "response.windows must be a non-empty list")
    for i, band in enumerate(windows):
        where = f"windows[{i}]"
        _require(isinstance(band, dict), f"{where} must be an object")
        _require(_is_number(band.get("start")), f"{where}.start must be a finite number")
        _require(_is_number(band.get("stop")), f"{where}.stop must be a finite number")
        _require(
            float(band["start"]) < float(band["stop"]),
            f"{where}.start must be below its stop",
        )
        if i:
            _require(
                _same(windows[i - 1]["stop"], band["start"]),
                f"{where} does not start at the previous band's stop",
            )
    _require(
        float(windows[0]["start"]) <= rows[0][0],
        "first window starts below the first sample depth",
    )
    _require(
        rows[-1][0] <= float(windows[-1]["stop"]),
        "last window stops above the last sample depth",
    )
    return windows


def _check_band_counts(
    response: dict[str, Any],
    windows: list[dict[str, Any]],
    rows: list[tuple[float, float | None, float | None]],
    tolerance: float,
) -> None:
    covered = 0
    for i, band in enumerate(windows):
        where = f"windows[{i}] ({band['start']:g}-{band['stop']:g} ft)"
        band_rows = _band_rows(
            rows, float(band["start"]), float(band["stop"]), i == len(windows) - 1
        )
        counts = _recompute(band_rows, tolerance, require_paired=False)
        _require(
            _count(band, "samples", where) == counts["samples"],
            f"{where} reports {band.get('samples')} samples, rows give {counts['samples']}",
        )
        _require(
            _count(band, "missing", where) == counts["missing"],
            f"{where} reports {band.get('missing')} missing, rows give {counts['missing']}",
        )
        _require(
            _count(band, "outside_5pct", where) == counts["outside"],
            f"{where} reports {band.get('outside_5pct')} outside tolerance, "
            f"rows give {counts['outside']}",
        )
        _require(
            _count(band, "flagged", where) == counts["missing"] + counts["outside"],
            f"{where} flagged count disagrees with missing plus outside",
        )
        if counts["paired"]:
            _require(
                _close(band.get("mae"), counts["mae"]),
                f"{where} MAE {band.get('mae')!r} disagrees with rows ({counts['mae']:g})",
            )
        else:
            _require(band.get("mae") is None, f"{where} MAE must be null with no paired rows")
        covered += counts["samples"]
    _require(
        covered == len(rows),
        f"windows cover {covered} samples but response has {len(rows)}",
    )
    order = response.get("review_order")
    expected = sorted(
        (i for i, band in enumerate(windows) if band["flagged"]),
        key=lambda i: -int(windows[i]["flagged"]),
    )
    _require(
        order == expected,
        f"review_order {order!r} does not match flagged windows {expected!r}",
    )


def verify_export(export: Any, las_bytes: bytes | None = None) -> dict[str, Any]:
    """Return a verification summary or raise ExportError with a useful reason."""
    _require(isinstance(export, dict), "export must be a JSON object")
    version = export.get("schema_version")
    _require(
        isinstance(version, int) and not isinstance(version, bool) and version == SCHEMA_VERSION,
        f"unsupported schema_version {version!r}; expected {SCHEMA_VERSION}",
    )
    columns = export.get("sample_columns")
    _require(
        columns == SAMPLE_COLUMNS,
        f"sample_columns must be {SAMPLE_COLUMNS!r} in that order, got {columns!r}",
    )
    response = export.get("response")
    _require(isinstance(response, dict), "export.response must be an object")
    task_id, tolerance = _check_task(response)
    rows = _read_samples(response)

    windows = _check_windows(response, rows)
    active = export.get("active_interval_ft")
    _require(
        isinstance(active, list) and len(active) == 2 and all(_is_number(v) for v in active),
        "active_interval_ft must be a two-number [start, stop] pair",
    )
    matches = [
        i
        for i, band in enumerate(windows)
        if _same(band["start"], active[0]) and _same(band["stop"], active[1])
    ]
    _require(
        len(matches) == 1,
        f"active_interval_ft {active!r} does not match exactly one window "
        f"(matched {len(matches)} of {len(windows)})",
    )
    active_index = matches[0]
    _check_band_counts(response, windows, rows, tolerance)

    totals = _recompute(rows, tolerance)
    metrics = response.get("metrics")
    _require(isinstance(metrics, dict), "response.metrics must be an object")
    expected_counts = {
        "samples": totals["samples"],
        "missing_samples": totals["missing"],
        "outside_5pct_samples": totals["outside"],
        "delivered_samples": totals["delivered"],
    }
    for key in COUNT_KEYS:
        reported = _count(metrics, key, "response.metrics")
        _require(
            reported == expected_counts[key],
            f"response.metrics.{key} is {reported}, sample rows give {expected_counts[key]}",
        )
    _require(
        _close(metrics.get("delivered_within_5pct"), totals["delivered"] / totals["ref_valid"]),
        "response.metrics.delivered_within_5pct disagrees with sample rows",
    )
    _require(
        _close(metrics.get("coverage"), totals["paired"] / max(1, totals["ref_valid"])),
        "response.metrics.coverage disagrees with sample rows",
    )
    _require(
        _close(metrics.get("mae"), totals["mae"]),
        f"response.metrics.mae {metrics.get('mae')!r} disagrees with sample rows",
    )
    _require(
        _close(metrics.get("rmse"), totals["rmse"]),
        f"response.metrics.rmse {metrics.get('rmse')!r} disagrees with sample rows",
    )
    _require(
        _close(metrics.get("max_abs_error"), totals["max_error"]),
        "response.metrics.max_abs_error disagrees with sample rows",
    )
    if totals["max_depth"] is None:
        _require(
            metrics.get("max_error_depth_ft") is None,
            "response.metrics.max_error_depth_ft must be null when every error is zero",
        )
    else:
        _require(
            _close(metrics.get("max_error_depth_ft"), totals["max_depth"]),
            "response.metrics.max_error_depth_ft disagrees with sample rows",
        )
    _require(
        _same(metrics.get("depth_start"), rows[0][0])
        and _same(metrics.get("depth_stop"), rows[-1][0]),
        "response.metrics depth range disagrees with sample rows",
    )

    candidate = response.get("candidate")
    _require(isinstance(candidate, dict), "response.candidate must be an object")
    digest = candidate.get("sha256")
    _require(
        isinstance(digest, str)
        and len(digest) == 64
        and all(char in "0123456789abcdef" for char in digest.lower()),
        "response.candidate.sha256 must be a 64-character hex digest",
    )
    digest = digest.lower()
    if las_bytes is not None:
        actual = sha256(las_bytes).hexdigest()
        _require(
            actual == digest,
            f"candidate digest mismatch: report has {digest}, supplied LAS is {actual}",
        )

    comparison = export.get("comparison")
    if comparison is not None:
        _require(isinstance(comparison, list), "comparison must be a list")
        for i, entry in enumerate(comparison):
            _require(isinstance(entry, dict), f"comparison[{i}] must be an object")
            for key in ("candidate", "metrics", "task_id"):
                _require(key in entry, f"comparison[{i}] missing {key}")
            cand, entry_metrics = entry["candidate"], entry["metrics"]
            if (
                entry["task_id"] == task_id
                and isinstance(cand, dict)
                and isinstance(entry_metrics, dict)
                and str(cand.get("sha256", "")).lower() == digest
            ):
                for key in COUNT_KEYS:
                    _require(
                        entry_metrics.get(key) == metrics[key],
                        f"comparison[{i}].metrics.{key} disagrees with the selected response",
                    )

    band = windows[active_index]
    band_rows = _band_rows(
        rows, float(band["start"]), float(band["stop"]), active_index == len(windows) - 1
    )
    active_counts = _recompute(band_rows, tolerance, require_paired=False)
    return {
        "task_id": task_id,
        "schema_version": SCHEMA_VERSION,
        "active_interval_ft": [float(active[0]), float(active[1])],
        "active": {
            "samples": active_counts["samples"],
            "delivered": active_counts["delivered"],
            "missing": active_counts["missing"],
            "outside": active_counts["outside"],
        },
        "totals": {
            "samples": totals["samples"],
            "delivered": totals["delivered"],
            "missing": totals["missing"],
            "outside": totals["outside"],
        },
        "candidate_sha256": digest,
        "las_checked": las_bytes is not None,
    }


def _format(summary: dict[str, Any]) -> str:
    start, stop = summary["active_interval_ft"]
    active, totals = summary["active"], summary["totals"]
    las = (
        "matches supplied LAS"
        if summary["las_checked"]
        else "not checked (no --las supplied)"
    )
    return "\n".join(
        [
            f"PASS: schema {summary['schema_version']} export for {summary['task_id']}",
            f"  active interval {start:g}-{stop:g} ft: {active['samples']} samples, "
            f"delivered {active['delivered']}, missing {active['missing']}, "
            f"outside {active['outside']}",
            f"  full window: {totals['samples']} samples, delivered {totals['delivered']}, "
            f"missing {totals['missing']}, outside {totals['outside']}",
            f"  candidate sha256 {summary['candidate_sha256']} ({las})",
            "  internal consistency only; this does not verify the reference or scan.",
        ]
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify an exported Inkwell audit JSON without the live UI or a model call."
    )
    parser.add_argument("export", type=Path, help="path to an exported audit JSON file")
    parser.add_argument(
        "--las",
        type=Path,
        default=None,
        help="optional candidate LAS file to check against the exported digest",
    )
    args = parser.parse_args(argv)
    try:
        export = json.loads(args.export.read_bytes())
        las_bytes = args.las.read_bytes() if args.las is not None else None
        summary = verify_export(export, las_bytes)
    except OSError as exc:
        print(f"FAIL: cannot read file: {exc}", file=sys.stderr)
        return 1
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        print(f"FAIL: export is not valid JSON: {exc}", file=sys.stderr)
        return 1
    except ExportError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1
    print(_format(summary))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
