"""Build the static hosted experience from frozen public fixtures.

Produces three entry points from the same precomputed evidence:
  /                 The Challenge (interactive, mobile-first front door)
  /audit/           The Audit Lab (full audit bench, static replay)
  /review/          The independent reviewer study

Runs deterministic scoring once in the build environment (never in the browser).
No uploads, no live model calls and no server-side scoring exist in the output.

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
CHALLENGE_SOURCE = ROOT / "web" / "challenge"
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
    "<strong>Hosted Audit Lab</strong> — replays precomputed public WVGES "
    "examples. No uploads and no live model calls. The full application, including "
    'upload scoring, is in the repository. <a href="/">The Challenge</a> · '
    '<a href="/how/">How it works</a> · '
    '<a href="/review/">Independent reviewer study</a></p>\n'
)
CHALLENGE_MODES = ("trace", "coverage", "gap")
SITE = "https://inkwell.persidian.com"
CHALLENGE_META = {
    "trace": {
        "title": "Which trace would you trust? — Inkwell Challenge",
        "desc": (
            "At 1,884.5 ft two readings disagree. Follow the ink and choose. "
            "Real public scan, no signup, 30 seconds."
        ),
        "og_title": "Which trace would you trust?",
        "url": f"{SITE}/challenge/trace/",
        "image": f"{SITE}/challenge/img/og-trace.png",
    },
    "coverage": {
        "title": "Would you buy the more complete file? — Inkwell Challenge",
        "desc": (
            "Two simulated digitizations of the same public well log. "
            "Is coverage enough to accept either?"
        ),
        "og_title": "Would you buy the more complete file?",
        "url": f"{SITE}/challenge/coverage/",
        "image": f"{SITE}/challenge/img/og-coverage.png",
    },
    "gap": {
        "title": "The perfect score that isn't — Inkwell Challenge",
        "desc": (
            "Zero average error. Perfect correlation. Would you accept this "
            "digitization? A synthetic control."
        ),
        "og_title": "The perfect score that isn't",
        "url": f"{SITE}/challenge/gap/",
        "image": f"{SITE}/challenge/img/og-gap.png",
    },
}


def _font(size: int, bold: bool = False, serif: bool = False):
    from PIL import ImageFont

    names = (
        ["DejaVuSerif-Bold.ttf", "DejaVuSerif.ttf"]
        if serif
        else (["DejaVuSans-Bold.ttf"] if bold else ["DejaVuSans.ttf"])
    )
    for base in ("/usr/share/fonts/truetype/dejavu/", "/usr/share/fonts/truetype/liberation/"):
        for name in names:
            try:
                return ImageFont.truetype(base + name, size)
            except OSError:
                continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # older Pillow
        return ImageFont.load_default()


def _make_og_images(challenge_img: Path) -> None:
    from PIL import Image, ImageDraw

    width, height = 1200, 630
    teal, deep, paper, amber, mint, soft = (
        "#0f3d3b", "#0a2c2b", "#f6f1e3", "#e8b04b", "#7fd1c8", "#a8c5c0"
    )
    specs = {
        "trace": (
            "Which trace would you trust?",
            None,
            None,
            "At 1,884.5 ft · GR · real public scan",
            "/challenge/trace/",
        ),
        "coverage": (
            "Would you buy the more complete file?",
            ("98.40%", "90.60%"),
            ("COVERAGE · CANDIDATE A", "COVERAGE · CANDIDATE B"),
            "Simulated supplier decision · public WVGES example",
            "/challenge/coverage/",
        ),
        "gap": (
            "Would you accept this file?",
            ("0.00 GAPI", "1.000"),
            ("AVERAGE ERROR", "CORRELATION"),
            "Synthetic control · public WVGES example",
            "/challenge/gap/",
        ),
    }
    for mode, (title, stats, labels, sub, path) in specs.items():
        image = Image.new("RGB", (width, height), teal)
        draw = ImageDraw.Draw(image)
        draw.rectangle((0, int(height * 0.86), width, height), fill=deep)
        draw.rectangle((72, 40, 78, 78), fill=amber)
        draw.text((94, 40), "Persidian  /  Inkwell", font=_font(34, bold=True), fill=paper)
        draw.text((width - 72, 46), "WELL LOG QC", font=_font(20), fill=mint, anchor="ra")
        draw.text((72, 110), title, font=_font(54, serif=True), fill=paper)
        if mode == "trace":
            crop = Image.open(challenge_img / "grid-filtered-review.png").convert("RGB")
            crop = crop.resize((620, 310), Image.LANCZOS)
            image.paste(crop, (290, 210))
            for cx, letter in ((72, "A"), (width - 72, "B")):
                draw.ellipse((cx - 32, 333, cx + 32, 397), fill=amber)
                draw.text((cx, 365), letter, font=_font(34, bold=True), fill=deep, anchor="mm")
            draw.text((72, 560), sub, font=_font(22), fill=soft)
        else:
            left, right = stats
            draw.text((72, 250), left, font=_font(88, serif=True), fill=amber)
            draw.text((620, 250), right, font=_font(88, serif=True), fill=amber)
            draw.text((72, 350), labels[0], font=_font(22), fill=soft)
            draw.text((620, 350), labels[1], font=_font(22), fill=soft)
            draw.text((72, 470), sub, font=_font(24), fill=paper)
        draw.text((72, 576), f"inkwell.persidian.com{path}", font=_font(22), fill=mint)
        draw.text(
            (width - 72, 578),
            "Scans: West Virginia Geological and Economic Survey",
            font=_font(17),
            fill=soft,
            anchor="ra",
        )
        image.save(challenge_img / f"og-{mode}.png", optimize=True)



def write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")


def api_from_task_id(task_id: str) -> str:
    match = re.search(r"wvges-(\d+)-", task_id)
    if not match:
        raise ValueError(f"Unexpected task_id: {task_id}")
    return match.group(1)


def visual_prompt() -> str:
    """Read the frozen visual question stored with the recorded reviews."""
    return (DATA / "reviews" / "prompt.txt").read_text(encoding="utf-8").strip()


def trace_markers(report: dict, depth: float) -> dict[str, dict[str, float]]:
    """Normalized marker centers for the annotated crop (same geometry as review_region.py)."""
    task = report["task"]
    track = task["track"]
    row = next(item for item in report["samples"] if item[0] == depth)
    _, reference, candidate = row
    anchors = track["depth_anchors"]
    y = None
    for (d0, y0), (d1, y1) in zip(anchors, anchors[1:], strict=False):
        if depth <= d1:
            y = y0 + (y1 - y0) * (depth - d0) / (d1 - d0)
            break
    if y is None:
        y = anchors[-1][1]
    left = track["x_left_px"] + track["x_drift_px"] * (y - anchors[0][1]) / (
        anchors[-1][1] - anchors[0][1]
    )
    x0 = round(left) - 50
    markers = {}
    for label, value in zip(("A", "B"), sorted((reference, candidate)), strict=True):
        fraction = (value - track["scale_min"]) / (track["scale_max"] - track["scale_min"])
        x = round(left + fraction * (track["x_right_px"] - track["x_left_px"])) - x0
        markers[label] = {"x": round(x / 600, 4), "y": 0.5}
    return markers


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


def _column(report: dict, column: int) -> list:
    return [row[column] for row in report["samples"]]


def _counts(report: dict) -> dict:
    metrics = report["metrics"]
    delivered = metrics["delivered_samples"]
    outside = metrics["outside_5pct_samples"]
    missing = metrics["missing_samples"]
    requested = metrics["samples"]
    returned = delivered + outside
    return {
        "requested": requested,
        "returned": returned,
        "coverage_pct": round(100 * returned / requested, 2),
        "delivered": delivered,
        "outside": outside,
        "missing": missing,
        "within_pct": round(100 * delivered / requested, 2),
    }


def _challenge_data(
    fixture_reports: dict[tuple[str, str], dict],
    tasks: dict[str, object],
    challenge_img: Path,
) -> dict:
    trace_report = fixture_reports[(TASK_ID, "grid-filtered")]
    trace_depth = trace_report["metrics"]["max_error_depth_ft"]
    trace_row = next(row for row in trace_report["samples"] if row[0] == trace_depth)
    trace = {
        "well": "4700101200",
        "api": "4700101200",
        "depth_ft": trace_depth,
        "curve": "GR",
        "reference_gapi": trace_row[1],
        "candidate_gapi": trace_row[2],
        "scale_min": trace_report["task"]["track"]["scale_min"],
        "scale_max": trace_report["task"]["track"]["scale_max"],
        "audit_link": "/audit/?well=1200&depth=1884.5&method=filtered",
        "prompt": visual_prompt(),
        "pairLabel": "4700101200 · Grid filtered",
        "markers": trace_markers(trace_report, trace_depth),
    }
    challenge_img.mkdir(parents=True, exist_ok=True)
    for key in ("original", "mirror"):
        stem = "grid-filtered-review" if key == "original" else "grid-filtered-mirror"
        review = json.loads((DATA / "reviews" / f"{stem}.json").read_text())
        shutil.copy2(DATA / "reviews" / f"{stem}.png", challenge_img / f"{stem}.png")
        trace[key] = {
            "image": f"/challenge/img/{stem}.png",
            "selection": review["parsed"]["selection"],
            "reference_marker": review["reference_marker"],
            "observation": review["parsed"]["observation"],
            "receipt": review["receipt"],
        }
    pairs = []
    for pair_label, stems in (
        ("4700101200 · Grid filtered", ("grid-filtered-review", "grid-filtered-mirror")),
        ("4700101200 · Scan baseline", ("scan-only-review", "scan-only-mirror")),
        ("4700100668 · Grid filtered", ("grid-filtered-668-review", "grid-filtered-668-mirror")),
        ("4700100668 · Scan baseline", ("scan-only-668-review", "scan-only-668-mirror")),
    ):
        entry = {"label": pair_label}
        for key, stem in zip(("original", "mirror"), stems, strict=True):
            review = json.loads((DATA / "reviews" / f"{stem}.json").read_text())
            shutil.copy2(DATA / "reviews" / f"{stem}.png", challenge_img / f"pair-{stem}.png")
            entry[key] = {
                "image": f"/challenge/img/pair-{stem}.png",
                "selection": review["parsed"]["selection"],
                "reference_marker": review["reference_marker"],
                "observation": review["parsed"]["observation"],
                "receipt": review["receipt"],
            }
            if key == "original":
                entry["depth_ft"] = review["depth_ft"]
        pairs.append(entry)
    trace["pairs"] = pairs

    baseline_668 = fixture_reports[(SECOND_TASK_ID, "scan-only")]
    filtered_668 = fixture_reports[(SECOND_TASK_ID, "grid-filtered")]
    coverage = {
        "well": "4700100668",
        "api": "4700100668",
        "requested": baseline_668["metrics"]["samples"],
        "candidates": {
            "A": {
                "label": "Candidate A",
                "method": METHOD_NAMES["scan-only"],
                **_counts(baseline_668),
            },
            "B": {
                "label": "Candidate B",
                "method": METHOD_NAMES["grid-filtered"],
                **_counts(filtered_668),
            },
        },
        "tolerance_gapi": baseline_668["tolerance_gapi"],
        "audit_link": "/audit/?well=668&depth=351&method=baseline",
        "track": tasks[SECOND_TASK_ID].track.model_dump(),
        "scan_url": f"/data/scans/{SECOND_TASK_ID}.json",
        "samples": {
            "depths": _column(filtered_668, 0),
            "reference": _column(filtered_668, 1),
            "A": _column(baseline_668, 2),
            "B": _column(filtered_668, 2),
        },
    }

    gap_report = fixture_reports[(TASK_ID, "gap")]
    gap_rows = gap_report["samples"]
    missing_depths = [row[0] for row in gap_rows if row[1] is not None and row[2] is None]
    gap = {
        "well": "4700101200",
        "api": "4700101200",
        "synthetic": True,
        "method": "Synthetic gap control",
        "mae": gap_report["metrics"]["mae"],
        "pearson_r": gap_report["metrics"]["pearson_r"],
        "missing_positions": len(missing_depths),
        "missing_feet": gap_report["metrics"]["largest_missing_gap_depth"],
        "gap_start_ft": min(missing_depths),
        "gap_stop_ft": max(missing_depths) + gap_report["metrics"]["depth_step"],
        "depth_start_ft": gap_report["metrics"]["depth_start"],
        "depth_stop_ft": gap_report["metrics"]["depth_stop"],
        "depth_step": gap_report["metrics"]["depth_step"],
        "track": tasks[TASK_ID].track.model_dump(),
        "scan_url": f"/data/scans/{TASK_ID}.json",
        "audit_link": "/audit/?well=1200&depth=1587.5&case=gap",
        "samples": {
            "depths": _column(gap_report, 0),
            "reference": _column(gap_report, 1),
            "candidate": _column(gap_report, 2),
        },
    }
    return {
        "attribution": "West Virginia Geological and Economic Survey",
        "site": "inkwell.persidian.com",
        "trace": trace,
        "coverage": coverage,
        "gap": gap,
    }


def build(out: Path) -> dict:
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    # Static application assets
    static_out = out / "static"
    static_out.mkdir()
    for name in (
        "app.js",
        "style.css",
        "static-demo.js",
        "receipt.js",
        "beforeafter.js",
        "persidian.css",
    ):
        shutil.copy2(WEB / name, static_out / name)
    for path in sorted(WEB.glob("*.las")):
        shutil.copy2(path, static_out / path.name)
    shutil.copytree(DATA / "previews", out / "previews")

    # Audit Lab at /audit/
    index = (WEB / "index.html").read_text(encoding="utf-8")
    index = index.replace(
        '    <section class="context"',
        BANNER + '    <section class="context"',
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
    (out / "audit").mkdir()
    (out / "audit" / "index.html").write_text(index, encoding="utf-8")

    # How it works (static editorial explanation)
    (out / "how").mkdir()
    shutil.copy2(ROOT / "web" / "how" / "index.html", out / "how" / "index.html")

    tasks_list = [
        task
        for task in load_tasks(DATA / "tasks.json")
        if task.status == "verified" and task.split == "public"
    ]
    tasks = {task.task_id: task for task in tasks_list}
    fixture_reports: dict[tuple[str, str], dict] = {}
    for task in tasks_list:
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
            fixture_reports[(task_id, case)] = report
            trimmed = {k: v for k, v in report.items() if k != "scan"}
            write_json(audit_dir / f"{case}.json", trimmed)

    # The Challenge at /, /challenge/trace|coverage|gap/
    challenge_out = out / "challenge"
    challenge_out.mkdir()
    for name in ("challenge.css", "challenge.js", "cards.js"):
        shutil.copy2(CHALLENGE_SOURCE / name, challenge_out / name)
    template = (CHALLENGE_SOURCE / "index.html").read_text(encoding="utf-8")
    if 'data-challenge="trace"' not in template:
        raise ValueError("Challenge template needs a data-challenge placeholder")
    challenge_data = _challenge_data(fixture_reports, tasks, challenge_out / "img")
    _make_og_images(challenge_out / "img")
    for mode in CHALLENGE_MODES:
        meta = CHALLENGE_META[mode]
        page = template.replace('data-challenge="trace"', f'data-challenge="{mode}"', 1)
        for token, value in (
            ("__TITLE__", meta["title"]),
            ("__DESCRIPTION__", meta["desc"]),
            ("__OG_TITLE__", meta["og_title"]),
            ("__OG_DESCRIPTION__", meta["desc"]),
            ("__OG_URL__", meta["url"]),
            ("__OG_IMAGE__", meta["image"]),
        ):
            page = page.replace(token, value)
        if "__" in page:
            raise ValueError("Challenge template still has unreplaced tokens")
        target_dir = challenge_out / mode
        target_dir.mkdir()
        (target_dir / "index.html").write_text(page, encoding="utf-8")
    shutil.copy2(challenge_out / "trace" / "index.html", out / "index.html")
    write_json(out / "data" / "challenge.json", challenge_data)

    # Independent reviewer study at /review/
    review_out = out / "review"
    review_out.mkdir()
    for name in ("index.html", "review.js", "review.css", "evidence-note.js"):
        shutil.copy2(REVIEW_SOURCE / name, review_out / name)
    review_wells = []
    answer_wells = {}
    for task_id in REVIEW_TASKS:
        task = tasks[task_id]
        api = api_from_task_id(task_id)
        scan_only = fixture_reports[(task_id, "scan-only")]
        filtered = fixture_reports[(task_id, "grid-filtered")]
        depths = _column(filtered, 0)
        reference = _column(filtered, 1)
        if depths != _column(scan_only, 0):
            raise ValueError("Fixture reports do not share the depth lattice")
        if reference != _column(scan_only, 1):
            raise ValueError("Fixture reports do not share the reference curve")
        samples = {
            "depths": depths,
            "reference": reference,
            "candidate_1": _column(scan_only, 2),
            "candidate_2": _column(filtered, 2),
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

    # Shared Persidian product switcher on every footer (no scripts)
    links = (WEB / "persidian.html").read_text(encoding="utf-8")
    pages = [
        out / "index.html",
        out / "audit" / "index.html",
        out / "review" / "index.html",
        out / "how" / "index.html",
        *(out / "challenge" / mode / "index.html" for mode in CHALLENGE_MODES),
    ]
    for page_path in pages:
        page = page_path.read_text(encoding="utf-8")
        if page.count("</footer>") != 1:
            raise ValueError(f"{page_path} must contain exactly one </footer>")
        page = page.replace("</footer>", links + "    </footer>", 1)
        if "</head>" not in page:
            raise ValueError(f"{page_path} is missing </head>")
        page = page.replace(
            "</head>",
            '    <link rel="stylesheet" href="/static/persidian.css" />\n  </head>',
            1,
        )
        page_path.write_text(page, encoding="utf-8")
    return {
        "tasks": len(tasks_list),
        "audit_reports": len(tasks_list) * (2 + len(CASES)),
        "review_wells": len(review_wells),
        "challenges": len(CHALLENGE_MODES),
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
    raise SystemExit(main())
