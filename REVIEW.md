# Reviewer study: can someone act on the report?

**Protocol only. No participant results have been collected.** This checks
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
  candidate value and status automatically, replacing manual numeric entry.
  The reviewer chooses a file, flags one discrepancy, may add an optional
  explanation, and finishes.
- The result view scores the choice and the flagged discrepancy, shows the
  actual missing count for the chosen file, and offers CSV download/copy in the
  field order below.
- **Optional anonymous feedback:** a preview dialog lets the reviewer confirm
  what will be sent and grant explicit quotation permission. No name or email
  is collected. Responses post to `/api/review-feedback` and are stored in
  Cloudflare D1 (`deploy/worker.js`, `deploy/schema.sql`) only if the reviewer
  presses send. Without sending, the response stays in the browser.

Hosted responses are self-directed and do not replace the matched-task,
condition-controlled protocol below. Hosted records keep the same CSV fields;
`missing_count` is auto-filled from the scoring data and `quote_permission` is
stored separately in D1.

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
   LAS files in either condition. Use the files listed in [the README](README.md)
   and `web/static/scan-only{,-668}.las`, `web/static/grid-filtered{,-668}.las`.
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

The hosted study records the same fields (`condition=hosted-inkwell`,
`order=A=candidate_2,B=candidate_1` or similar) plus the quote-permission flag
in D1.

## Score after the session

On 668 the filtered file has 1,767 within tolerance and 188 missing; on
1200 (1,400–1,900 ft) it has 1,546 within tolerance and 61 missing. Check
the cited position against the chosen file's original-depth JSON samples:
candidate null or absolute error greater than 12.5 GAPI, with reported
values matching to the displayed precision. Count wrong choices, incorrect
missing counts and unsupported examples separately. Show individual times,
non-completions and assistance by condition; do not extrapolate to labor
savings or archive-wide accuracy. Scans and references courtesy of the
West Virginia Geological and Economic Survey.
