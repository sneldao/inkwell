# Evidence and methodology

This page contains the detailed measurements behind the concise README claims. The examples compare two deliberately simple demo methods on public WVGES windows; they are not a vendor ranking or an estimate of commercial digitizer performance. The West Virginia Geological and Economic Survey [reported scanning over 2,000 paper logs in one FY2022 project](https://www.wvgs.wvnet.edu/www/news/annual_reports/ar2022_WVGES.pdf); that is context for the review problem, not a claim about how often errors occur.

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

## Does the decision repeat?

For a separate 2,000–2,500 ft interval on the same 4700101200 scan, we froze the two LAS outputs before inspecting the reference overlay there. Filtering delivered 1,469 readings within tolerance instead of 1,226, but 62 were missing instead of 27. See the [protocol](../data/wvges/check-protocol.md) and [frozen hashes](../JUDGE.md#check-the-additional-interval). No Nexus review is attached to this interval.

## What should a reviewer inspect first?

With two of ten bands per file, ranking by missing plus out-of-tolerance readings exposed **756 of 3,030** paired discrepancies over 25 GAPI, versus **535** starting at the top of each file. Ranking by omissions alone exposed fewer large errors (619) but more missing readings (144 versus 101). The report calls out the most incomplete band separately. This [simulation](../JUDGE.md#what-do-two-inspection-slots-buy) uses paired references, not human reviewers; it cannot establish time savings.

## Why coverage and MAE differ (4700101200, 1,400–1,900 ft)

| Candidate | Paired | Coverage | MAE | Notes |
| --- | --- | --- | --- | --- |
| Scan-only baseline (real tracer output) | 1,972 / 2,001 | 98.55 % | 25.92 GAPI | 29 missing readings plus 802 further readings beyond 12.5 GAPI; worst disagreement 183.52 GAPI at 1,639 ft |
| Synthetic `gap` | 1,901 / 2,001 | 95.00 % | 0 GAPI on paired samples | 25 ft missing in [1575, 1600) |
| Synthetic `shift` (+5 ft) | 1,981 / 2,001 | 99.00 % | 28.97 GAPI | Pearson r 0.749 → 1.000 after the recovered +5 ft lag |

The 12.5 GAPI interval threshold (5% of the printed 0–250 scale) is a diagnostic
flag for where to look first, not a safety or acceptance rule.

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

The offline demo replays [recorded observations and receipts](../data/wvges/reviews/README.md) from `auto` → `deepseek-v4p1-flash-1214-ultrafast`. Ten completed requests (two headers and eight crops) reported 9,086 tokens and $0.008049435 total in provider usage. A separate 1,200-token-limit attempt returned no answer and reported $0.00205077. These are recorded API usage values, not an invoice, total build spend or a savings claim. See the [reviews README](../data/wvges/reviews/README.md) for replay commands, the synthetic-mirror protocol and the route-guard history.

## Data

Small paired WVGES files only:

| API | Scan | Reference LAS | Status |
| --- | --- | --- | --- |
| 4700100668 | `4700100668dgc1.tif` | `4700100668dlog_gdcti.las` | visually verified GR window 100–600 ft; dense grid |
| 4700101200 | `4700101200gdct.tif` | `4700101200dlog_gdc.las` | verified GR windows 1,400–1,900 and 2,000–2,500 ft |

Reproduction is permitted with acknowledgement to the West Virginia Geological
and Economic Survey. See [`data/wvges/README.md`](../data/wvges/README.md) for the
source URLs, file manifest and usage rules. Do not use ROGII competition data in
this project.
