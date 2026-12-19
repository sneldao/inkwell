# Can I trust this digitization?

Imagine you manage a paper well-log archive. Two methods have digitized the
same test well. You have a digital reference for that well, but not for the
rest of the archive. Which output would you ask the supplier to revise, and
what evidence would you send?

## Reproduce the evidence

A hosted static replay of the same precomputed public examples is at
<https://inkwell.persidian.com/> (The Challenge),
<https://inkwell.persidian.com/audit/> (Audit Lab, with deep links such as
`?well=668&depth=351&method=baseline`) and
<https://inkwell.persidian.com/review/> (independent reviewer study). The steps
below reproduce the evidence locally from the repository.

From the repository root in a clean environment with Python 3.11+ and `uv`:

```bash
uv sync --frozen --extra dev
uv run --frozen python scripts/check_review.py
uv run --frozen --extra dev pytest -q
uv run --frozen uvicorn inkwell.app:app --host 127.0.0.1 --port 8000
```

Only dependency installation needs the network. No key, account, live
inference, GPU or external dataset download is needed. The replay exits
nonzero on an unexpected delivery count, missing/mismatched recorded review
or changed queue totals. Expect **6 candidates, 3 windows, 2 header and 8
region reviews**. The last two candidates deliberately have no Nexus reviews.
These are consistency checks, not proof of authorship or a benchmark against
commercial tools.

## Inspect the decision

1. Open `http://127.0.0.1:8000`. On **4700100668**, compare **Scan baseline**
   with **Grid filtered**. Out of 2,001 positions, the first delivers 14 within
   tolerance, the second 1,767. The second leaves 188 missing. Open
   **Acceptance report** and inspect the recommended follow-up. A file that
   returned more numbers need not be the better choice.
2. Select the synthetic **gap**. The remaining pairs have zero average
   absolute error. Follow **Review first**: 100 readings are absent between
   275 ft inclusive and 300 ft exclusive. Try **exact copy** as a negative
   control. No interval should need review.
3. On **4700101200, 1,400–1,900 ft**, choose **Grid filtered**. Compare
   the two labeled crops at 1,884.5 ft. The advisory model favored the
   candidate twice. The reference is above the printed scale. Neither the
   model nor this report resolves that discrepancy on its own.
4. On **4700101200, 2,000–2,500 ft**, download either scan-only LAS and
   upload it again. The score must agree; there is no recorded opinion for
   this interval. **Export JSON** preserves the original samples, including
   nulls, even when a lag preview is active. **Acceptance report** is the
   readable handoff; print it or save it as PDF from the print dialog. The
   exported file can be checked offline without the app or a key:
   `uv run --frozen python scripts/verify_export.py REPORT.json --las CANDIDATE.las --verify-las`
   (depth lattice, sample-column order, selected interval, recomputed counts and
   derived metrics, candidate digest, and every exported candidate reading against
   the supplied LAS; nonzero exit on altered evidence). Omit `--las` for the
   standard-library internal-consistency check only, or use `--las` without
   `--verify-las` for digest matching. A pass does not verify the reference LAS
   or scan calibration.

## What do two inspection slots buy?

This is a deterministic simulation, **not a study of people**. Each file
has ten 50 ft bands. The queue ranks bands by missing readings plus errors
over 12.5 GAPI. Allocate two bands per file. Count how many paired errors
**over 25 GAPI** and how many missing positions fall in those bands. The
second threshold tests concentration of larger errors rather than simply
reporting the number used to rank. It is related to the ranking, not an
independent outcome.

| First two bands per file | Large disagreements in view / 3,030 | Missing positions in view / 399 |
| --- | ---: | ---: |
| Shallowest first | 535 | 48 |
| Most missing first | 619 | **144** |
| Inkwell review order | **756** | 101 |

Most missing first finds more omissions. Inkwell surfaces more large
disagreements, but still leaves 2,274 outside the first two bands. **Do not
stop at two bands for acceptance.** The queue has access to a paired
reference; the simpler ordering rules do not. Counts pool six outputs from
two wells. One baseline on 4700100668 alone accounts for 1,954 of 3,030
large discrepancies. Neighboring samples are correlated. The replay prints
the breakdown so this imbalance is visible.

## Check the additional interval

The [protocol](data/wvges/check-protocol.md) fixes the scan geometry,
comparison and inspection budget. On 19 December 2026, the two additional
LAS files were generated and hashed before inspecting the reference overlay
for that interval. Registration was then checked at all six printed rules
before scoring. This was a prospective check on a **known scan**, not an
externally preregistered test or independent holdout well.

```bash
mkdir -p artifacts
uv run --frozen python scripts/trace_demo.py --deep > artifacts/deep.las
uv run --frozen python scripts/trace_demo.py --deep --filter-grid > artifacts/deep-filtered.las
cmp artifacts/deep.las web/static/scan-only-deep.las
cmp artifacts/deep-filtered.las web/static/grid-filtered-deep.las
```

| File at generation | SHA-256 |
| --- | --- |
| `scripts/trace_demo.py` | `a708c5ecb40965a468b4a4f473fed16736660e5b8e4e1d63918bfaaa9c76dda3` |
| `data/wvges/check-protocol.md` | `890b1e012dac76be83a803f316fd8d253b1b6ef7155c07868e43b3bb88d73799` |
| `scan-only-deep.las` | `089a70f13aa82a93b9c110a309b2bdb4c1cf90576ef0723e53bfc3169bc1b1eb` |
| `grid-filtered-deep.las` | `a05ba8b799518f7f5ca9bdc3299e759ef19a31e1d502c0d887525aa1e4f6f3de` |

Both scans and their digital references are courtesy of the West Virginia
Geological and Economic Survey. See [sources and acknowledgement](data/wvges/README.md).
