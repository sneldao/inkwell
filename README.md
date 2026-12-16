# Inkwell

**Inkwell is the audit bench for scanned well-log digitization.**

It evaluates whether a raster well log became trustworthy digital curve data: score the LAS output, overlay it on the source scan, localize failures, and attach a model/cost receipt for semantic review.

The product is not another black-box tracer. The first benchmark tasks use paired public West Virginia Geological and Economic Survey (WVGES) scans and LAS files. Deterministic curve-space metrics are the source of truth; Fireworks Nexus models assist with header interpretation and failure triage.

## Why

Legacy well archives contain far more raster scans than machine-readable LAS files. Commercial and open-source digitizers exist, but there is no widely used public harness that answers:

- how accurate is this digitized curve in engineering units?
- where exactly does it diverge from the source scan?
- is the depth registration wrong even when the shape looks right?
- how much human review remains?
- what did the AI-assisted review cost?

Inkwell makes that evidence inspectable.

## Current scaffold status

Implemented now:

- project/package skeleton,
- WVGES research samples and provenance,
- typed task-manifest schema,
- deterministic curve-comparison metrics,
- synthetic metric tests,
- Nexus/Fireworks client wrapper with image-input support and response ledger fields,
- local FastAPI/static-canvas foundation.

Not implemented yet:

- verified scan-to-depth calibration,
- real curve tracer,
- interactive correction workflow,
- production LAS export,
- benchmark leaderboard.

Draft task manifests are intentionally marked `draft`; do not treat them as verified benchmark tasks yet.

## Quickstart

```bash
cd inkwell
uv sync --extra dev
uv run pytest
uv run uvicorn inkwell.app:app --reload --port 8000
```

Open http://localhost:8000.

## Nexus setup

Nexus use is required for the Fireworks Ultra-fast Buildathon. After registering/logging in:

```bash
nexus auto --providers fireworks
export FIREWORKS_API_KEY=...   # if your shell does not already have it
```

Runtime calls should use `model="auto"` so Nexus chooses the serving model. Inkwell records `response.model`, token usage, and latency in each receipt. Before relying on image understanding, run the vision spike described in `scripts/nexus_vision_spike.py`.

## Data

The initial samples are small paired WVGES files:

| API | Scan | Reference LAS | Status |
| --- | --- | --- | --- |
| 4700100668 | `4700100668dgc1.tif` | `4700100668dlog_gdcti.las` | promising overlay research; windows not verified |
| 4700101200 | `4700101200gdct.tif` | `4700101200dlog_gdc.las` | readable candidate; windows not verified |

Reproduction is permitted with acknowledgement to the West Virginia Geological and Economic Survey. See `data/wvges/README.md`.

Do not use ROGII competition data in this project.

## Integrity rules

- Deterministic metrics decide benchmark scores. Model output is advisory review evidence.
- Reference LAS files and embedded plot metadata are scoring materials, not extractor inputs.
- Synthetic degradations must stay labeled synthetic.
- Draft tasks must stay labeled draft until scan/depth registration is visually verified.
- Prior-art reuse must preserve licenses. In particular, do not copy pyLogDigitizer code unless the AGPL implications are intentional.

## Prior art

Inkwell is designed as evaluation/audit infrastructure, not as a claim that semi-automatic digitization is new. Relevant prior art includes pyLogDigitizer, LogDigitizer, Hydrohistorian, VeerNet/EarthScan, WellLogBench, NeuraLog, NthDS/Nspect, and other commercial digitization tools.

## Hackathon posture

Target: Fireworks Ultra-fast Buildathon, Indie track, open-weight-only model category.
