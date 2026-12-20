# Reviewer study: can someone act on the report?

**Protocol only. No participant results have been collected; practitioner
recruitment through open geoscience communities is in progress.** This checks
whether a reviewer can reach a defensible decision, not whether they like
the UI. Do not show participants the README, answer key or demo beforehand.

## Hosted reviewer study

A self-directed version runs at <https://inkwell.persidian.com/review/>:

- Randomly assigns one of the two original windows and random A/B labels for the
  two candidate files. Candidate LAS downloads are neutral copies (identical
  values, method names stripped); the reference LAS and scan TIFF are also
  available to download.
- Provides a scan viewer with A/B/reference overlays, a depth slider and a
  readout of reference, candidate A, candidate B and tolerance status.
- A **Flag this reading** action captures the current depth, reference value,
  candidate value and status automatically. Changing the file decision clears
  the flag so evidence cannot be attributed to the wrong file. Selecting
  **Uncertain** is a supported abstention: the reviewer can finish without
  flagging a fabricated measurement.
- Both the prior-exposure question (asked after the example is assigned) and
  the evidence-sufficiency question have an explicit unanswered default and
  require a response; an API submission that omits them stores `null`, never a
  favorable default. The evidence-sufficiency question asks whether the
  evidence would be sufficient to request a correction from a supplier, with a
  free-text field for missing context.
- The result view scores the choice and flagged discrepancy, shows the actual
  missing count for the chosen file, explains what the public example shows, and
  offers a public evidence note (download/copy, no personal response data) plus a
  public-example supplier request. It also asks an optional post-result question:
  whether the reviewer would treat high coverage alone as sufficient evidence.
  The missing count is marked as **derived** from the reference, not a
  reviewer-supplied answer. Decision time, flag, answers and assistance selection
  are captured at submission before asynchronous work, and overlapping submissions
  are blocked.
  Hosted records use `record_type=hosted-walkthrough`; `completed` is true only
  when elapsed time is within the five-minute protocol limit.
- **Optional anonymous feedback:** a preview dialog is generated from the exact
  final submission object (including submission ID, reviewer ID, condition,
  completion flag, derived-field marker and quotation permission) before
  sending. No name or email is collected. Responses post to
  `/api/review-feedback` and are stored in Cloudflare D1 (`deploy/worker.js`,
  `deploy/schema.sql`) only if the reviewer presses send. Without sending, the
  response stays in the browser.
- **Safeguards:** submissions are idempotent by per-submission `submission_id`, derived from the
  exact payload signature (a retry with the same payload reuses its ID; changed
  consent or feedback produces a new signature, a new ID and an explicit new row), responses are retained for up to 180 days (daily scheduled
  deletion), and rate limits apply (3 per reviewer ID per 10 minutes and 60
  globally per minute).

Hosted responses are self-directed walkthroughs and do not replace the
matched-task, condition-controlled protocol below. The hosted CSV keeps the
core protocol fields and adds hosted-only fields:

```csv
submission_id,attempt_id,reviewer_id,role,order,well,condition,elapsed_seconds,completed,choice,missing_count,missing_count_derived,depth_ft,reference_gapi,candidate_gapi,assistance,reason,record_type,prior_exposure,evidence_sufficiency,evidence_missing,coverage_judgment
```

## Give the reviewer this task

> These are two digitizations of one paper log. You also have the reference
> for this well. Use ±12.5 GAPI as an example tolerance. Which file returns
> more readings within tolerance across all requested depths? What is still
> missing in that file? Name one specific depth and both values you would
> send back for investigation, or identify a missing depth. Do not approve a
> batch automatically.

## Facilitator procedure

1. Use the two original windows. Provide the same public scan, reference LAS,
   0.25 ft sample spacing, printed scale, extent, calibration and two candidate
   LAS files in either condition. Use the public windows described in
   [the evidence guide](docs/evidence.md) and `web/static/scan-only{,-668}.las`,
   `web/static/grid-filtered{,-668}.las`.
   The `-668` suffix is for the shallow well. Distinguish the files, but do not
   tell the reviewer which is expected to perform better.
2. In the usual-workflow condition, let reviewers use their normal LAS and
   image tools. In the Inkwell condition, open the corresponding well and
   allow use of the report. Make the same instructions and data available
   before starting the clock. Record setup or access barriers separately.
3. Alternate assignments across reviewers: usual/668 then Inkwell/1200;
   Inkwell/668 then usual/1200; usual/1200 then Inkwell/668; Inkwell/1200
   then usual/668. Do not give feedback between tasks. A lone walkthrough
   is usability feedback only; well difficulty and order are confounded.
4. Start at task reveal and stop at the returned decision, or after five
   minutes. Mark unfinished tasks as incomplete. Do not treat a timeout
   as a successful five-minute decision. Record assistance, including any
   case where the facilitator had to explain a term or find a control.

Use anonymous IDs only. Keep working notes private and obtain consent
before quoting feedback. Suggested fields:

```csv
reviewer_id,role,order,well,condition,elapsed_seconds,completed,choice,missing_count,depth_ft,reference_gapi,candidate_gapi,assistance,reason
```

The hosted study records the extended fields above (`condition=hosted-inkwell`,
`order=A=candidate_2,B=candidate_1` or similar) plus the quote-permission flag
in D1.

## Score after the session

On 668 the filtered file has 1,767 within tolerance and 188 missing; on
1200 (1,400–1,900 ft) it has 1,546 within tolerance and 61 missing. Check
the cited position against the chosen file's original-depth JSON samples:
candidate null or absolute error greater than 12.5 GAPI, with reported
values matching to the displayed precision. In the controlled protocol, count
wrong choices, incorrect missing counts and unsupported examples separately;
in the hosted walkthrough the missing count is derived and is not evidence that
the participant identified the total. Show individual times, non-completions
and assistance by condition; do not extrapolate to labor savings or
archive-wide accuracy. Scans and references courtesy of the
West Virginia Geological and Economic Survey.
