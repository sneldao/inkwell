"""Post-score, blinded visual triage of a single disagreement. No extraction or scoring."""

import argparse
import json
import warnings
from hashlib import sha256
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from inkwell.audit import DATA, scoring_window, source_hashes
from inkwell.nexus import NexusClient

PROMPT = (
    "Inspect the paper well log in this image. At the row marked by the two blue ticks, "
    "two competing readings are marked with blue rings. A is the left ring and B the right. "
    "The rings are annotations, not ink. Which center sits on a plausible continuous "
    "variable log trace rather than a straight grid rule, speck or blank paper? "
    "Follow the black ink above and below. If both or neither are plausible, abstain. "
    "Return a JSON object with selection ('A', 'B', or 'uncertain') and observation "
    "(one short sentence describing visible ink only). Do not infer values or accuracy."
)


def render(report: dict, path: Path, mirror: bool = False) -> dict:
    task, _ = scoring_window(report["task"]["task_id"])
    if report["sources"] != source_hashes(task.task_id):
        raise ValueError("Scan, reference or calibration differs from the scored inputs")
    track = task.track
    depth = report["metrics"]["max_error_depth_ft"]
    if depth is None:
        raise ValueError("No disagreement to inspect")
    _, ref, cand = next(row for row in report["samples"] if row[0] == depth)
    depths, rows = zip(*track.depth_anchors, strict=True)
    y = np.interp(depth, depths, rows)
    left = track.x_left_px + track.x_drift_px * (y - rows[0]) / (rows[-1] - rows[0])
    x0 = round(left) - 50
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", Image.DecompressionBombWarning)
        with Image.open(DATA / task.scan) as scan:
            image = scan.crop((x0, round(y) - 150, x0 + 600, round(y) + 150)).convert("RGB")
    if mirror:
        image = image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    pen = ImageDraw.Draw(image)
    color = "#005de0"
    pen.line((0, 150, 40, 150), fill=color, width=3)
    pen.line((560, 150, 599, 150), fill=color, width=3)
    for label, value in zip("AB", sorted((ref, cand), reverse=mirror), strict=True):
        fraction = (value - track.scale_min) / (track.scale_max - track.scale_min)
        x = round(left + fraction * (track.x_right_px - track.x_left_px)) - x0
        if mirror:
            x = image.width - 1 - x
        if not 10 <= x < 590:
            raise ValueError("Reading outside the review crop")
        pen.ellipse((x - 10, 140, x + 10, 160), outline=color, width=2)
        pen.text((x, 134), label, anchor="mb", fill=color, stroke_width=2, stroke_fill="white")
    image.save(path)
    return {
        "task_id": task.task_id,
        "candidate_sha256": report["candidate"]["sha256"],
        "sources": report["sources"],
        "depth_ft": depth,
        "reference_marker": "A" if (ref < cand) != mirror else "B",
        "image_sha256": sha256(path.read_bytes()).hexdigest(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path, help="Inkwell JSON export or audit API response")
    parser.add_argument("crop", type=Path, help="New annotated PNG path")
    parser.add_argument("--live", action="store_true", help="Send one image to Nexus (metered)")
    parser.add_argument("--mirror", action="store_true", help="Synthetic position control")
    args = parser.parse_args()
    report = json.loads(args.report.read_text())
    if args.crop.exists() or args.crop.suffix != ".png":
        parser.error("Choose an unused .png path")
    evidence = render(report.get("response", report), args.crop, args.mirror)
    if args.mirror:
        evidence["synthetic_mirror"] = True
    if args.live:
        parsed, receipt, _ = NexusClient().complete_json(PROMPT, args.crop)
        if parsed.get("selection") not in {"A", "B", "uncertain"} or not isinstance(
            parsed.get("observation"), str
        ):
            raise ValueError("Unexpected triage schema")
        evidence.update(parsed=parsed, receipt=receipt.to_dict())
    print(json.dumps(evidence, indent=2))


if __name__ == "__main__":
    main()
