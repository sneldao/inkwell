"""Small, deliberately fallible scan-only subjects for the Inkwell audit."""

import argparse
import warnings
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_opening, median_filter

ROOT = Path(__file__).resolve().parents[1]
# Scan filename, first printed depth, rows of the 100 ft rules, left edge,
# drift, track width. Never read a scoring manifest or LAS to make a trace.
SCANS = {
    "4700101200": ("4700101200gdct.tif", 1400, [3411, 3812, 4217, 4618, 5022, 5425], 314, 14, 501),
    "4700100668": ("4700100668dgc1.tif", 100, [3782, 4793, 5801, 6810, 7818, 8824], 612, -55, 500),
}
DEEP = ("4700101200gdct.tif", 2000, [5828, 6231, 6633, 7037, 7439, 7844], 331, 16, 501)


def trace(well: str, filter_grid: bool, deep: bool = False) -> tuple[np.ndarray, np.ndarray]:
    if deep and well != "4700101200":
        raise ValueError("The additional window is only calibrated for 4700101200")
    name, start, rows, origin, drift, width = DEEP if deep else SCANS[well]
    depth = np.arange(start, start + 500.25, 0.25)
    y = np.interp(depth, np.arange(start, start + 501, 100), rows)
    left = np.rint(origin + drift * (y - rows[0]) / (rows[-1] - rows[0])).astype(int)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", Image.DecompressionBombWarning)
        with Image.open(ROOT / "data/wvges/scans" / name) as image:
            crop = np.asarray(
                image.crop((0, rows[0], int(left.max()) + width + 1, rows[-1] + 1)).convert("L")
            )
    x = np.arange(6, width - 5)
    ink = crop[np.rint(y).astype(int)[:, None] - rows[0], left[:, None] + x] < 128
    ink[:, np.abs(x - width / 2) < 4] = False
    valid = ink.sum(axis=1) < 0.6 * len(x)
    if filter_grid:
        # Remove long straight rules and isolated specks. This can erase real
        # vertical curve segments too; missing output is left missing.
        rules = binary_opening(ink, structure=np.ones((35, 1), bool)) | binary_opening(
            ink, structure=np.ones((1, 90), bool)
        )
        ink = binary_opening(ink & ~rules, structure=np.ones((2, 3), bool))
    edge = np.where(ink, x, 0).max(axis=1)
    smoothed = median_filter(edge, size=5, mode="nearest")
    return depth, np.where(valid & ink.any(axis=1) & (smoothed > 0), smoothed * 250 / width, np.nan)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--well", choices=SCANS, default="4700101200")
    parser.add_argument("--filter-grid", action="store_true")
    parser.add_argument("--deep", action="store_true", help="Use 2000-2500 ft on 4700101200")
    args = parser.parse_args()
    depth, values = trace(args.well, args.filter_grid, args.deep)
    method = "grid-filtered" if args.filter_grid else "rightmost-ink"
    print(f"""~Version
VERS. 2.0 : LAS
WRAP. NO : One sample per line
~Well
STRT.FT {depth[0]:.0f} : Start
STOP.FT {depth[-1]:.0f} : Stop
STEP.FT 0.25 : Step
NULL. -9999 : Missing
WELL. {args.well} : Scan courtesy of West Virginia Geological and Economic Survey
~Curve
DEPT.FT : Measured depth
GR.GAPI : Inkwell {method} demo baseline
~ASCII""")
    for z, v in zip(depth, values, strict=True):
        print(f"{z:.2f} {v if np.isfinite(v) else -9999:.4f}")


if __name__ == "__main__":
    main()
