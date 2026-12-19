# Inkwell — agent guide

## Direction

Inkwell is **the audit bench for scanned well-log digitization**. It scores raster-to-LAS digitization in curve space, shows visual evidence against the source scan, and uses Fireworks Nexus for semantic review and cost/model receipts.

Do not turn the project into a full automatic tracer as the main promise. A small deterministic tracer is only a demo subject/baseline.

## Integrity rules

- Deterministic metrics are the score. Nexus/VLM output is advisory metadata or triage.
- Reference LAS files and embedded NeuraLog plot definitions are hidden scoring materials, never extractor inputs.
- Any synthetic degradation or synthetic candidate curve must be labeled synthetic.
- Draft benchmark tasks are not verified until the scan/depth alignment has been inspected visually.
- Do not use ROGII competition data.
- Do not copy pyLogDigitizer code; it is AGPLv3. Citation or clean-room inspiration is fine.
- WVGES sample use must carry acknowledgement to the West Virginia Geological and Economic Survey.
- Never log or commit `FIREWORKS_API_KEY` or Nexus credentials.

## Commands

```bash
uv sync --frozen --extra dev
uv run --frozen python scripts/check_review.py
uv run --frozen python scripts/verify_export.py REPORT.json --las CANDIDATE.las --verify-las
uv run --frozen python scripts/build_static.py --out dist
uv run --frozen --extra dev pytest -q
uv run --frozen --extra dev ruff check src tests scripts
uv run --frozen uvicorn inkwell.app:app --host 127.0.0.1 --port 8000
```

## Docs map

- `README.md` — concise project overview, quickstart and documentation entry point
- `docs/README.md` — organized documentation index
- `docs/evidence.md` — measured evidence, scoring methodology, advisory-review evidence and data provenance
- `docs/verification.md` — offline verification and reproduction commands
- `docs/product-tour.md` — hosted-product detail and evidence captures
- `docs/project.md` — repository structure, integrity rules, limits, disclosure and prior art
- `JUDGE.md` — key-free judge replay and additional-window check
- `DEMO.md` — four-minute live walkthrough
- `REVIEW.md` — reviewer study protocol (hosted study + matched-task protocol; no participant results yet)
- `data/wvges/README.md` — data manifest and usage rules
- `data/wvges/reviews/README.md` — recorded advisory reviews and replay commands
- `data/wvges/check-protocol.md` — frozen protocol; do not edit

## Disk constraints

This Mac is disk constrained. Keep sample data targeted. Do not download bulk WVGES/KGS/RRC/USGS archives without explicit user approval. The initial WVGES sample set is about 8.6MB.

## Current verified state

- Three visually checked, approximately calibrated public GR windows: 4700101200 (1,400–1,900 and 2,000–2,500 ft) and 4700100668 (100–600 ft). No independent holdout well. See `JUDGE.md` for the key-free replay and the frozen additional-window protocol.
- Two scan-only demo methods and six synthetic controls. The UI and exported report share the scoring evidence. Nexus header and original/mirrored advisory reviews replay offline.
- 2026-12-19: 87 Python tests passed (1 Node worker test skipped in Python-only sandbox) and 6 Node worker contract tests passed separately (Node >= 22.5 with node:sqlite), including the key-free exported-audit verifier (`scripts/verify_export.py`), the static build (`scripts/build_static.py`) and the hosted challenge/review data checks. Actual browser-downloaded exports (real candidate, synthetic gap, uploaded LAS) were verified against their LAS files on Daytona; altered evidence failed. Desktop and mobile checks also ran remotely. The hosted deployment is recorded below; no permanent production guarantee is implied.
- Hosted static experience (precomputed public WVGES examples; no uploads or live model calls) deployed to Cloudflare Workers static assets: The Challenge at https://inkwell.persidian.com/ (also `/challenge/trace|coverage|gap/`), Audit Lab at https://inkwell.persidian.com/audit/ with deep links, and the reviewer study at https://inkwell.persidian.com/review/. Optional anonymous feedback is stored in D1 via `deploy/worker.js` (`deploy/schema.sql`, binding `FEEDBACK_DB` in `wrangler.jsonc`) with 180-day scheduled retention, rate limits and idempotent duplicate checks. The Challenge stores progression locally and generates browser-native evidence cards, a before/after extraction comparison and an independent visual field report; the Audit Lab supports deep links, a before/after comparison, a Copy finding link action and evidence receipts. The recorded visual prompt is frozen in `data/wvges/reviews/prompt.txt`; D1 migrations live in `deploy/migrations/`.

## Operating constraints

Keep heavy processing, dependency installs, tests and browser automation off the constrained Mac. Use an isolated, short-lived remote sandbox via Daytona CLI. Transfer only explicit project files, public fixtures and curated receipts, never the working directory wholesale, credentials or private strategy notes. Do not start a local browser or server. Prefer frozen dependency resolution. Use the commands above in the remote workspace.

## Fireworks Nexus harness handoff

The user prefers subsequent development in a Nexus-connected coding harness. Record actual contributions and verification. Runtime receipts alone are not evidence of coding-agent use. Keep the deterministic score independent of all model responses.

Use `nexus auto --providers fireworks` for open-weight-only posture. If a runtime response reports a closed served model despite that setting, stop and surface the discrepancy rather than silently continuing.

## Dependency hygiene

`uv.lock` was initially resolved with `uv lock --exclude-newer 2026-12-08` to avoid brand-new package releases. Reuse that cutoff when intentionally refreshing dependencies during the hackathon.
