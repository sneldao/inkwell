"""Scoring-side controls and evidence for public GR windows, never extractor inputs."""

from __future__ import annotations

from functools import lru_cache
from hashlib import sha256
from io import StringIO
from pathlib import Path
from typing import Literal

import lasio
import numpy as np

from .las import load_las_curve
from .metrics import Scale, align_curves, compare_curves, make_depth_shifted_candidate
from .models import CurveSeries
from .tasks import TaskManifest, load_tasks

DATA = Path(__file__).resolve().parents[2] / "data" / "wvges"
TASK_ID = "wvges-4700101200-gr"
SECOND_TASK_ID = "wvges-4700100668-gr"
DEEP_TASK_ID = "wvges-4700101200-gr-deep"
Control = Literal["control", "shift", "inverted", "noise", "gap", "offscale"]


@lru_cache(maxsize=3)
def scoring_window(task_id: str = TASK_ID) -> tuple[TaskManifest, CurveSeries]:
    task = next((t for t in load_tasks(DATA / "tasks.json") if t.task_id == task_id), None)
    if (
        not task
        or task.status != "verified"
        or task.split != "public"
        or (task.track.scale_type != "linear")
    ):
        raise ValueError("No verified public linear track available")
    series = load_las_curve(DATA / task.reference, task.curve)
    keep = (series.depth >= task.depth_start_ft) & (series.depth <= task.depth_stop_ft)
    return task, CurveSeries(series.depth[keep], series.values[keep], task.curve, series.unit)


def synthetic_las(case: Control, task_id: str = TASK_ID) -> bytes:
    task, ref = scoring_window(task_id)
    d, v = ref.depth, ref.values.copy()
    offset = d - task.depth_start_ft
    if case == "shift":
        v = make_depth_shifted_candidate(ref, 5).values
    elif case == "inverted":
        v = task.track.scale_min + task.track.scale_max - v
    elif case == "noise":
        v += np.random.default_rng(1200).normal(0, 12, len(v))
    elif case == "gap":
        v[(offset >= 175) & (offset < 200)] = np.nan
    elif case == "offscale":
        v[(offset >= 190) & (offset < 200)] = 325
    elif case != "control":
        raise ValueError("Unknown control")

    header = f"""~Version
VERS. 2.0 : LAS
WRAP. NO : One depth per line
~Well
STRT.FT {d[0]} : Start
STOP.FT {d[-1]} : Stop
STEP.FT {ref.median_step} : Step
NULL. -9999 : Missing
WELL. INKWELL SYNTHETIC {case} : Based on West Virginia Geological and Economic Survey
~Curve
DEPT.FT : Depth
GR.GAPI : Synthetic gamma ray
~ASCII
"""
    rows = (f"{z} {x if np.isfinite(x) else -9999}\n" for z, x in zip(d, v, strict=True))
    return (header + "".join(rows)).encode("ascii")


def read_candidate(raw: bytes) -> CurveSeries:
    try:
        las = lasio.read(StringIO(raw.decode("utf-8-sig")))
        depth = las.curves[0]
        gr = las.curves["GR"]
        d, v = np.asarray(depth.data, dtype=float), np.asarray(gr.data, dtype=float)
    except Exception as exc:
        raise ValueError("Expected readable LAS with a GR curve") from exc
    if depth.mnemonic.upper() not in {"DEPT", "DEPTH"} or depth.unit.upper() not in {"FT", "F"}:
        raise ValueError("Expected DEPT or DEPTH in feet")
    if gr.unit.upper() not in {"GAPI", "API"}:
        raise ValueError("Expected GR in GAPI or API")
    if not np.isfinite(d).all() or np.unique(d).size != d.size or np.isinf(v).any():
        raise ValueError("Expected distinct finite depths and finite or null GR readings")
    return CurveSeries(d, v, "GR", "GAPI")


@lru_cache(maxsize=3)
def source_hashes(task_id: str) -> dict[str, str]:
    task, _ = scoring_window(task_id)
    return {
        "scan_sha256": sha256((DATA / task.scan).read_bytes()).hexdigest(),
        "reference_sha256": sha256((DATA / task.reference).read_bytes()).hexdigest(),
        "calibration_sha256": sha256(task.track.model_dump_json().encode()).hexdigest(),
    }


def audit(raw: bytes, case: Control | None = None, task_id: str = TASK_ID) -> dict:
    task, ref = scoring_window(task_id)
    candidate = read_candidate(raw)
    scale = Scale(task.track.scale_min, task.track.scale_max)
    # Limit the lag search to the scored interval; do not borrow data beyond the window.
    keep = (candidate.depth >= task.depth_start_ft) & (candidate.depth <= task.depth_stop_ft)
    if keep.sum() < 3:
        raise ValueError(
            f"Need three readings in the {task.depth_start_ft:g}-{task.depth_stop_ft:g} ft window"
        )
    candidate = CurveSeries(candidate.depth[keep], candidate.values[keep], "GR", "GAPI")
    metrics = compare_curves(ref, candidate, scale)
    grid, truth, values, _ = align_curves(ref, candidate)
    error = np.abs(truth - values)
    worst = int(np.nanargmax(error))
    metrics["max_abs_error"] = float(error[worst])
    metrics["max_error_depth_ft"] = float(grid[worst]) if error[worst] > 0 else None
    offscale = (values < scale.minimum) | (values > scale.maximum)
    metrics["offscale_samples"] = int(offscale.sum())
    metrics["reference_offscale_samples"] = int(
        ((truth < scale.minimum) | (truth > scale.maximum)).sum()
    )
    # Localize errors without letting a high-amplitude spike hide missing intervals.
    windows = []
    tolerance = 0.05 * scale.span
    missing = np.isfinite(truth) & ~np.isfinite(values)
    outside = np.isfinite(error) & (error > tolerance)
    metrics["missing_samples"] = int(missing.sum())
    metrics["outside_5pct_samples"] = int(outside.sum())
    metrics["delivered_samples"] = int((np.isfinite(error) & ~outside).sum())
    # All valid reference positions, not just survivors: omitting the hard
    # readings cannot improve the share delivered within tolerance.
    metrics["delivered_within_5pct"] = metrics["delivered_samples"] / int(np.isfinite(truth).sum())
    for start in np.arange(task.depth_start_ft, task.depth_stop_ft, 50):
        stop = min(start + 50, task.depth_stop_ft)
        mask = (grid >= start) & ((grid < stop) if stop < task.depth_stop_ft else (grid <= stop))
        paired = mask & np.isfinite(error)
        flagged = mask & (missing | outside)
        focus = None
        if flagged.any():
            # One inspectable example per band, preserving the original LAS values.
            idx = (
                int(np.argmax(np.where(mask & outside, error, -1)))
                if (mask & outside).any()
                else (int(np.flatnonzero(mask & missing)[0]))
            )
            focus = {
                "depth_ft": float(grid[idx]),
                "reference_gapi": float(truth[idx]),
                "candidate_gapi": None if missing[idx] else float(values[idx]),
                "reason": "missing" if missing[idx] else "outside_tolerance",
            }
        windows.append(
            {
                "start": float(start),
                "stop": float(stop),
                "missing": int((mask & missing).sum()),
                "outside_5pct": int((mask & outside).sum()),
                "flagged": int(flagged.sum()),
                "samples": int(mask.sum()),
                "focus": focus,
                "mae": float(error[paired].mean()) if paired.any() else None,
            }
        )
    # Preserve depth order for the plot. Equal counts keep shallower intervals first.
    queue = sorted(
        (i for i, band in enumerate(windows) if band["flagged"]),
        key=lambda i: -windows[i]["flagged"],
    )
    return {
        "task": task.model_dump(exclude={"reference"}),
        "review_order": queue,
        "sources": source_hashes(task_id),
        "tolerance_gapi": tolerance,
        "candidate": {
            "case": case,
            "synthetic": case is not None or b"INKWELL SYNTHETIC" in raw.upper(),
            "sha256": sha256(raw).hexdigest(),
        },
        "metrics": metrics,
        "windows": windows,
        "samples": [
            [float(z), float(r) if np.isfinite(r) else None, float(v) if np.isfinite(v) else None]
            for z, r, v in zip(grid, truth, values, strict=True)
        ],
    }
