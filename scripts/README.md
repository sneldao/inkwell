# Scripts

Run from the repository root with `uv run --frozen ...`.

| Script | Key-free? | Purpose |
| --- | --- | --- |
| `check_review.py` | yes | Replay the frozen protocol, expected counts and recorded Nexus reviews |
| `verify_export.py` | yes | Verify an exported audit JSON offline: schema, column order, interval, recomputed counts, candidate digest |
| `trace_demo.py` | yes | Regenerate the two scan-only demo LAS outputs from the scan TIFF alone |
| `review_region.py` | yes by default | Render an annotated disagreement crop from a JSON report; `--live` sends one metered review |
| `nexus_vision_spike.py` | no (metered) | Optional header review through Nexus Auto |

`check_review.py`, `verify_export.py` and the default mode of `review_region.py`
need no API key. `nexus_vision_spike.py` and `review_region.py --live` require
`FIREWORKS_API_KEY` and make one metered request each.
