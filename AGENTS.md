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
uv sync --extra dev
uv run pytest
uv run ruff check src tests scripts
uv run uvicorn inkwell.app:app --reload --port 8000
```

## Disk constraints

This Mac is disk constrained. Keep sample data targeted. Do not download bulk WVGES/KGS/RRC/USGS archives without explicit user approval. The initial WVGES sample set is about 8.6MB.

## Current verified state

As of the initial scaffold commit:

- `uv run pytest -q`: 6 passed
- `uv run ruff check src tests scripts`: passed
- FastAPI test-client smoke checks passed for `/`, `/api/health`, `/api/tasks`, `/api/inventory`, and `/api/score/smoke`
- real WVGES LAS loading passed for both initial GR curves
- synthetic scoring detects the controlled 5 ft depth shift correctly
- the temporary local uvicorn server was stopped after verification

## Fireworks Nexus harness handoff

The user prefers that most subsequent development happen in a Fireworks Nexus-connected coding harness. Preserve this boundary: Inkwell is an audit/benchmark harness, not a full automatic tracer.

Work in this order:

1. Run the tests before changing anything.
2. Verify that Nexus `model="auto"` accepts image inputs and returns a vision-capable `response.model` on the user's account. Record the exact model and error/output in the repo or session notes.
3. Generate controlled bad candidate LAS curves and prove metrics move in the expected direction.
4. Build the smallest overlay/calibration workflow needed to verify one scan/LAS window visually and promote one task from `draft` to `verified`.
5. Add audit-report export with deterministic evidence plus Nexus receipts.
6. Only then implement the deterministic tracer baseline as a demo subject.

Use `nexus auto --providers fireworks` for open-weight-only posture. If a runtime response reports a closed served model despite that setting, stop and surface the discrepancy rather than silently continuing.

## Dependency hygiene

`uv.lock` was initially resolved with `uv lock --exclude-newer 2026-12-08` to avoid brand-new package releases. Reuse that cutoff when intentionally refreshing dependencies during the hackathon.
