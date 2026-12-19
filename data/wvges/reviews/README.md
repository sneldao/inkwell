# Recorded advisory reviews

Scans courtesy of the West Virginia Geological and Economic Survey. Recorded 2026-12-19.

Ten JSON files (with matching PNG crops) are model outputs on public WVGES inputs:

- Two header reviews: `nexus-header.json`, `nexus-header-668.json`, paired with
  the top-of-log previews in `../previews/`.
- Eight region reviews: four method/well pairs × original (`-review`) and
  synthetic horizontal flip (`-mirror`).

Each region review records the task, source hashes, candidate SHA-256, disputed
depth, reference marker, image SHA-256, parsed observation and Nexus receipt.
The `-mirror` crops are synthetic horizontal flips with markers redrawn. The
original and mirrored passes ask the same question, not independent trials. No
scores are derived from the responses; deterministic metrics decide the score.

## Replay offline

`uv run --frozen python scripts/check_review.py` replays these files without a
key, checking the expected counts, attached reviews and mirror support. It exits
nonzero on any mismatch.

To reproduce an annotated crop from an exported real-method JSON report without
inference:

```bash
uv run --frozen python scripts/review_region.py REPORT.json artifacts/inspect.png
```

Use a new output path; add `--mirror` for the synthetic control. Only `--live`
sends the marked image for a metered review and requires `FIREWORKS_API_KEY`.

## Optional live header review

The demo runs fully offline. Advisory review is a separate, deliberate step — no
call is made automatically or on page load. Each invocation is one metered
request and may cost a small amount on your Nexus plan:

```bash
mkdir -p artifacts
uv run --frozen --env-file .env python scripts/nexus_vision_spike.py \
  data/wvges/previews/4700101200gdct.top.png > artifacts/nexus-header.json
```

`.env` is a gitignored, owner-only file holding `FIREWORKS_API_KEY`; never commit
it. The SDK sends `x-nexus-providers: fireworks` and rejects any served model ID
outside an explicit open-weight allowlist before parsing the answer.

## Recorded usage and route history

Ten completed requests (two headers and eight crops) reported 9,086 tokens and
$0.008049435 total in provider usage. A separate 1,200-token-limit attempt
returned no answer and reported $0.00205077. These are recorded API usage
values, not an invoice, total build spend or a savings claim.

`auto` routed to `deepseek-v4p1-flash-1214-ultrafast`. The first probe was
rejected by the initial route guard, which expected a full catalog path
(`Unverified Nexus route: 'deepseek-v4p1-flash-1214-ultrafast'. Stop and inspect
the served model.`); the guard is now an explicit ID allowlist. That failure had
no preserved usage data, and no successful semantic review is asserted from it.
