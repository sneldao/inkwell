# WVGES sample data

Samples in this directory came from the West Virginia Geological and Economic Survey (WVGES) public download tree:

- Scans: `https://downloads.wvgs.wvnet.edu/welllogs/barbour/`
- Digital logs: `https://downloads.wvgs.wvnet.edu/diglogs/barbour/`

WVGES states that reproduction is permitted with acknowledgement. Acknowledge the **West Virginia Geological and Economic Survey** in reports, demos, and derivative artifacts.

These files are research/demo samples, not yet a validated benchmark release.

## Manifest

| Path | Contents |
| --- | --- |
| `tasks.json` | Verified public window manifests: scan/reference paths, depth windows, track calibration, provenance |
| `scans/` | Source TIFF scans (`4700100668dgc1.tif`, `4700101200gdct.tif`) |
| `reference/` | Digital reference LAS files (`4700100668dlog_gdcti.las`, `4700101200dlog_gdc.las`) |
| `previews/` | Top-of-log PNG previews for the optional header review |
| `reviews/` | Recorded advisory reviews and receipts; see `reviews/README.md` |
| `check-protocol.md` | Frozen additional-window protocol. Do not edit: its SHA-256 is recorded in `JUDGE.md` |

## Usage rules

- Embedded NeuraLog plot definitions in LAS files are scoring/research metadata only and must not be given to an extractor as input.
- Reference LAS files are scoring material, never extractor inputs.
- Do not add bulk archives here without explicit user approval; this machine is disk constrained.
- Do not use ROGII competition data in this project.
