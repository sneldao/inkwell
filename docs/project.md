# Project structure, integrity and disclosure

## Repository layout

| Path | Contents |
| --- | --- |
| `src/inkwell/` | FastAPI app (`app.py`), scoring (`metrics.py`, `audit.py`), LAS I/O (`las.py`), task manifests (`tasks.py`), advisory review replay (`reviews.py`, `nexus.py`) |
| `web/static/` | Single-page audit UI and six candidate LAS fixtures |
| `scripts/` | Key-free replay and export verifier, demo tracer, optional live Nexus helpers; see [`scripts/README.md`](../scripts/README.md) |
| `data/wvges/` | Public WVGES scans, references, previews, frozen protocol and recorded reviews |
| `tests/` | Pytest suite covering scoring, API, replay and the export verifier |
| `docs/` | Documentation index, detailed evidence, verification guide, product tour and sanitized captures |
| `web/review/` | Independent reviewer-study front end served at `/review/` |
| `web/challenge/` | Mobile-first Challenge front door, deep links and browser-native evidence cards |
| `deploy/` | Worker feedback endpoint (`worker.js`), D1 schema (`schema.sql`) and migrations (`migrations/`) |
| `web/how/` | Concise “How it works” technical narrative served at `/how/` |

## Integrity rules

- Deterministic metrics decide benchmark scores. Model output is advisory review evidence.
- Reference LAS files and embedded plot metadata are scoring materials, not extractor inputs.
- Synthetic degradations must stay labeled synthetic.
- Draft tasks must stay labeled draft until scan/depth registration is visually verified.
- Prior-art reuse must preserve licenses. In particular, do not copy pyLogDigitizer code unless the AGPL implications are intentional.

## Limits

- Absolute scoring needs a calibrated, paired reference. Three public gamma-ray windows on two wells cannot establish generalization.
- The registration is approximate — checked visually against the printed rules, not pixel-level ground truth.
- Inkwell does not claim speed or cost savings, and cannot score unpaired logs.
- The tracer is a demo subject, not the product; there is no leaderboard or production LAS export yet. The offline verifier checks exported evidence; it does not digitize logs.
- The export verifier checks internal consistency, digest matching and optional candidate source data. It does not verify the reference LAS or scan calibration and is not tamper-proof certification. Lag fields are recomputed only in `--verify-las` mode.

## Build process and AI assistance

This build-week project was developed with AI coding assistance, disclosed here.

- **Devin** assisted with the scoring code, scan calibration, web interface, tests, evaluation and documentation during the buildathon.
- **Nexus-connected Pi agent** (`pi`, provider Fireworks, Nexus Auto with `nexus auto --providers fireworks`) worked on the repository on 2026-12-19 across the committed history. One concrete contribution is the key-free exported-audit verifier `scripts/verify_export.py` and its pytest suite, including depth-lattice, derived-metric, comparison-summary and source-data (`--verify-las`) checks. It also contributed the static hosted experience (Challenge, Audit Lab, reviewer study, How it works), browser-native evidence cards and field report, before/after comparison, evidence receipts, the optional reviewer-feedback worker/D1 migrations, and later application stabilization and verification work. The contribution is visible in the repository history and tests; the verifier was not the only Nexus-connected coding work.
- The recorded Fireworks Nexus image calls are advisory runtime evidence, distinct from coding-agent usage. Runtime receipts alone are not evidence of coding-agent use, and the deterministic score is independent of all model responses.

## Design lineage

We adapted design patterns from earlier work: Tieout’s shared discrepancy record, SolderSight’s crop-level inspection and positive/negative controls, and Civicord’s source-linked evidence. The well-log implementation, calibrations and scan comparisons are specific to Inkwell. No code or private datasets from those projects were copied. The WVGES reference is used for scoring and post-score review, never as a tracer input.

## Prior art

[NeuraLog](https://www.neuralog.com/well-log-digitizing-software-neuralog/) already offers raster overlays and quality checks. [Hydrohistorian](https://hydrohistorian.com/static/data/releases/gw/digitizer-benchmark.md) already reports error, lag and coverage against paired LAS data. Inkwell puts two methods on the same public inputs, lets a reviewer inspect and upload a candidate against a fixed reference, and exports the evidence behind that comparison. It includes off-scale reference readings in the comparison and reports their count. Hydrohistorian excludes those readings from its errors, so the numbers are not directly comparable. The [WVGES files](https://downloads.wvgs.wvnet.edu/) are references, not guaranteed ground truth.

Inkwell is designed as evaluation/audit infrastructure, not as a claim that
semi-automatic digitization is new. Relevant prior art includes pyLogDigitizer,
LogDigitizer, Hydrohistorian, VeerNet/EarthScan, WellLogBench, NeuraLog,
NthDS/Nspect, and other commercial digitization tools.
