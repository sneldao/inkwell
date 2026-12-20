# Product tour

This page explains what someone can actually do in the hosted product. For the concise overview, start with the [README](../README.md); for all documentation, see the [documentation index](README.md).

## The Challenge — the 15–60 second front door

Open <https://inkwell.persidian.com/>. Three short challenges use the same public evidence:

| Challenge | What the visitor learns |
| --- | --- |
| [Trace test](https://inkwell.persidian.com/challenge/trace/) | A plausible visual choice can still disagree with the reference. The scan itself is interactive, with clickable markers, a magnifier, an explicit mirror step and Human · Model · Reference receipts. |
| [Completeness trap](https://inkwell.persidian.com/challenge/coverage/) | Higher coverage does not necessarily mean more usable readings. A draggable before/after comparison shows the scan baseline and grid-filtered extraction over the same scan, with independent focus markers, a depth crosshair and a fixed ±12.5 GAPI benchmark label. |
| [Missing-data paradox](https://inkwell.persidian.com/challenge/gap/) | Perfect average agreement on surviving readings can conceal an omitted interval. The visitor inspects the scan, flags an interval or uses the recorded guided path, then reveals the missing count and footage. |

Progress is stored locally. Completing all three unlocks a downloadable visual field report. Sharing supports an unresolved *Challenge a colleague* card and a personalized *My result* card in landscape, portrait and story formats, with native share and copy-link fallbacks. The coverage challenge is explicitly a simulated supplier decision between Inkwell demo methods, not a commercial comparison.

## Audit Lab — the evidence bench

Open <https://inkwell.persidian.com/audit/>. The Audit Lab is the full audit bench as a static replay:

- Deep links preserve the exact finding, such as `/audit/?well=668&depth=351&method=baseline` or `/audit/?well=1200&depth=1884.5&method=filtered`.
- Evidence actions generate a local receipt image and evidence-specific follow-up or supplier request.
- Synthetic controls are prominently labeled as controls; uploaded candidates are labeled local-only.
- **Copy finding link** is available only for replayable public candidates. It is disabled for uploads and alignment-preview mode.

## Reviewer Study — independent practitioner feedback

Open <https://inkwell.persidian.com/review/>. The hosted study implements the [reviewer protocol](../REVIEW.md):

- Randomized well and A/B assignment, with neutral candidate downloads.
- Scan viewer with A/B/reference overlays, depth slider and engineering-unit readout.
- A guided three-step workspace (choose a file, flag one reading, two quick questions) with selected-file highlighting, a pinned flagged-reading card with Clear/Change, and a prominent comparison-table callout.
- One-click discrepancy flagging; changing the file decision clears the flag so evidence cannot be attributed to the wrong file.
- An honest abstention path, required evidence-sufficiency and prior-exposure questions, a comparison summary, and optional context collapsed by default.
- Mobile sticky Flag/Finish actions and larger tap targets.
- The result screen explains what the public example shows, offers a downloadable/copyable public evidence note and supplier request (no personal response data), and asks an optional post-result coverage-judgment question.
- Optional anonymous feedback previewed from the exact payload before sending. No name or email is collected; quotation permission is explicit; submissions are idempotent, rate-limited and retained in Cloudflare D1 for up to 180 days.

No answer or headline is shown before the review begins.

## How it works

<https://inkwell.persidian.com/how/> is the short technical narrative for judges. It links the problem, the two-method comparison, the product, recorded Nexus receipts, verifier source, judge replay and additional-window protocol.

## Try the Audit Lab in a minute

1. Select **4700100668**, then **Scan baseline**. At 351 ft, turn off the colored overlays. Notice where the orange candidate followed a printed rule.
2. Select **Grid filtered**. Compare **Delivered** with **Coverage**. More returned numbers did not mean more usable readings.
3. Open **Acceptance report**. Check where to inspect first, then print or save the return request. **Export JSON** preserves the selected audit, method summaries, interval evidence, source hashes and recorded reviews.
4. Keep **Grid filtered** and switch to **4700101200, 1,400–1,900 ft**. Scroll to the visual second opinion at 1,884.5 ft. Nexus favors the candidate even after the image is mirrored. Check the original paper and the reference before deciding what to do.

## Evidence captures

![The Inkwell Challenge trace test at 1,884.5 ft with two marked traces](screenshots/challenge-trace.png)

*The hosted Challenge makes the real scan the interface and keeps both markers and evidence layers inspectable.*

![Before/after comparison at 351 ft showing Scan baseline and Grid filtered readings against the same scan](screenshots/before-after.png)

*Audit Lab before/after comparison at 351 ft: both focus markers and the reference remain visible while the divider clips the surrounding paths.*

![Printable digitization acceptance report summarizing delivered, missing and outside-tolerance counts plus a depth to inspect](screenshots/acceptance-report.png)

*The printable acceptance report turns the audit into a return request: counts, the most flagged bands, a depth to inspect and the candidate digest.*

![Nexus visual second opinion at 1,884.5 ft showing the original and synthetic-mirror crops, both favoring the candidate](screenshots/nexus-disagreement.png)

*Advisory second opinion at 1,884.5 ft: Nexus favors the candidate in both the original and synthetic-mirror crops. The model never changes the score.*

## Deployment model

The hosted site runs deterministic scoring during the build and serves frozen JSON; it makes no live model calls and accepts no file uploads. The full FastAPI application remains in this repository for upload scoring and live runs.

Rebuild and deploy with:

```bash
uv run --frozen python scripts/build_static.py --out dist
wrangler deploy
```

`wrangler.jsonc` binds `dist/`, `deploy/worker.js` and the D1 schema in `deploy/schema.sql`; migrations are documented in [deploy/migrations/README.md](../deploy/migrations/README.md).

## Next steps

- [Key-free judge replay](../JUDGE.md)
- [Four-minute walkthrough](../DEMO.md)
- [Reviewer study protocol](../REVIEW.md)
- [Verify and reproduce](verification.md)
