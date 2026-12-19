# Inkwell

**A digitized well log was 98.40% complete. Only 0.70% of requested readings were within tolerance.**

On a public West Virginia scan, a simple digitizer followed a grid line instead of the gamma-ray curve. Filtering the grid lowered coverage to 90.60% but delivered 88.31% of requested readings within ±12.5 GAPI. Those are two demo methods on one 500 ft window, not a vendor ranking. The tolerance is an example, not an industry standard.

The [USGS guide to log scanners](https://www.usgs.gov/programs/national-geological-and-geophysical-data-preservation-program/log-scanners) describes this failure: even good scans can lead an automatic tracer onto a grid line. The West Virginia Geological and Economic Survey [reported scanning over 2,000 paper logs in one FY2022 project](https://www.wvgs.wvnet.edu/www/news/annual_reports/ar2022_WVGES.pdf). That is context for the review problem, not a claim about how often errors occur.

Inkwell helps subsurface data teams decide which digitizer to trust before ordering a batch. Give both methods a scan from a well with a known digital reference. Compare the files, inspect the paper at a disputed depth and send the evidence back for review. A reference is required to score an output.

![Inkwell audit of well 4700100668 showing Scan baseline at 351 ft with 14 of 2,001 readings within tolerance versus Grid filtered with 1,767](docs/screenshots/scan-comparison.png)

*Well 4700100668: the scan-only baseline reports 98.40% coverage but delivers 0.70% of requested readings within ±12.5 GAPI; at 351 ft the candidate follows a printed grid line. Grid filtering delivers 88.31% while leaving 188 depths missing.*

![Printable digitization acceptance report summarizing delivered, missing and outside-tolerance counts plus a depth to inspect](docs/screenshots/acceptance-report.png)

*The printable acceptance report turns the audit into a return request: counts, the most flagged bands, a depth to inspect and the candidate digest.*

![Nexus visual second opinion at 1,884.5 ft showing the original and synthetic-mirror crops, both favoring the candidate](docs/screenshots/nexus-disagreement.png)

*Advisory second opinion at 1,884.5 ft: Nexus favors the candidate in both the original and synthetic-mirror crops. The model never changes the score.*

## Hosted experience

Three entry points share the same precomputed public evidence:

- **The Challenge:** <https://inkwell.persidian.com/> — a 15–60 second, mobile-first front door with three interactive challenges: [trace test](https://inkwell.persidian.com/challenge/trace/), [completeness trap](https://inkwell.persidian.com/challenge/coverage/) and [missing-data paradox](https://inkwell.persidian.com/challenge/gap/). Progress is stored locally; completing all three unlocks a downloadable, visual field report available from any challenge and resettable. The trace challenge is interactive on the scan itself (clickable markers positioned from the build-time crop geometry, magnifier lens, explicit mirror step, Human · Model · Reference comparison with full receipts and the other three recorded disagreements). Challenge 02 includes a draggable before/after comparison of the scan baseline and grid-filtered extraction over the same scan, with both focus markers and a depth crosshair visible independently of the divider and a fixed ±12.5 GAPI benchmark label. Challenge 03 is an act of discovery: inspect, flag an interval (or use Show me, recorded as guided), then reveal the missing count and footage. Sharing offers two modes — an unresolved *Challenge a colleague* card and a personalized *My result* card — with a live preview, data-driven cards including a visual gap strip and field-report mini visuals, 1200 × 630 / 1080 × 1350 / 1080 × 1920 formats, native share and copy-link fallbacks. The coverage challenge is explicitly a simulated supplier decision between Inkwell demo methods, not a commercial comparison.
- **The Audit Lab:** <https://inkwell.persidian.com/audit/> — the full audit bench as a static replay, with deep links such as `/audit/?well=668&depth=351&method=baseline` or `/audit/?well=1200&depth=1884.5&method=filtered` (use `method=filtered`). Evidence actions generate a local **evidence receipt** image and evidence-specific follow-up or supplier request (synthetic controls are labeled prominently as controls, uploaded candidates as local-only); **Copy finding link** builds a permalink only for replayable public candidates and is disabled for uploads and alignment-preview mode.
- **The Reviewer Study:** <https://inkwell.persidian.com/review/> — the [reviewer study protocol](REVIEW.md) workflow: randomized well and A/B assignment, one-click discrepancy flagging (cleared when the file decision changes), an honest abstention path, required evidence-sufficiency and prior-exposure questions with neutral unanswered defaults, comparison summary, and optional anonymous feedback (previewed from the exact payload before sending, no name or email, explicit quotation permission, idempotent per-submission IDs, 180-day retention, rate-limited, stored in Cloudflare D1 only if you press send). No answer or headline is shown before you begin.

A **How it works** page at <https://inkwell.persidian.com/how/> gives a short technical narrative for judges, linking the problem, a two-method comparison table, the product, the recorded Nexus receipts, the verifier source, the judge replay and the additional-window protocol.

The hosted site runs deterministic scoring during the build and serves frozen JSON; it makes no live model calls and accepts no uploads. The full FastAPI application remains in this repository for upload scoring and live runs. Rebuild and deploy with `uv run --frozen python scripts/build_static.py --out dist` and `wrangler deploy` (`wrangler.jsonc` binds `dist/`, `deploy/worker.js` and the D1 schema in `deploy/schema.sql`; migrations are documented in `deploy/migrations/README.md`).

## Try the Audit Lab in a minute

Open <https://inkwell.persidian.com/audit/> or the local app, then:

1. Select **4700100668**, then **Scan baseline**. At 351 ft, turn off the colored overlays. Notice where the orange candidate had followed a printed rule.
2. Select **Grid filtered**. Compare **Delivered** with **Coverage**. More returned numbers did not mean more usable readings.
3. Open **Acceptance report**. Check where to inspect first, then print or save the return request. **Export JSON** preserves the selected audit, the two demo methods' summaries, interval evidence, source hashes and any recorded reviews.
4. Keep **Grid filtered** and switch to **4700101200, 1,400–1,900 ft**. Scroll to the visual second opinion at 1,884.5 ft. Nexus favors the candidate even after the image is mirrored. Check the original paper and the reference before deciding what to do.

[Key-free judge replay](JUDGE.md) · [Four-minute walkthrough](DEMO.md) · [Reviewer study protocol](REVIEW.md)

## Quickstart

```bash
cd inkwell
uv sync --frozen --extra dev
uv run --frozen python scripts/check_review.py
uv run --frozen --extra dev pytest -q
uv run --frozen --extra dev ruff check src tests scripts
uv run --frozen uvicorn inkwell.app:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000. The app loads the **Scan baseline** — a deliberately
simple rightmost-ink tracer run against three calibrated scan windows — by
default. Pick a synthetic control or upload a candidate LAS (max 4 MiB; larger
uploads return 413). **Export JSON** downloads a self-describing audit: schema version,
sample-column labels, the active interval, and the full response with embedded
scan evidence, provenance and any attached Nexus receipt.

**Check an export offline.** The default verifier uses only the standard library
and never imports the app or calls a model:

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

### Repository layout

| Path | Contents |
| --- | --- |
| `src/inkwell/` | FastAPI app (`app.py`), scoring (`metrics.py`, `audit.py`), LAS I/O (`las.py`), task manifests (`tasks.py`), advisory review replay (`reviews.py`, `nexus.py`) |
| `web/static/` | Single-page audit UI and six candidate LAS fixtures |
| `scripts/` | Key-free replay and export verifier, demo tracer, optional live Nexus helpers; see [`scripts/README.md`](scripts/README.md) |
| `data/wvges/` | Public WVGES scans, references, previews, frozen protocol and recorded reviews |
| `tests/` | Pytest suite covering scoring, API, replay and the export verifier |
| `docs/screenshots/` | Sanitized captures of the running application used in this README |
| `web/review/` | Independent reviewer-study front end served at `/review/` |
| `web/challenge/` | Mobile-first Challenge front door, deep links and browser-native evidence cards |
| `deploy/` | Worker feedback endpoint (`worker.js`), D1 schema (`schema.sql`) and migrations (`migrations/`) |
| `web/how/` | Concise “How it works” technical narrative served at `/how/` |

## Measured evidence

**Which digitizer would you choose?** The highest coverage loses on both scans. In well 4700100668, look at 351 ft: the simple tracer follows a vertical grid line. Removing long rules rescues many readings but drops others. The right question is how many required depths came back usable under a stated tolerance.

| Well / depth (ft) | Scan-only method | Coverage | MAE (GAPI) | Delivered within ±12.5 GAPI |
| --- | --- | ---: | ---: | ---: |
| 4700101200 / 1400–1900 | Rightmost ink | 98.55% | 25.92 | 58.47% |
| 4700101200 / 1400–1900 | Grid filtered | 96.95% | 9.03 | 77.26% |
| 4700100668 / 100–600 | Rightmost ink | 98.40% | 184.72 | 0.70% |
| 4700100668 / 100–600 | Grid filtered | 90.60% | 4.09 | 88.31% |
| 4700101200 / 2000–2500 | Rightmost ink | 98.65% | 18.29 | 61.27% |
| 4700101200 / 2000–2500 | Grid filtered | 96.90% | 9.21 | 73.41% |

Delivered divides in-tolerance pairs by **all 2,001 reference positions** in each window. Missing readings count against it. MAE averages only paired readings. The tolerance is a diagnostic example, not an engineering standard. Both methods are deliberately simple demo subjects, not estimates of commercial digitizer performance.

On **4700100668**, the baseline returned 1,969 readings but only **14** were within tolerance. The filtered method returned 1,813 readings and **1,767** were within tolerance. It left 188 depths missing instead of 32. Ask for a review of those gaps rather than accepting a method on its average error alone. The direction also holds on **4700101200** (1,170 versus 1,546 within tolerance). These are counts of depth positions, not independent wells or a measurement of labor saved.

### Does the decision repeat?

For a separate 2,000–2,500 ft interval on the same 4700101200 scan, we froze the two LAS outputs before inspecting the reference overlay there. Filtering delivered 1,469 readings within tolerance instead of 1,226, but 62 were missing instead of 27. See the [protocol](data/wvges/check-protocol.md) and [frozen hashes](JUDGE.md#check-the-additional-interval). No Nexus review is attached to this interval.

### What should a reviewer inspect first?

With two of ten bands per file, ranking by missing plus out-of-tolerance readings exposed **756 of 3,030** paired discrepancies over 25 GAPI, versus **535** starting at the top of each file. Ranking by omissions alone exposed fewer large errors (619) but more missing readings (144 versus 101). The report calls out the most incomplete band separately. This [simulation](JUDGE.md#what-do-two-inspection-slots-buy) uses paired references, not human reviewers; it cannot establish time savings.

### Why coverage and MAE differ (4700101200, 1,400–1,900 ft)

| Candidate | Paired | Coverage | MAE | Notes |
| --- | --- | --- | --- | --- |
| Scan-only baseline (real tracer output) | 1,972 / 2,001 | 98.55 % | 25.92 GAPI | 29 missing readings plus 802 further readings beyond 12.5 GAPI; worst disagreement 183.52 GAPI at 1,639 ft |
| Synthetic `gap` | 1,901 / 2,001 | 95.00 % | 0 GAPI on paired samples | 25 ft missing in [1575, 1600) |
| Synthetic `shift` (+5 ft) | 1,981 / 2,001 | 99.00 % | 28.97 GAPI | Pearson r 0.749 → 1.000 after the recovered +5 ft lag |

The 12.5 GAPI interval threshold (5% of the printed 0–250 scale) is a diagnostic
flag for where to look first, not a safety or acceptance rule.

### Reproduce the baseline

```bash
mkdir -p artifacts
uv run --frozen python scripts/trace_demo.py > artifacts/reproduced.las
cmp artifacts/reproduced.las web/static/scan-only.las
uv run --frozen python scripts/trace_demo.py --well 4700100668 --filter-grid > artifacts/filtered-668.las
cmp artifacts/filtered-668.las web/static/grid-filtered-668.las
```

`trace_demo.py` reads only the scan TIFF; it never touches the reference LAS,
the metrics or the scoring module.

## What the audit measures

Scoring runs on the full reference depth lattice of three visually inspected,
approximately calibrated windows (API 4700101200, GR, 1,400–1,900 and 2,000–2,500 ft; API
4700100668, GR, 100–600 ft):

- **coverage** — share of the reference lattice where the candidate returns a value, so missing intervals cannot hide behind good averages;
- **paired MAE/RMSE** in engineering units (GAPI);
- **lag diagnostic** — best constant depth offset within ±5 ft, requiring at least 90% of the zero-lag paired samples; a recovered lag is a clue, not an automatic correction;
- **null handling** — readings are interpolated within contiguous runs only. Explicit nulls and depth jumps above 1.5 times the candidate's median step break a run.

Upload contract: `POST /api/audit` accepts a LAS body up to 4 MiB, requires a
`GR` curve in GAPI/API over `DEPT`/`DEPTH` in feet, and returns the metrics,
per-50-ft interval counts, aligned `[depth, reference, candidate]` samples, an
embedded scan crop and provenance. The `task_id` query parameter defaults to
`wvges-4700101200-gr`; use `?task_id=wvges-4700100668-gr` or
`?task_id=wvges-4700101200-gr-deep` for the other windows. `review_order`
indexes flagged entries in the depth-ordered `windows` array, starting at zero,
most flagged positions first, shallower first on ties.

## Advisory Nexus review

Select **Grid filtered** on 4700101200. At 1,884.5 ft, two traces are visible. The candidate reads 72.85 GAPI and the reference 252.80, just beyond the printed scale. Nexus favors the candidate in both views. Consistency alone cannot tell us which trace is gamma ray. The reviewer gets the crop, both readings and a reason to check; the model never changes the score.

For each of the four method/well pairs, we selected the largest absolute disagreement after scoring. Nexus saw a 600 × 300 crop and two marked alternatives with no indication of which was the reference. We repeated each request with a synthetic horizontal flip and redrawn labels. Nexus followed the same physical feature in all four pairs; three favored the reference, one the candidate. This is a position check on four selected disagreements, not an accuracy estimate or eight independent trials. The header reviews are also suggestions: one even lists DEPTHS as a curve.

The offline demo replays [recorded observations and receipts](data/wvges/reviews/README.md) from `auto` → `deepseek-v4p1-flash-1214-ultrafast`. Ten completed requests (two headers and eight crops) reported 9,086 tokens and $0.008049435 total in provider usage. A separate 1,200-token-limit attempt returned no answer and reported $0.00205077. These are recorded API usage values, not an invoice, total build spend or a savings claim. See the [reviews README](data/wvges/reviews/README.md) for replay commands, the synthetic-mirror protocol and the route-guard history.

## Data

Small paired WVGES files only:

| API | Scan | Reference LAS | Status |
| --- | --- | --- | --- |
| 4700100668 | `4700100668dgc1.tif` | `4700100668dlog_gdcti.las` | visually verified GR window 100–600 ft; dense grid |
| 4700101200 | `4700101200gdct.tif` | `4700101200dlog_gdc.las` | verified GR windows 1,400–1,900 and 2,000–2,500 ft |

Reproduction is permitted with acknowledgement to the West Virginia Geological
and Economic Survey. See [`data/wvges/README.md`](data/wvges/README.md) for the
source URLs, file manifest and usage rules. Do not use ROGII competition data in
this project.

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
- **Nexus-connected Pi agent** (`pi`, provider Fireworks, Nexus Auto with `nexus auto --providers fireworks`) worked on the repository on 2026-12-19. It built the key-free exported-audit verifier `scripts/verify_export.py` and its pytest suite, consolidated the documentation, and added the depth-lattice, derived-metric, comparison-summary and source-data (`--verify-las`) checks. The contribution is visible in the repository history and tests.
- The recorded Fireworks Nexus image calls are advisory runtime evidence, distinct from coding-agent usage. Runtime receipts alone are not evidence of coding-agent use, and the deterministic score is independent of all model responses.

## Design lineage

We adapted design patterns from earlier work: Tieout’s shared discrepancy record, SolderSight’s crop-level inspection and positive/negative controls, and Civicord’s source-linked evidence. The well-log implementation, calibrations and scan comparisons are specific to Inkwell. No code or private datasets from those projects were copied. The WVGES reference is used for scoring and post-score review, never as a tracer input.

## Prior art

[NeuraLog](https://www.neuralog.com/well-log-digitizing-software-neuralog/) already offers raster overlays and quality checks. [Hydrohistorian](https://hydrohistorian.com/static/data/releases/gw/digitizer-benchmark.md) already reports error, lag and coverage against paired LAS data. Inkwell puts two methods on the same public inputs, lets a reviewer inspect and upload a candidate against a fixed reference, and exports the evidence behind that comparison. It includes off-scale reference readings in the comparison and reports their count. Hydrohistorian excludes those readings from its errors, so the numbers are not directly comparable. The [WVGES files](https://downloads.wvgs.wvnet.edu/) are references, not guaranteed ground truth.

Inkwell is designed as evaluation/audit infrastructure, not as a claim that
semi-automatic digitization is new. Relevant prior art includes pyLogDigitizer,
LogDigitizer, Hydrohistorian, VeerNet/EarthScan, WellLogBench, NeuraLog,
NthDS/Nspect, and other commercial digitization tools.

## License

MIT. Scan and reference data remain courtesy of the West Virginia Geological and
Economic Survey, reproduced with acknowledgement.
