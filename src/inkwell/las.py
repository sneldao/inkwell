from __future__ import annotations

import csv
from pathlib import Path

import lasio
import numpy as np

from .models import CurveSeries


def load_las_curve(path: str | Path, mnemonic: str) -> CurveSeries:
    """Load one curve from a LAS file, converting the LAS null value to NaN."""
    path = Path(path)
    las = lasio.read(str(path))
    wanted = mnemonic.upper()
    curve = next((c for c in las.curves if c.mnemonic.upper() == wanted), None)
    if curve is None:
        available = ", ".join(c.mnemonic for c in las.curves)
        raise KeyError(f"{path.name} has no curve {mnemonic!r}; available: {available}")

    depth = np.asarray(las.index, dtype=float)
    values = np.asarray(curve.data, dtype=float)
    null_value = getattr(las.well.NULL, "value", None)
    if null_value is not None:
        values = values.copy()
        values[np.isclose(values, float(null_value), equal_nan=False)] = np.nan

    return CurveSeries(depth=depth, values=values, mnemonic=curve.mnemonic, unit=curve.unit or None)


def write_curve_csv(series: CurveSeries, path: str | Path) -> Path:
    """Write a simple depth,value CSV for candidate-curve interchange."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["depth", series.mnemonic])
        for depth, value in zip(series.depth, series.values, strict=True):
            writer.writerow([depth, "" if not np.isfinite(value) else value])
    return path
