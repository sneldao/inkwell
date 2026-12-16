from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np

from .models import CurveSeries


@dataclass(frozen=True)
class Scale:
    minimum: float
    maximum: float

    @property
    def span(self) -> float:
        return abs(self.maximum - self.minimum)


def _interp_clean(series: CurveSeries, grid: np.ndarray) -> np.ndarray:
    """Interpolate only inside contiguous valid runs.

    A null segment is evidence of missing digitization, not permission to invent a
    straight line across the gap. Runs are also split at unexpectedly large depth
    jumps so sparse or truncated candidate data does not receive free coverage.
    """
    out = np.full_like(grid, np.nan, dtype=float)
    valid_indices = np.flatnonzero(series.finite_mask())
    if len(valid_indices) < 2:
        return out

    nominal_step = series.median_step
    groups: list[list[int]] = []
    current = [int(valid_indices[0])]
    for idx in map(int, valid_indices[1:]):
        previous = current[-1]
        index_jump = idx - previous
        depth_jump = series.depth[idx] - series.depth[previous]
        if index_jump > 1 or depth_jump > 1.5 * nominal_step:
            groups.append(current)
            current = [idx]
        else:
            current.append(idx)
    groups.append(current)

    for group in groups:
        if len(group) < 2:
            continue
        idx = np.asarray(group, dtype=int)
        x = series.depth[idx]
        y = series.values[idx]
        inside = (grid >= x[0]) & (grid <= x[-1])
        out[inside] = np.interp(grid[inside], x, y)
    return out


def _common_grid(reference: CurveSeries, candidate: CurveSeries) -> tuple[np.ndarray, float]:
    start = max(float(np.nanmin(reference.depth)), float(np.nanmin(candidate.depth)))
    stop = min(float(np.nanmax(reference.depth)), float(np.nanmax(candidate.depth)))
    if not stop > start:
        raise ValueError("reference and candidate depth ranges do not overlap")

    step = reference.median_step
    if not np.isfinite(step) or step <= 0:
        raise ValueError("reference depth step must be positive")
    count = int(np.floor((stop - start) / step)) + 1
    if count < 3:
        raise ValueError("overlap contains fewer than three reference samples")
    return start + np.arange(count) * step, step


def _pearson(x: np.ndarray, y: np.ndarray) -> float | None:
    valid = np.isfinite(x) & np.isfinite(y)
    if valid.sum() < 3:
        return None
    xv = x[valid]
    yv = y[valid]
    if float(np.std(xv)) == 0.0 or float(np.std(yv)) == 0.0:
        return None
    return float(np.corrcoef(xv, yv)[0, 1])


def _longest_gap(mask: np.ndarray, step: float) -> float:
    longest = current = 0
    for missing in mask:
        current = current + 1 if missing else 0
        longest = max(longest, current)
    return float(longest * step)


def compare_curves(
    reference: CurveSeries,
    candidate: CurveSeries,
    scale: Scale | None = None,
    max_lag_samples: int = 20,
) -> dict[str, Any]:
    """Compare candidate and reference on the reference depth lattice.

    `best_lag_depth` is the constant amount added to candidate depths that maximizes
    correlation. Positive means the candidate depths needed to increase.
    """
    grid, step = _common_grid(reference, candidate)
    ref = _interp_clean(reference, grid)
    cand = _interp_clean(candidate, grid)

    ref_valid = np.isfinite(ref)
    cand_valid = np.isfinite(cand)
    both = ref_valid & cand_valid
    if both.sum() < 3:
        raise ValueError("fewer than three overlapping finite samples")

    error = cand[both] - ref[both]
    mae = float(np.mean(np.abs(error)))
    rmse = float(np.sqrt(np.mean(error**2)))
    span = scale.span if scale and scale.span > 0 else float(np.nanmax(ref) - np.nanmin(ref))
    if not np.isfinite(span) or span <= 0:
        span = float("nan")

    missing_candidate = ref_valid & ~cand_valid
    hallucinated = cand_valid & ~ref_valid

    best_lag = 0
    best_corr = -2.0
    for lag in range(-max_lag_samples, max_lag_samples + 1):
        shifted = CurveSeries(
            depth=candidate.depth + lag * step,
            values=candidate.values,
            mnemonic=candidate.mnemonic,
            unit=candidate.unit,
        )
        shifted_values = _interp_clean(shifted, grid)
        corr = _pearson(ref, shifted_values)
        closer_tie = corr == best_corr and abs(lag) < abs(best_lag)
        if corr is not None and (corr > best_corr or closer_tie):
            best_corr = corr
            best_lag = lag

    result = {
        "curve": reference.mnemonic,
        "candidate_curve": candidate.mnemonic,
        "depth_start": float(grid[0]),
        "depth_stop": float(grid[-1]),
        "depth_step": float(step),
        "samples": int(len(grid)),
        "paired_samples": int(both.sum()),
        "coverage": float(both.sum() / max(1, ref_valid.sum())),
        "hallucinated_share": float(hallucinated.sum() / max(1, cand_valid.sum())),
        "largest_missing_gap_depth": _longest_gap(missing_candidate, step),
        "mae": mae,
        "rmse": rmse,
        "scale_span": span,
        "mae_pct_scale": float(100.0 * mae / span) if span else None,
        "rmse_pct_scale": float(100.0 * rmse / span) if span else None,
        "within_2pct_scale": float(np.mean(np.abs(error) <= 0.02 * span)) if span else None,
        "within_5pct_scale": float(np.mean(np.abs(error) <= 0.05 * span)) if span else None,
        "pearson_r": _pearson(ref, cand),
        "best_lag_depth": float(best_lag * step),
        "pearson_r_after_lag": None if best_corr < -1 else float(best_corr),
    }
    return result


def make_depth_shifted_candidate(series: CurveSeries, shift_depth: float) -> CurveSeries:
    """Create a controlled failure mode for tests and benchmark smoke demos."""
    depth = series.depth
    values = np.interp(depth + shift_depth, series.depth, series.values, left=np.nan, right=np.nan)
    return CurveSeries(depth=depth, values=values, mnemonic=series.mnemonic, unit=series.unit)
