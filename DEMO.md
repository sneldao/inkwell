# Inkwell | The acceptance test for digitized well logs

**Overview**

Inkwell helps subsurface data teams catch gaps, depth shifts and wrong readings in digitized well logs by checking LAS files against a reference and the original scan.

[Project README](README.md) · [Key-free judge replay](JUDGE.md) · [Reviewer pilot protocol](REVIEW.md)

Hosted: [The Challenge](https://inkwell.persidian.com/) · [Audit Lab](https://inkwell.persidian.com/audit/) · [Reviewer Study](https://inkwell.persidian.com/review/)

## Four-minute live walkthrough

Use your own voice. Start on **4700100668 → Scan baseline**, with the cursor at 351 ft. Hide terminals, private account pages and credentials. Credit the West Virginia Geological and Economic Survey for the scans and reference logs.

**0:00-0:35 | Would you accept this file?** “A digitizer returned readings at 98.40% of the depths we asked for. How many were close to the reference? Less than one percent.” Point to 0.70% delivered: 14 of 2,001 positions. Explain that the USGS warns about this exact failure, even on a good scan. Hide the overlays and show the grid line. This is a real output from a deliberately simple tracer, not a planted error.

**0:35-1:10 | Make the decision.** “Before paying to digitize a batch of paper logs, test the methods on a well you already know.” Select **Grid filtered**. Coverage falls to 90.60%, yet 88.31% of all requested depths are now within the example ±12.5 GAPI tolerance. “That’s 1,767 readings close to the reference, but 188 depths are blank. I’d ask for those gaps back before approving a batch.” Neither demo method represents a commercial product.

**1:10-2:00 | Try to fool the audit.** Choose **gap** and name it as a synthetic control. Zero mean absolute error on surviving readings, but 25 ft missing. Download the LAS and upload it again on the same well. Click the **250–300 ft** interval band and show 100 readings missing starting at 275 ft. Switch back to **Grid filtered**.

**2:00-2:55 | Catch the reviewer disagreeing.** Keep **Grid filtered** selected and switch to 4700101200. At 1,884.5 ft the reference is just beyond the printed scale. Scroll to the original crop and synthetic mirror. Nexus chose A, then B: the same visible trace both times, but not the GR reference. Open a receipt. The model saw two alternatives without their identities. “A consistent answer still needs checking. We keep the disagreement, not just the flattering examples.”

**2:55-3:30 | Show the build.** “This build used a Pi coding agent connected through Nexus Auto (`nexus auto --providers fireworks`). It built the key-free verifier `scripts/verify_export.py` and its tests.” Show the script or its diff. Click **Export JSON** and run `uv run --frozen python scripts/verify_export.py REPORT.json --las web/static/grid-filtered.las --verify-las` on the downloaded file: point to the depth lattice, recomputed delivered/missing/outside counts, candidate digest and the line showing all 2,001 exported candidate readings match the LAS. Edit one sample depth in a copy of the JSON and run again to show the nonzero FAIL. “The scoring formula is unchanged, and the verifier never calls a model.”

**3:30-4:00 | The handoff.** Open **Acceptance report** for that file. Show what goes back to the supplier: a depth to check, a request for missing readings and the file digest. Close it; **Export JSON** gives the same self-describing evidence the verifier just checked. “My favorite feature about Fireworks Nexus is…” Finish with a real example from your coding session. Close: “Before you digitize the next thousand logs, make your digitizer show its work on one you already know.”

## Claims and limits

- The gap test narrows 500 ft to one flagged 50 ft band. That is 10% of the footage for the first inspection, not a measured 90% time saving.
- Three windows on two public wells need calibrated references. The additional interval was frozen before reference inspection; it is not an independent well.
- The [two-band check](JUDGE.md) measures discrepancies in view, not time saved. Use the [reviewer pilot](REVIEW.md) before making workflow claims.
- The export verifier checks internal consistency, digest matching and optional candidate source data; it does not verify the reference LAS or scan calibration.
