# Inkwell

**An independent audit bench for scanned well-log digitization.**

**A digitized well log was 98.40% complete. Only 0.70% of requested readings were within tolerance.**

On a public West Virginia scan, a simple digitizer followed a printed grid line instead of the gamma-ray curve. Filtering the grid lowered coverage to 90.60%, but delivered 88.31% of requested readings within a ±12.5 GAPI example tolerance. Inkwell exists to make that distinction visible before a team accepts a digitized batch.

The [USGS guide to log scanners](https://www.usgs.gov/programs/national-geological-and-geophysical-data-preservation-program/log-scanners) describes how even good scans can lead an automatic tracer onto a grid line. Inkwell compares candidate LAS files against a trusted reference, measures discrepancies in engineering units, maps them back to the scan and packages evidence a reviewer can send back for correction. A calibrated reference is required to score an output.

![Inkwell audit of well 4700100668 showing Scan baseline at 351 ft with 14 of 2,001 readings within tolerance versus Grid filtered with 1,767](docs/screenshots/scan-comparison.png)

*Well 4700100668: high coverage did not mean usable digitization. At 351 ft the scan-only baseline followed a printed grid line; grid filtering produced fewer readings but far more usable ones.*

## Try it now

| Destination | What to do |
| --- | --- |
| [The Challenge](https://inkwell.persidian.com/) | Three short interactive demonstrations: trace choice, completeness trap and missing-data paradox |
| [Audit Lab](https://inkwell.persidian.com/audit/) | Inspect the full evidence, compare methods, copy finding links and export receipts |
| [Reviewer Study](https://inkwell.persidian.com/review/) | Complete a 3–5 minute blinded practitioner review |
| [How it works](https://inkwell.persidian.com/how/) | Short technical narrative for judges and evaluators |

The hosted site serves frozen public examples. It makes no live model calls and accepts no file uploads.

![The Inkwell Challenge trace test at 1,884.5 ft with two marked traces and the question Which trace would you trust?](docs/screenshots/challenge-trace.png)

*The hosted Challenge turns the real scan into the interface: follow the ink, compare your choice with Nexus and the reference, then inspect the evidence.*

![Before/after comparison at 351 ft showing Scan baseline 227.00 GAPI outside tolerance and Grid filtered 24.00 GAPI within tolerance against the same scan](docs/screenshots/before-after.png)

*Audit Lab at 351 ft: both candidate readings stay visible while the divider reveals the surrounding extraction paths, with the fixed ±12.5 GAPI benchmark counts.*

## What Inkwell measures

- **Delivered readings** within a stated tolerance across every requested reference depth, so missing readings cannot hide behind good averages.
- **Engineering-unit error** in GAPI, plus paired MAE/RMSE and off-scale counts.
- **Missing intervals and coverage gaps** that should be returned for completion.
- **Depth-registration clues**, including a bounded constant-lag diagnostic that is reported rather than silently corrected.
- **Scan-linked evidence** showing exactly where the candidate diverges from the paper record.
- **Advisory visual review** through recorded Nexus receipts where useful; model output never changes the deterministic score.

## Headline example

Well `4700100668`, 100–600 ft, fixed ±12.5 GAPI diagnostic tolerance:

| Demo method | Coverage | Delivered within tolerance | Missing depths |
| --- | ---: | ---: | ---: |
| Scan baseline | 98.40% | 0.70% (14 / 2,001) | 32 |
| Grid filtered | 90.60% | 88.31% (1,767 / 2,001) | 188 |

These are two deliberately simple demo methods on one public window, not a vendor ranking. The full table, repeated-window check, review-queue analysis and caveats are in [Evidence and methodology](docs/evidence.md).

## Quickstart

```bash
uv sync --frozen --extra dev
uv run --frozen python scripts/check_review.py
uv run --frozen --extra dev pytest -q
uv run --frozen uvicorn inkwell.app:app --host 127.0.0.1 --port 8000
```

Open <http://127.0.0.1:8000> for the local app. Verify an exported audit without a key or model call:

```bash
uv run --frozen python scripts/verify_export.py REPORT.json --las web/static/grid-filtered.las --verify-las
```

See [Verify and reproduce](docs/verification.md) for the complete offline verification contract and baseline regeneration commands.

## Documentation

Start with the [documentation index](docs/README.md).

| I want to… | Read |
| --- | --- |
| Evaluate the product | [Product tour](docs/product-tour.md), [Evidence and methodology](docs/evidence.md), [Key-free judge replay](JUDGE.md), [Four-minute demo](DEMO.md) |
| Run or verify it | [Verify and reproduce](docs/verification.md), [Scripts](scripts/README.md) |
| Review practitioner evidence | [Reviewer study protocol](REVIEW.md), [WVGES data manifest](data/wvges/README.md), [Recorded advisory reviews](data/wvges/reviews/README.md) |
| Operate or extend it | [Project structure and integrity](docs/project.md), [D1 migrations](deploy/migrations/README.md) |

## Integrity and limits

- Deterministic measurements are the score. Nexus or other model output is advisory evidence only.
- Reference LAS files and embedded plot metadata are scoring materials, never extractor inputs.
- Synthetic candidates and degradations are labeled synthetic.
- The public evidence covers three visually checked gamma-ray windows on two wells; it cannot establish archive-wide generalization.
- Inkwell does not claim commercial digitizer rankings, labor savings or production LAS export. The tracer is a demo subject, not the product.

## Companion tooling — format conformance

Inkwell audits digitization fidelity against the scan; it does not validate whether a delivered LAS file conforms to the LAS 2.0 format itself. That adjacent layer is [DepthProof](https://github.com/udirobert/depthproof) ([live evidence](https://udirobert.github.io/depthproof/)), a strict zero-dependency LAS validator and semantic diff tool. The failure modes are orthogonal: a file can be faithfully traced yet malformed on delivery, or fully conforming yet wrongly traced. A defensible intake pipeline needs both — scan-linked fidelity evidence from Inkwell, format evidence from DepthProof.

## Data and attribution

The scans and reference logs are small public samples courtesy of the **West Virginia Geological and Economic Survey**, reproduced with acknowledgement. See the [WVGES data manifest](data/wvges/README.md). ROGII competition data is not used.

## Build process and AI assistance

This build-week project used disclosed AI coding assistance. Devin assisted with the scoring code, scan calibration, interface, tests, evaluation and documentation. A Nexus-connected Pi agent built the key-free export verifier and related tests, and also contributed the hosted static experience, evidence cards, receipts, reviewer feedback worker and later stabilization work. Recorded Fireworks Nexus image calls are advisory runtime evidence, distinct from coding-agent usage. See [Project structure and integrity](docs/project.md) for the full disclosure, design lineage and prior-art position.

## License

MIT. Scan and reference data remain courtesy of the West Virginia Geological and Economic Survey, reproduced with acknowledgement.
