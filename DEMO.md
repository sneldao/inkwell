# Inkwell | The acceptance test for digitized well logs

**Overview**

Inkwell helps subsurface data teams catch gaps, depth shifts and wrong readings in digitized well logs by checking LAS files against a reference and the original scan.

[Project README](README.md) · [Documentation index](docs/README.md) · [Key-free judge replay](JUDGE.md) · [How it works](https://inkwell.persidian.com/how/)

Hosted: [The Challenge](https://inkwell.persidian.com/) · [Audit Lab](https://inkwell.persidian.com/audit/) · [Reviewer Study](https://inkwell.persidian.com/review/)

## The story in one sentence

A file can look almost complete and still be unusable. Inkwell proves that with
measurements, shows where the problem is on the scan, and exports evidence
another person can independently check. Nexus, the verifier and the synthetic
controls support that story; they are not the story.

## What a judge should be able to repeat

1. **Who it is for:** a subsurface-data team, petrophysicist or archive manager
   evaluating digitization before accepting a batch of scanned well logs.
2. **Real input and output:** a scanned log, a candidate LAS and a trusted
   reference LAS for a test window in; engineering-unit metrics, missing
   intervals, scan-linked discrepancies, an acceptance/return report and
   exportable evidence out.
3. **Why it is not another tracer:** Inkwell does not primarily claim to digitize
   better. It independently checks whether a digitized result is usable.
4. **How Nexus contributed:** advisory visual-review evidence in the product,
   and a concrete Nexus-connected coding contribution (with later stabilization
   work also disclosed in the repository).

## Four-minute live walkthrough

Use your own voice. Record one continuous take if the rules permit; aim for
3:45–3:55, not exactly 4:00. Credit the West Virginia Geological and Economic
Survey for the scans and reference logs.

### 0:00–0:25 | Cold open: the acceptance problem

Start directly in the local **Audit Lab**, not on a slide. Open the app:

```bash
uv run --frozen uvicorn inkwell.app:app --host 127.0.0.1 --port 8000
```

> “If you manage a legacy well-log archive, you may have thousands of paper logs
> but no usable LAS files. Before paying a digitizer to process the archive, you
> test them on a well where the answer is already known. This is what that test
> can reveal.”

Select **4700100668**, then upload `web/static/scan-only-668.las` through the
**Upload LAS** control so the scoring runs live. Wait for the audit to load.

> “This digitizer returned a value at 98.40% of the depths we asked for. Would
> you accept it? Only 14 of 2,001 requested readings were within tolerance.”

Point to **Delivered within ±12.5 GAPI: 0.70%** and **14 / 2,001**. That is the
hook.

### 0:25–1:15 | The reversal: coverage is not usability

Stay at **4700100668, 351 ft**. Show the scan baseline, the printed grid line,
and the reference versus candidate values (`17.11` versus `227.00` GAPI).

> “At 351 feet the tracer is following a printed grid line instead of the
> gamma-ray curve. The file looks almost complete, but almost none of it is
> usable.”

Select **Grid filtered**.

> “Filtering the grid returns fewer numbers — coverage falls to 90.60% — but now
> 1,767 of the same 2,001 requested positions are within tolerance. More output
> did not mean more usable measurement.”

Say once:

> “These are two deliberately simple demo methods, not a commercial vendor
> ranking.”

Move on. Do not over-explain the tracer.

### 1:15–2:00 | Make the evidence actionable

Choose the synthetic **gap** control and name it as synthetic:

> “Here is a synthetic control. On the readings that exist, average error is
> zero. But 100 readings are missing. Inkwell does not let a good average conceal
> that omission.”

Click the **250–300 ft** interval band and show 100 readings missing starting at
275 ft. Open **Acceptance report**.

> “This is the practical output: not merely a score, but a return request
> someone can act on.”

Point to the missing depths, the depth to inspect, the supplier wording and the
candidate digest/provenance. Close the report and switch back to **Grid
filtered**.

### 2:00–2:40 | Show the model boundary

Switch to **4700101200, 1,400–1,900 ft**, keep **Grid filtered** selected, and
scroll to the visual second opinion at **1,884.5 ft**.

> “Here the deterministic score says the candidate and reference disagree. Nexus
> is not allowed to change that score. It is used only as advisory visual
> review.”

Show the original and synthetic-mirror crops.

> “The model saw two unlabeled alternatives and followed the same physical
> feature even after the image was mirrored. In this case it favored the
> candidate rather than the reference. We preserve that disagreement instead of
> cherry-picking flattering model output.”

Open a receipt briefly. This is a restraint moment: the model is useful, but the
deterministic measurement remains authoritative.

### 2:40–3:40 | Nexus coding contribution and independent verification

Frame this as part of the trust story, not as an appendix.

> “Because the evidence leaves the application, we also needed a way for someone
> else to check it. One concrete Nexus-connected coding contribution I can show
> is the key-free export verifier.”

Be precise and do not imply this was the only assistance:

> “A Pi coding agent connected through Nexus Auto implemented this verifier and
> its tests. Nexus also assisted with later application stabilization and
> hosted-experience work, which is disclosed in the repository.”

Show `scripts/verify_export.py` and its tests or the disclosure in
`docs/project.md`. Click **Export JSON** on the current audit. The browser saves
a name like `inkwell-audit-wvges-4700101200-gr-grid-filtered.json`; rename it to
`REPORT.json` or substitute the filename in the commands. In a terminal with
large type, run:

```bash
uv run --frozen python scripts/verify_export.py REPORT.json \
  --las web/static/grid-filtered.las --verify-las
```

Point to the PASS lines: depth lattice, recomputed delivered/missing/outside
counts, candidate digest, and all exported candidate readings matching the LAS.

> “A Pi coding agent connected through Nexus Auto implemented this verifier and
> its tests. It checks the exported depth lattice, recomputes the delivered,
> missing and outside counts, compares the candidate digest and can validate
> every exported reading against the LAS file. It does not call a model.”

Then show tampering fails:

```bash
python3 -c "import json; d=json.load(open('REPORT.json')); row=next(r for r in d['response']['samples'] if r[2] is not None); row[2] += 0.5; json.dump(d, open('REPORT-tampered.json','w'))"
uv run --frozen python scripts/verify_export.py REPORT-tampered.json \
  --las web/static/grid-filtered.las --verify-las
```

> “The untouched export passes. If I alter one exported reading, verification
> fails.”

### 3:40–4:00 | Mandatory closing

Say the organizer-required sentence, using your own genuine experience:

> “My favorite feature about Fireworks Nexus is…”

A safe formulation, only if it matches your experience:

> “My favorite feature about Fireworks Nexus is that I could connect a coding
> agent through Nexus Auto and keep the model choice explicit. In this build,
> that produced a verifier judges can run without a key — while Inkwell’s
> deterministic score remained independent of every model response.”

Then close with the product takeaway:

> “Before you digitize the next thousand logs, make your digitizer show its work
> on one you already know.”

## Recording preparation

1. **Use the local app for the live upload/scoring chain** — LAS file in → live
   deterministic scoring → scan-linked evidence → acceptance report/export →
   independent verifier result. Mention the hosted public version briefly if
   useful; do not tour the Challenge unless there are spare seconds.
2. **Prepare exact states in tabs or bookmarks:**
   - 4700100668 / Scan baseline / 351 ft;
   - 4700100668 / Grid filtered;
   - 4700100668 / synthetic gap / 250–300 ft band;
   - 4700101200 / Grid filtered / 1,884.5 ft.
3. Increase browser zoom so figures are legible in compressed video. Use a clean
   browser window with no bookmarks bar, notifications or account menus.
4. Prepare the terminal with a large font and the verifier command ready. Keep
   `REPORT.json` in the working directory before recording the tamper step if
   you want to avoid fumbling with downloads.
5. **Never show** Nexus Account ID, email, billing details, API keys or private
   usage screenshots in the public video. Those belong only in the private
   submission form.
6. Record several complete takes and choose one. Avoid editing or splicing
   unless the rules clearly permit it; a continuous take is safest.
7. Target **3:45–3:55**, leaving buffer for mouse movement and page loading.
8. Run the claims and limits below once before recording so you do not overstate
   the result.

## What to cut or compress

The video is a decision narrative, not documentation. Compress or omit:

- detailed sharing-card formats and challenge progression;
- exact reviewer-study mechanics;
- token counts and cost figures;
- long explanations of the exploratory tolerance slider;
- multiple deep-link examples;
- the full architecture.

## Claims and limits

- The gap test narrows 500 ft to one flagged 50 ft band. That is 10% of the
  footage for the first inspection, not a measured 90% time saving.
- Three windows on two public wells need calibrated references. The additional
  interval was frozen before reference inspection; it is not an independent
  well.
- The [two-band check](JUDGE.md) measures discrepancies in view, not time saved.
  Use the [reviewer study](REVIEW.md) before making workflow claims.
- The export verifier checks internal consistency, digest matching and optional
  candidate source data; it does not verify the reference LAS or scan
  calibration and is not tamper-proof certification.
- Both demo methods were built by Inkwell; they are not commercial vendor
  outputs. Synthetic controls are labeled synthetic. No measured labor savings
  or archive-wide accuracy is claimed.
- The hosted site replays precomputed public examples; the local app above is
  what demonstrates live scoring.
