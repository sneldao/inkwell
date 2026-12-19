"""Build the static hosted demonstration and reviewer pilot from frozen fixtures.

Runs deterministic scoring once in the build environment (never in the browser)
and writes precomputed public audit responses, neutral review files and the two
front ends into an output directory suitable for Cloudflare Pages or GitHub Pages.

Usage:
    uv run --frozen python scripts/build_static.py --out dist
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path

from inkwell.app import DATA, WEB, evidence, evidence_png, suffix
from inkwell.audit import SECOND_TASK_ID, TASK_ID, synthetic_las
from inkwell.tasks import load_tasks

ROOT = Path(__file__).resolve().parents[1]
REVIEW_SOURCE = ROOT / "web" / "review"
REVIEW_TASKS = (TASK_ID, SECOND_TASK_ID)
CASES = ("control", "shift", "inverted", "noise", "gap", "offscale")
METHOD_NAMES = {
    "scan-only": "Scan baseline (rightmost ink)",
    "grid-filtered": "Grid filtered",
}
EXPECTED_REVIEW = {
    "4700101200": {"scan-only": (1170, 29), "grid-filtered": (1546, 61)},
    "4700100668": {"scan-only": (14, 32), "grid-filtered": (1767, 188)},
}
BANNER = (
    '    <p class="demo-banner" role="note">'
    "<strong>Hosted demonstration</strong> — replays precomputed public WVGES "
    "examples. No uploads and no live model calls. The full application, including "
    'upload scoring, is in the repository. <a href="/review/">Independent reviewer '
    "pilot</a></p>\n"
)


def write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")


def api_from_task_id(task_id: str) -> str:
    match = re.search(r"wvges-(\d+)-", task_id)
    if not match:
        raise ValueError(f"Unexpected task_id: {task_id}")
    return match.group(1)


def neutral_candidate(raw: bytes, label: str) -> bytes:
    """Remove method names from a candidate LAS header without touching values."""
    text = raw.decode("ascii")
    text = re.sub(
        r"^GR\.[^:]*:.*$",
        f"GR.GAPI : {label} (neutral review copy)",
        text,
        count=1,
        flags=re.MULTILINE,
    )
    if "Inkwell" in text or "grid-filtered" in text or "scan-only" in text:
        raise ValueError("Candidate LAS header still leaks a method name")
    return text.encode("ascii")


def build(out: Path) -> dict:
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    # Static application assets
    static_out = out / "static"
    static_out.mkdir()
    for name in ("app.js", "style.css", "static-demo.js"):
        shutil.copy2(WEB / name, static_out / name)
    for path in sorted(WEB.glob("*.las")):
        shutil.copy2(path, static_out / path.name)
    shutil.copytree(DATA / "previews", out / "previews")
    index = (WEB / "index.html").read_text(encoding="utf-8")
    index = index.replace(
        "    <section class=\"context\"",
        BANNER + "    <section class=\"context\"",
        1,
    )
    index = index.replace(
        '    <script src="/static/app.js"></script>',
        '    <script src="/static/static-demo.js"></script>\n'
        '    <script src="/static/app.js"></script>',
        1,
    )
    if "static-demo.js" not in index or "demo-banner" not in index:
        raise ValueError("Failed to inject the static demonstration shim")
    (out / "index.html").write_text(index, encoding="utf-8")

    tasks = [
        task
        for task in load_tasks(DATA / "tasks.json")
        if task.status == "verified" and task.split == "public"
    ]
    fixture_reports: dict[tuple[str, str], dict] = {}
    for task in tasks:
        task_id = task.task_id
        suffix_text = suffix(task_id)
        write_json(out / "data" / "scans" / f"{task_id}.json", evidence_png(task_id))
        audit_dir = out / "data" / "audit" / task_id
        for stem in ("scan-only", "grid-filtered"):
            raw = (WEB / f"{stem}{suffix_text}.las").read_bytes()
            report = evidence(raw, task_id=task_id)
            fixture_reports[(task_id, stem)] = report
            trimmed = {k: v for k, v in report.items() if k != "scan"}
            write_json(audit_dir / f"{stem}.json", trimmed)
        for case in CASES:
            raw = synthetic_las(case, task_id)
            (static_out / "synthetic").mkdir(exist_ok=True)
            (static_out / "synthetic" / f"{case}{suffix_text}.las").write_bytes(raw)
            report = evidence(raw, case, task_id)
            trimmed = {k: v for k, v in report.items() if k != "scan"}
            write_json(audit_dir / f"{case}.json", trimmed)

    # Independent reviewer experience
    review_out = out / "review"
    review_out.mkdir()
    for name in ("index.html", "review.js", "review.css"):
        shutil.copy2(REVIEW_SOURCE / name, review_out / name)
    review_wells = []
    answer_wells = {}
    for task_id in REVIEW_TASKS:
        task = next(t for t in tasks if t.task_id == task_id)
        api = api_from_task_id(task_id)
        scan_only = fixture_reports[(task_id, "scan-only")]
        filtered = fixture_reports[(task_id, "grid-filtered")]
        depths = [row[0] for row in filtered["samples"]]
        reference = [row[1] for row in filtered["samples"]]
        if depths != [row[0] for row in scan_only["samples"]]:
            raise ValueError("Fixture reports do not share the depth lattice")
        if reference != [row[1] for row in scan_only["samples"]]:
            raise ValueError("Fixture reports do not share the reference curve")
        samples = {
            "depths": depths,
            "reference": reference,
            "candidate_1": [row[2] for row in scan_only["samples"]],
            "candidate_2": [row[2] for row in filtered["samples"]],
        }
        files_dir = review_out / "files" / api
        files_dir.mkdir(parents=True)
        (files_dir / "candidate-1.las").write_bytes(
            neutral_candidate(
                (WEB / f"scan-only{suffix(task_id)}.las").read_bytes(), "Candidate file 1"
            )
        )
        (files_dir / "candidate-2.las").write_bytes(
            neutral_candidate(
                (WEB / f"grid-filtered{suffix(task_id)}.las").read_bytes(), "Candidate file 2"
            )
        )
        shutil.copy2(DATA / task.reference, files_dir / "reference.las")
        shutil.copy2(DATA / task.scan, files_dir / "scan.tif")
        review_wells.append(
            {
                "key": api,
                "task_id": task_id,
                "label": (
                    f"API {api} · {task.depth_start_ft:,.0f}–{task.depth_stop_ft:,.0f} ft"
                ),
                "depth_start_ft": task.depth_start_ft,
                "depth_stop_ft": task.depth_stop_ft,
                "depth_step": depths[1] - depths[0],
                "track": task.track.model_dump(),
                "scan": evidence_png(task_id),
                "files": {
                    "candidate_1": {
                        "url": f"/review/files/{api}/candidate-1.las",
                        "label": "Candidate file 1",
                    },
                    "candidate_2": {
                        "url": f"/review/files/{api}/candidate-2.las",
                        "label": "Candidate file 2",
                    },
                    "reference": {"url": f"/review/files/{api}/reference.las"},
                    "scan": {"url": f"/review/files/{api}/scan.tif"},
                },
                "samples": samples,
            }
        )
        entries = {}
        for key, stem, report in (
            ("candidate_1", "scan-only", scan_only),
            ("candidate_2", "grid-filtered", filtered),
        ):
            metrics = report["metrics"]
            expected = EXPECTED_REVIEW[api][stem]
            if (
                metrics["delivered_samples"] != expected[0]
                or metrics["missing_samples"] != expected[1]
            ):
                raise ValueError(f"Unexpected counts for {api} {stem}")
            entries[key] = {
                "method": METHOD_NAMES[stem],
                "samples": metrics["samples"],
                "delivered": metrics["delivered_samples"],
                "missing": metrics["missing_samples"],
                "outside": metrics["outside_5pct_samples"],
                "bands": [
                    {
                        "start": band["start"],
                        "stop": band["stop"],
                        "missing": band["missing"],
                        "outside": band["outside_5pct"],
                    }
                    for band in report["windows"]
                ],
            }
        entries["better"] = max(
            ("candidate_1", "candidate_2"), key=lambda k: entries[k]["delivered"]
        )
        answer_wells[api] = entries
    write_json(
        review_out / "data.json",
        {
            "protocol": "reviewer-pilot-v1",
            "attribution": "West Virginia Geological and Economic Survey",
            "tolerance_gapi": 12.5,
            "wells": review_wells,
        },
    )
    write_json(review_out / "answer.json", {"wells": answer_wells})
    return {
        "tasks": len(tasks),
        "audit_reports": len(tasks) * (2 + len(CASES)),
        "review_wells": len(review_wells),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    out = args.out.resolve()
    if out == ROOT or ROOT not in out.parents:
        parser.error("Output directory must be inside the repository (e.g. dist)")
    summary = build(out)
    print(f"Built {out}: {summary}")


if __name__ == "__main__":
    main()
