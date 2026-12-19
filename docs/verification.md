# Verify and reproduce

Inkwell is designed to be checked without trusting a hosted demo. The key-free replay verifies frozen counts and recorded advisory reviews; the export verifier checks evidence after it leaves the app. Neither calls a model.

## Quickstart

```bash
cd inkwell
uv sync --frozen --extra dev
uv run --frozen python scripts/check_review.py
uv run --frozen --extra dev pytest -q
uv run --frozen --extra dev ruff check src tests scripts
uv run --frozen uvicorn inkwell.app:app --host 127.0.0.1 --port 8000
```

Open <http://127.0.0.1:8000>. The app loads the **Scan baseline** — a deliberately
simple rightmost-ink tracer run against three calibrated scan windows — by
default. Pick a synthetic control or upload a candidate LAS (max 4 MiB; larger
uploads return 413). **Export JSON** downloads a self-describing audit: schema version,
sample-column labels, the active interval, and the full response with embedded
scan evidence, provenance and any attached Nexus receipt.

## Check an export offline

The default verifier uses only the standard library and never imports the app or calls a model:

```bash
uv run --frozen python scripts/verify_export.py REPORT.json --las web/static/grid-filtered.las --verify-las
```

Three levels of checking are reported separately:

1. **Internal consistency (default):** schema version 1, declared sample-column order,
the complete depth lattice (task bounds, step, sample count, every position),
the selected interval against the window list, recomputed delivered/missing/outside
counts plus paired MAE/RMSE, worst-error depth, missing-gap length, off-scale counts,
within-scale shares, Pearson r, interval focus rows, `review_order` and the
`comparison` summary.
2. **Digest matching (`--las`):** the candidate SHA-256 against a supplied LAS file.
3. **Source-data verification (`--las --verify-las`):** reads the supplied LAS
(`lasio`/`numpy`), independently aligns its candidate readings onto the exported
depth lattice including nulls and missing intervals, compares every exported
candidate value and checks the reported lag diagnostic.

Altered evidence exits nonzero with a reason. This is an independent consistency
verifier, not tamper-proof certification: a pass does not verify the reference
LAS, scan calibration or the trustworthiness of the scoring inputs.

## Reproduce the baseline

```bash
mkdir -p artifacts
uv run --frozen python scripts/trace_demo.py > artifacts/reproduced.las
cmp artifacts/reproduced.las web/static/scan-only.las
uv run --frozen python scripts/trace_demo.py --well 4700100668 --filter-grid > artifacts/filtered-668.las
cmp artifacts/filtered-668.las web/static/grid-filtered-668.las
```

`trace_demo.py` reads only the scan TIFF; it never touches the reference LAS,
the metrics or the scoring module.

## Key-free judge replay

The fuller replay, expected counts, inspection script, additional-window hashes and caveats are in [JUDGE.md](../JUDGE.md). Script-specific commands and live/metered options are in [scripts/README.md](../scripts/README.md).
