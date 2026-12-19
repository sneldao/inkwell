#!/usr/bin/env python3
"""Verify an exported Inkwell audit JSON without the app or a model call.

Three levels of checking are available, each stated in the output:

1. **Internal consistency (default, standard library only).** Recognizes schema
   version 1, checks the declared sample-column order, validates the complete
   depth lattice (task bounds, depth step, sample count, every position),
   validates the selected interval against the window list, recomputes delivered,
   missing and outside-tolerance counts plus paired MAE/RMSE, worst-error depth,
   missing-gap length, off-scale counts, within-scale shares, Pearson r and
   interval focus rows from the original sample rows, and checks `review_order`
   and the `comparison` summary.
2. **Digest matching (`--las`).** Also checks the candidate SHA-256 against a
   supplied LAS file.
3. **Source-data verification (`--las --verify-las`).** Also reads the supplied
   LAS with `lasio`/`numpy`, independently aligns its candidate readings onto
   the exported depth lattice (including nulls and missing intervals), compares
   every exported candidate value and checks the reported lag diagnostic.

A pass proves the checked properties only. It never verifies the reference LAS,
scan calibration or the trustworthiness of the scoring inputs, and it makes no
model call. It is an independent consistency verifier, not tamper-proof
certification.

Usage:
    python scripts/verify_export.py REPORT.json [--las CANDIDATE.las] [--verify-las]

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
DEPTH_TOLERANCE = 1e-6
MAX_LAG_SAMPLES = 20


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


def _same_depth(a: Any, b: Any) -> bool:
    return _is_number(a) and _is_number(b) and math.isclose(
        float(a), float(b), rel_tol=0.0, abs_tol=DEPTH_TOLERANCE
    )


def _count(container: dict[str, Any], key: str, where: str) -> int:
    value = container.get(key)
    _require(
        isinstance(value, int) and not isinstance(value, bool) and value >= 0,
        f"{where}.{key} must be a non-negative integer",
    )
    return value


def _check_optional_close(actual: Any, expected: float | None, message: str) -> None:
    if expected is None:
        _require(actual is None, f"{message} (expected null, got {actual!r})")
    else:
        _require(
            _close(actual, expected),
            f"{message} (expected {expected:g}, got {actual!r})",
        )


def _pearson(xs: list[float], ys: list[float]) -> float | None:
    count = len(xs)
    if count < 3:
        return None
    mean_x = math.fsum(xs) / count
    mean_y = math.fsum(ys) / count
    sxx = math.fsum((x - mean_x) ** 2 for x in xs)
    syy = math.fsum((y - mean_y) ** 2 for y in ys)
    if sxx == 0.0 or syy == 0.0:
        return None
    sxy = math.fsum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys, strict=True))
    return sxy / math.sqrt(sxx * syy)


def _check_task(response: dict[str, Any]) -> dict[str, Any]:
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
    start, stop = task.get("depth_start_ft"), task.get("depth_stop_ft")
    _require(
        _is_number(start) and _is_number(stop) and start < stop,
        "response.task has invalid depth bounds",
    )
    tolerance = response.get("tolerance_gapi")
    expected = 0.05 * (float(high) - float(low))
    _require(
        _close(tolerance, expected),
        f"tolerance_gapi {tolerance!r} is not 5% of the printed scale ({expected:g} GAPI)",
    )
    return {
        "task_id": task_id,
        "tolerance": float(tolerance),
        "depth_start": float(start),
        "depth_stop": float(stop),
        "scale_min": float(low),
        "scale_max": float(high),
    }


def _check_lattice(
    response: dict[str, Any], task: dict[str, Any]
) -> tuple[dict[str, Any], float, int]:
    metrics = response.get("metrics")
    _require(isinstance(metrics, dict), "response.metrics must be an object")
    start, stop = task["depth_start"], task["depth_stop"]
    _require(
        _same_depth(metrics.get("depth_start"), start),
        f"response.metrics.depth_start {metrics.get('depth_start')!r} does not match "
        f"task depth_start_ft {start:g}",
    )
    _require(
        _same_depth(metrics.get("depth_stop"), stop),
        f"response.metrics.depth_stop {metrics.get('depth_stop')!r} does not match "
        f"task depth_stop_ft {stop:g}",
    )
    step = metrics.get("depth_step")
    _require(
        _is_number(step) and float(step) > 0,
        "response.metrics.depth_step must be a positive number",
    )
    step = float(step)
    count = int(math.floor((stop - start) / step)) + 1
    _require(count > 0, "task depth bounds and step produce no samples")
    reported = _count(metrics, "samples", "response.metrics")
    _require(
        reported == count,
        f"response.metrics.samples is {reported}, depth lattice expects {count} "
        f"for {start:g}-{stop:g} ft at {step:g} ft step",
    )
    return metrics, step, count


def _read_samples(
    response: dict[str, Any], start: float, step: float, count: int
) -> list[tuple[float, float | None, float | None]]:
    raw = response.get("samples")
    _require(isinstance(raw, list) and raw, "response.samples must be a non-empty list")
    _require(
        len(raw) == count,
        f"response.samples has {len(raw)} rows, depth lattice expects {count}",
    )
    rows: list[tuple[float, float | None, float | None]] = []
    for i, row in enumerate(raw):
        _require(
            isinstance(row, list) and len(row) == 3,
            f"samples[{i}] must be a three-value row matching sample_columns",
        )
        depth, reference, candidate = row
        _require(_is_number(depth), f"samples[{i}] has a non-finite depth")
        expected = start + i * step
        _require(
            _same_depth(depth, expected),
            f"samples[{i}] depth {depth!r} is not on the expected depth lattice "
            f"({expected!r} ft at step {step:g})",
        )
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
    task: dict[str, Any],
    step: float,
    require_paired: bool = True,
) -> dict[str, Any]:
    tolerance = task["tolerance"]
    scale_min, scale_max = task["scale_min"], task["scale_max"]
    span = abs(scale_max - scale_min)
    ref_valid = missing = paired = outside = delivered = 0
    cand_valid = hallucinated = offscale = ref_offscale = 0
    errors: list[float] = []
    refs: list[float] = []
    cands: list[float] = []
    max_error = 0.0
    max_depth: float | None = None
    gap_run = gap_longest = 0
    for depth, reference, candidate in rows:
        if candidate is not None:
            cand_valid += 1
            if reference is None:
                hallucinated += 1
        if reference is None:
            gap_run = 0
            continue
        ref_valid += 1
        if reference < scale_min or reference > scale_max:
            ref_offscale += 1
        if candidate is None:
            missing += 1
            gap_run += 1
            gap_longest = max(gap_longest, gap_run)
            continue
        gap_run = 0
        paired += 1
        refs.append(reference)
        cands.append(candidate)
        if candidate < scale_min or candidate > scale_max:
            offscale += 1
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
        "cand_valid": cand_valid,
        "paired": paired,
        "missing": missing,
        "outside": outside,
        "delivered": delivered,
        "hallucinated": hallucinated,
        "offscale": offscale,
        "ref_offscale": ref_offscale,
        "largest_missing_gap": float(gap_longest * step),
        "mae": mae,
        "rmse": rmse,
        "max_error": max_error if paired else None,
        "max_depth": max_depth if max_error > 0 else None,
        "within_2pct": sum(error <= 0.02 * span for error in errors) / paired
        if paired
        else None,
        "within_5pct": delivered / paired if paired else None,
        "pearson_r": _pearson(refs, cands),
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


def _check_windows(
    response: dict[str, Any],
    rows: list[tuple[float, float | None, float | None]],
    task: dict[str, Any],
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
        _same(windows[0]["start"], task["depth_start"]),
        f"first window starts at {windows[0]['start']!r}, task depth_start_ft is "
        f"{task['depth_start']:g}",
    )
    _require(
        _same(windows[-1]["stop"], task["depth_stop"]),
        f"last window stops at {windows[-1]['stop']!r}, task depth_stop_ft is "
        f"{task['depth_stop']:g}",
    )
    _require(
        _same_depth(rows[0][0], task["depth_start"])
        and rows[-1][0] <= task["depth_stop"] + DEPTH_TOLERANCE,
        "sample depth extent does not match the task window",
    )
    return windows


def _check_focus(
    band: dict[str, Any],
    band_rows: list[tuple[float, float | None, float | None]],
    tolerance: float,
    where: str,
) -> None:
    flagged = [
        row
        for row in band_rows
        if row[1] is not None and (row[2] is None or abs(row[2] - row[1]) > tolerance)
    ]
    focus = band.get("focus")
    if not flagged:
        _require(focus is None, f"{where} focus must be null when nothing is flagged")
        return
    _require(
        isinstance(focus, dict),
        f"{where} focus must be an object when readings are flagged",
    )
    outside = [
        row
        for row in band_rows
        if row[1] is not None and row[2] is not None and abs(row[2] - row[1]) > tolerance
    ]
    if outside:
        worst = max(abs(row[2] - row[1]) for row in outside)  # type: ignore[operator]
        expected = next(row for row in outside if abs(row[2] - row[1]) == worst)  # type: ignore[operator]
        reason = "outside_tolerance"
    else:
        expected = next(
            row for row in band_rows if row[1] is not None and row[2] is None
        )
        reason = "missing"
    _require(
        _same_depth(focus.get("depth_ft"), expected[0]),
        f"{where} focus depth {focus.get('depth_ft')!r} disagrees with sample rows "
        f"(expected {expected[0]!r})",
    )
    _require(
        _close(focus.get("reference_gapi"), expected[1]),
        f"{where} focus reference value disagrees with sample rows",
    )
    if expected[2] is None:
        _require(
            focus.get("candidate_gapi") is None,
            f"{where} focus candidate value must be null for a missing reading",
        )
    else:
        _require(
            _close(focus.get("candidate_gapi"), expected[2]),
            f"{where} focus candidate value disagrees with sample rows",
        )
    _require(
        focus.get("reason") == reason,
        f"{where} focus reason {focus.get('reason')!r} disagrees with sample rows "
        f"(expected {reason!r})",
    )


def _check_band_counts(
    response: dict[str, Any],
    windows: list[dict[str, Any]],
    rows: list[tuple[float, float | None, float | None]],
    task: dict[str, Any],
    step: float,
) -> None:
    covered = 0
    for i, band in enumerate(windows):
        where = f"windows[{i}] ({band['start']:g}-{band['stop']:g} ft)"
        band_rows = _band_rows(
            rows, float(band["start"]), float(band["stop"]), i == len(windows) - 1
        )
        counts = _recompute(band_rows, task, step, require_paired=False)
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
        _check_focus(band, band_rows, task["tolerance"], where)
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


def _check_metrics(
    metrics: dict[str, Any],
    totals: dict[str, Any],
    task: dict[str, Any],
    step: float,
) -> None:
    span = abs(task["scale_max"] - task["scale_min"])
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
    reported_paired = _count(metrics, "paired_samples", "response.metrics")
    _require(
        reported_paired == totals["paired"],
        f"response.metrics.paired_samples is {reported_paired}, "
        f"sample rows give {totals['paired']}",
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
        _close(metrics.get("scale_span"), span),
        "response.metrics.scale_span disagrees with the task scale",
    )
    _check_optional_close(
        metrics.get("within_2pct_scale"),
        totals["within_2pct"],
        "response.metrics.within_2pct_scale disagrees with sample rows",
    )
    _check_optional_close(
        metrics.get("within_5pct_scale"),
        totals["within_5pct"],
        "response.metrics.within_5pct_scale disagrees with sample rows",
    )
    _check_optional_close(
        metrics.get("pearson_r"),
        totals["pearson_r"],
        "response.metrics.pearson_r disagrees with sample rows",
    )
    _require(
        _close(metrics.get("mae_pct_scale"), 100.0 * totals["mae"] / span),
        "response.metrics.mae_pct_scale disagrees with sample rows",
    )
    _require(
        _close(metrics.get("rmse_pct_scale"), 100.0 * totals["rmse"] / span),
        "response.metrics.rmse_pct_scale disagrees with sample rows",
    )
    _require(
        _close(metrics.get("largest_missing_gap_depth"), totals["largest_missing_gap"]),
        f"response.metrics.largest_missing_gap_depth "
        f"{metrics.get('largest_missing_gap_depth')!r} disagrees with sample rows "
        f"({totals['largest_missing_gap']:g})",
    )
    _require(
        _count(metrics, "offscale_samples", "response.metrics") == totals["offscale"],
        f"response.metrics.offscale_samples is {metrics.get('offscale_samples')}, "
        f"sample rows give {totals['offscale']}",
    )
    _require(
        _count(metrics, "reference_offscale_samples", "response.metrics")
        == totals["ref_offscale"],
        f"response.metrics.reference_offscale_samples is "
        f"{metrics.get('reference_offscale_samples')}, "
        f"sample rows give {totals['ref_offscale']}",
    )
    _require(
        _close(
            metrics.get("hallucinated_share"),
            totals["hallucinated"] / max(1, totals["cand_valid"]),
        ),
        "response.metrics.hallucinated_share disagrees with sample rows",
    )
    lag = metrics.get("best_lag_depth")
    if lag is None:
        _require(
            metrics.get("pearson_r_after_lag") is None,
            "response.metrics.pearson_r_after_lag must be null when best_lag_depth is null",
        )
    else:
        _require(
            _is_number(lag) and abs(float(lag)) <= MAX_LAG_SAMPLES * step + 1e-9,
            f"response.metrics.best_lag_depth {lag!r} is outside the lag search range",
        )
        after = metrics.get("pearson_r_after_lag")
        _require(
            _is_number(after) and -1.000001 <= float(after) <= 1.000001,
            f"response.metrics.pearson_r_after_lag {after!r} is not a correlation",
        )


def _check_comparison(
    export: dict[str, Any],
    response: dict[str, Any],
    metrics: dict[str, Any],
    candidate: dict[str, Any],
    digest: str,
    task_id: str,
) -> None:
    comparison = export.get("comparison")
    known_fixture = (
        isinstance(candidate.get("method"), str)
        and bool(candidate["method"])
        and candidate.get("case") is None
        and candidate.get("synthetic") is False
    )
    if comparison is None:
        _require(
            not known_fixture,
            "comparison is required for a known fixture candidate",
        )
        return
    _require(isinstance(comparison, list), "comparison must be a list")
    matches = 0
    for i, entry in enumerate(comparison):
        where = f"comparison[{i}]"
        _require(isinstance(entry, dict), f"{where} must be an object")
        for key in ("candidate", "metrics", "task_id"):
            _require(key in entry, f"{where} missing {key}")
        _require(
            entry["task_id"] == task_id,
            f"{where}.task_id {entry['task_id']!r} does not match {task_id!r}",
        )
        cand, entry_metrics = entry["candidate"], entry["metrics"]
        _require(isinstance(cand, dict), f"{where}.candidate must be an object")
        _require(isinstance(entry_metrics, dict), f"{where}.metrics must be an object")
        if str(cand.get("sha256", "")).lower() != digest:
            continue
        matches += 1
        _require(
            cand == candidate,
            f"{where}.candidate disagrees with the selected response candidate",
        )
        for key, expected in metrics.items():
            actual = entry_metrics.get(key)
            if isinstance(expected, int) and not isinstance(expected, bool):
                _require(
                    actual == expected,
                    f"{where}.metrics.{key} is {actual!r}, selected response has {expected!r}",
                )
            elif _is_number(expected):
                _require(
                    _close(actual, float(expected)),
                    f"{where}.metrics.{key} is {actual!r}, selected response has {expected!r}",
                )
            else:
                _require(
                    actual == expected,
                    f"{where}.metrics.{key} is {actual!r}, selected response has {expected!r}",
                )
        _require(
            set(entry_metrics) == set(metrics),
            f"{where}.metrics keys disagree with the selected response",
        )
    _require(matches <= 1, f"comparison has {matches} entries matching the selected candidate")
    if known_fixture:
        _require(
            matches == 1,
            "comparison has no entry matching the known fixture candidate",
        )


def _interp_runs(depths: Any, values: Any, query: Any, step: float) -> Any:
    """Interpolate within contiguous finite runs; replicate the documented rule."""
    import numpy as np

    out = np.full_like(query, np.nan, dtype=float)
    valid_indices = np.flatnonzero(np.isfinite(depths) & np.isfinite(values))
    if not len(valid_indices):
        return out
    groups: list[list[int]] = []
    current = [int(valid_indices[0])]
    for idx in map(int, valid_indices[1:]):
        previous = current[-1]
        if idx - previous > 1 or depths[idx] - depths[previous] > 1.5 * step:
            groups.append(current)
            current = [idx]
        else:
            current.append(idx)
    groups.append(current)
    for group in groups:
        idx = np.asarray(group, dtype=int)
        x, y = depths[idx], values[idx]
        inside = slice(query.searchsorted(x[0]), query.searchsorted(x[-1], side="right"))
        out[inside] = np.interp(query[inside], x, y)
    return out


def _load_las_candidate(las_bytes: bytes) -> tuple[Any, Any]:
    try:
        import lasio
        import numpy as np
    except ImportError as exc:  # pragma: no cover - exercised only without deps
        raise ExportError(
            "--verify-las requires lasio and numpy; run with the project environment"
        ) from exc
    from io import StringIO

    try:
        las = lasio.read(StringIO(las_bytes.decode("utf-8-sig")))
        depth_curve = las.curves[0]
        gr = next((curve for curve in las.curves if curve.mnemonic.upper() == "GR"), None)
        _require(gr is not None, "supplied LAS has no GR curve")
        depth = np.asarray(depth_curve.data, dtype=float)
        values = np.asarray(gr.data, dtype=float)
    except ExportError:
        raise
    except Exception as exc:
        raise ExportError(f"supplied LAS is not readable: {exc}") from exc
    _require(
        depth_curve.mnemonic.upper() in {"DEPT", "DEPTH"}
        and (depth_curve.unit or "").upper() in {"FT", "F"},
        "supplied LAS must have DEPT or DEPTH in feet",
    )
    _require(
        (gr.unit or "").upper() in {"GAPI", "API"},
        "supplied LAS must have GR in GAPI or API",
    )
    _require(
        bool(np.isfinite(depth).all())
        and np.unique(depth).size == depth.size
        and not np.isinf(values).any(),
        "supplied LAS must have distinct finite depths and finite or null GR readings",
    )
    order = np.argsort(depth)
    return depth[order], values[order]


def _verify_source(
    rows: list[tuple[float, float | None, float | None]],
    las_bytes: bytes,
    task: dict[str, Any],
    step: float,
) -> dict[str, Any]:
    import numpy as np

    depth, values = _load_las_candidate(las_bytes)
    keep = (depth >= task["depth_start"]) & (depth <= task["depth_stop"])
    d, v = depth[keep], values[keep]
    _require(d.size >= 3, "supplied LAS has fewer than three readings in the task window")
    grid = np.asarray([row[0] for row in rows], dtype=float)
    diffs = np.diff(d)
    diffs = diffs[diffs > 0]
    _require(diffs.size > 0, "supplied LAS has no positive depth step")
    nominal_step = float(np.median(diffs))
    aligned = _interp_runs(d, v, grid, nominal_step)
    mismatches: list[str] = []
    nulls = 0
    for i, row in enumerate(rows):
        expected = aligned[i]
        exported = row[2]
        if not np.isfinite(expected):
            nulls += 1
            if exported is not None:
                mismatches.append(
                    f"samples[{i}] depth {row[0]:g}: export has {exported!r}, "
                    "LAS has no reading"
                )
        elif exported is None:
            mismatches.append(
                f"samples[{i}] depth {row[0]:g}: export is null, "
                f"LAS gives {float(expected):.6g}"
            )
        elif not math.isclose(exported, float(expected), rel_tol=1e-6, abs_tol=1e-6):
            mismatches.append(
                f"samples[{i}] depth {row[0]:g}: export {exported!r}, "
                f"LAS gives {float(expected):.6g}"
            )
        if len(mismatches) >= 3:
            break
    _require(
        not mismatches,
        "exported candidate samples disagree with supplied LAS: " + "; ".join(mismatches),
    )

    ref = np.asarray(
        [np.nan if row[1] is None else row[1] for row in rows], dtype=float
    )
    ref_valid = np.isfinite(ref)
    both = ref_valid & np.isfinite(aligned)
    _require(int(both.sum()) >= 3, "supplied LAS leaves fewer than three paired readings")
    best_lag = 0
    best_corr = -2.0
    for lag in range(-MAX_LAG_SAMPLES, MAX_LAG_SAMPLES + 1):
        shifted = _interp_runs(d, v, grid - lag * step, nominal_step) if lag else aligned
        mask = ref_valid & np.isfinite(shifted)
        if int(mask.sum()) < 0.9 * int(both.sum()):
            continue
        corr = _pearson(
            [float(x) for x in ref[mask]],
            [float(x) for x in shifted[mask]],
        )
        closer_tie = corr == best_corr and abs(lag) < abs(best_lag)
        if corr is not None and (corr > best_corr or closer_tie):
            best_corr = corr
            best_lag = lag
    return {
        "samples": len(rows),
        "nulls": nulls,
        "best_lag_depth": None if best_corr < -1 else float(best_lag * step),
        "pearson_r_after_lag": None if best_corr < -1 else best_corr,
    }


def verify_export(
    export: Any,
    las_bytes: bytes | None = None,
    verify_source: bool = False,
) -> dict[str, Any]:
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
    _require(
        not verify_source or las_bytes is not None,
        "--verify-las requires --las",
    )
    response = export.get("response")
    _require(isinstance(response, dict), "export.response must be an object")
    task = _check_task(response)
    metrics, step, count = _check_lattice(response, task)
    rows = _read_samples(response, task["depth_start"], step, count)

    windows = _check_windows(response, rows, task)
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
    _check_band_counts(response, windows, rows, task, step)

    totals = _recompute(rows, task, step)
    _check_metrics(metrics, totals, task, step)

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

    _check_comparison(export, response, metrics, candidate, digest, task["task_id"])

    source: dict[str, Any] | None = None
    if verify_source and las_bytes is not None:
        source = _verify_source(rows, las_bytes, task, step)
        _check_optional_close(
            metrics.get("best_lag_depth"),
            source["best_lag_depth"],
            "response.metrics.best_lag_depth disagrees with supplied LAS",
        )
        _check_optional_close(
            metrics.get("pearson_r_after_lag"),
            source["pearson_r_after_lag"],
            "response.metrics.pearson_r_after_lag disagrees with supplied LAS",
        )

    band = windows[active_index]
    band_rows = _band_rows(
        rows, float(band["start"]), float(band["stop"]), active_index == len(windows) - 1
    )
    active_counts = _recompute(band_rows, task, step, require_paired=False)
    return {
        "task_id": task["task_id"],
        "schema_version": SCHEMA_VERSION,
        "depth_lattice": {
            "start": task["depth_start"],
            "stop": task["depth_stop"],
            "step": step,
            "samples": count,
        },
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
        "digest_checked": las_bytes is not None,
        "source_checked": source is not None,
        "source": source,
    }


def _format(summary: dict[str, Any]) -> str:
    start, stop = summary["active_interval_ft"]
    active, totals = summary["active"], summary["totals"]
    lattice = summary["depth_lattice"]
    if summary["source_checked"]:
        source = summary["source"]
        digest_line = (
            f"  candidate sha256 {summary['candidate_sha256']} (matches supplied LAS)"
        )
        source_line = (
            f"  source data: all {source['samples']} exported candidate readings match "
            f"supplied LAS ({source['nulls']} null/missing); lag fields match"
        )
        scope_line = (
            "  internal consistency and candidate source data verified; "
            "this does not verify the reference LAS or scan calibration."
        )
    elif summary["digest_checked"]:
        digest_line = (
            f"  candidate sha256 {summary['candidate_sha256']} (matches supplied LAS; "
            "sample values not compared, use --verify-las)"
        )
        source_line = None
        scope_line = (
            "  internal consistency and digest verified; this does not verify the "
            "reference LAS or scan calibration."
        )
    else:
        digest_line = (
            f"  candidate sha256 {summary['candidate_sha256']} "
            "(not checked: no --las supplied)"
        )
        source_line = None
        scope_line = (
            "  internal consistency only; this does not verify the reference or scan."
        )
    lines = [
        f"PASS: schema {summary['schema_version']} export for {summary['task_id']}",
        f"  depth lattice {lattice['start']:g}-{lattice['stop']:g} ft, "
        f"step {lattice['step']:g} ft, {lattice['samples']} samples",
        f"  active interval {start:g}-{stop:g} ft: {active['samples']} samples, "
        f"delivered {active['delivered']}, missing {active['missing']}, "
        f"outside {active['outside']}",
        f"  full window: {totals['samples']} samples, delivered {totals['delivered']}, "
        f"missing {totals['missing']}, outside {totals['outside']}",
        digest_line,
    ]
    if source_line:
        lines.append(source_line)
    lines.append(scope_line)
    return "\n".join(lines)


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
    parser.add_argument(
        "--verify-las",
        action="store_true",
        help="also read the supplied LAS and compare every exported candidate reading",
    )
    args = parser.parse_args(argv)
    if args.verify_las and args.las is None:
        parser.error("--verify-las requires --las")
    try:
        export = json.loads(args.export.read_bytes())
        las_bytes = args.las.read_bytes() if args.las is not None else None
        summary = verify_export(export, las_bytes, verify_source=args.verify_las)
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
