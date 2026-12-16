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
uv run ruff check src tests
uv run uvicorn inkwell.app:app --reload --port 8000
```

## Disk constraints

This Mac is disk constrained. Keep sample data targeted. Do not download bulk WVGES/KGS/RRC/USGS archives without explicit user approval. The initial WVGES sample set is about 8.6MB.

## Near-term critical spikes

1. Verify one scan/LAS overlay window manually and promote a task from `draft` to `verified`.
2. Verify that Nexus `model="auto"` accepts image inputs and returns a vision-capable `response.model` on the user's account.
3. Generate controlled bad candidate LAS curves and prove metrics move in the expected direction.

## Dependency hygiene

`uv.lock` was initially resolved with `uv lock --exclude-newer 2026-12-08` to avoid brand-new package releases. Reuse that cutoff when intentionally refreshing dependencies during the hackathon.
