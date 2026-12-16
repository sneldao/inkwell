from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass
class CurveSeries:
    """A depth-indexed curve with nulls represented as NaN."""

    depth: np.ndarray
    values: np.ndarray
    mnemonic: str
    unit: str | None = None

    def __post_init__(self) -> None:
        self.depth = np.asarray(self.depth, dtype=float)
        self.values = np.asarray(self.values, dtype=float)
        if self.depth.ndim != 1 or self.values.ndim != 1:
            raise ValueError("depth and values must be one-dimensional")
        if len(self.depth) != len(self.values):
            raise ValueError("depth and values must have the same length")
        if len(self.depth) < 2:
            raise ValueError("at least two samples are required")

        order = np.argsort(self.depth)
        self.depth = self.depth[order]
        self.values = self.values[order]

    @classmethod
    def from_arrays(
        cls,
        depth: list[float] | np.ndarray,
        values: list[float] | np.ndarray,
        mnemonic: str,
        unit: str | None = None,
    ) -> CurveSeries:
        return cls(
            depth=np.asarray(depth, dtype=float),
            values=np.asarray(values, dtype=float),
            mnemonic=mnemonic,
            unit=unit,
        )

    def finite_mask(self) -> np.ndarray:
        return np.isfinite(self.depth) & np.isfinite(self.values)

    @property
    def median_step(self) -> float:
        diffs = np.diff(self.depth[np.isfinite(self.depth)])
        diffs = diffs[diffs > 0]
        if len(diffs) == 0:
            raise ValueError("depth series has no positive step")
        return float(np.median(diffs))
