"""Tests for the static hosted experience build (challenge, audit lab, review)."""

from __future__ import annotations

import ast
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "build_static", ROOT / "scripts" / "build_static.py"
)
assert SPEC and SPEC.loader
build_static = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(build_static)

WEB = ROOT / "web" / "static"


def test_build_writes_challenge_audit_and_review(tmp_path: Path) -> None:
    out = tmp_path / "dist"
    summary = build_static.build(out)
    assert summary == {
        "tasks": 3,
        "audit_reports": 24,
        "review_wells": 2,
        "challenges": 3,
    }

    root = (out / "index.html").read_text(encoding="utf-8")
    assert 'data-challenge="trace"' in root
    assert "Which trace would you trust?" in root
    assert "trace-compare" in root
    assert "field-report" in root
    assert "gap-overview" in root
    assert "beforeafter.js" in root
    assert "/how/" in root
    assert (out / "how" / "index.html").is_file()
    for mode in ("trace", "coverage", "gap"):
        page = (out / "challenge" / mode / "index.html").read_text(encoding="utf-8")
        assert f'data-challenge="{mode}"' in page
        assert f"https://inkwell.persidian.com/challenge/{mode}/" in page
        assert f"og-{mode}.png" in page
        assert "__" not in page
        assert (out / "challenge" / "img" / f"og-{mode}.png").is_file()
    for name in ("challenge.css", "challenge.js", "cards.js"):
        assert (out / "challenge" / name).is_file()
    assert (out / "challenge" / "img" / "grid-filtered-review.png").is_file()
    assert (out / "challenge" / "img" / "grid-filtered-mirror.png").is_file()

    audit = (out / "audit" / "index.html").read_text(encoding="utf-8")
    assert "static-demo.js" in audit
    assert "receipt.js" in audit
    assert "beforeafter.js" in audit
    assert "beforeafter-panel" in audit
    assert "demo-banner" in audit
    assert "Hosted Audit Lab" in audit
    assert (out / "static" / "receipt.js").is_file()
    assert (out / "review" / "evidence-note.js").is_file()

    persidian_pages = [
        out / "index.html",
        out / "audit" / "index.html",
        out / "review" / "index.html",
        out / "how" / "index.html",
        *(out / "challenge" / mode / "index.html" for mode in ("trace", "coverage", "gap")),
    ]
    for page_path in persidian_pages:
        page = page_path.read_text(encoding="utf-8")
        assert 'href="https://persidian.com/?product=inkwell#contact"' in page
        assert 'href="/static/persidian.css"' in page
        assert "Switch products" in page
    assert (out / "static" / "persidian.css").is_file()
    review_html = (out / "review" / "index.html").read_text(encoding="utf-8")
    assert review_html.count("Select an answer…") >= 2
    assert "prior-exposure" in review_html
    assert "Before this session" in review_html

    for task_id in (
        "wvges-4700101200-gr",
        "wvges-4700100668-gr",
        "wvges-4700101200-gr-deep",
    ):
        assert (out / "data" / "scans" / f"{task_id}.json").is_file()
        for key in (
            "scan-only",
            "grid-filtered",
            "control",
            "shift",
            "inverted",
            "noise",
            "gap",
            "offscale",
        ):
            report = json.loads(
                (out / "data" / "audit" / task_id / f"{key}.json").read_text()
            )
            assert "scan" not in report
            assert report["metrics"]["samples"] == 2001
    assert (out / "static" / "synthetic" / "gap-668.las").is_file()
    assert (out / "static" / "synthetic" / "control-deep.las").is_file()
    assert (out / "previews" / "4700101200gdct.top.png").is_file()


def test_challenge_data_matches_public_evidence(tmp_path: Path) -> None:
    out = tmp_path / "dist"
    build_static.build(out)
    data = json.loads((out / "data" / "challenge.json").read_text())
    trace = data["trace"]
    assert trace["depth_ft"] == 1884.5
    assert round(trace["reference_gapi"], 2) == 252.8
    assert round(trace["candidate_gapi"], 2) == 72.85
    assert trace["original"]["selection"] == "A"
    assert trace["original"]["reference_marker"] == "B"
    assert trace["mirror"]["selection"] == "B"
    assert trace["mirror"]["reference_marker"] == "A"
    assert trace["original"]["receipt"]["served_model"]
    assert "latency_ms" in trace["original"]["receipt"]
    assert "latency_ms" in trace["mirror"]["receipt"]
    prompt_file = (ROOT / "data" / "wvges" / "reviews" / "prompt.txt").read_text(
        encoding="utf-8"
    ).strip()
    assert trace["prompt"] == prompt_file
    tree = ast.parse((ROOT / "scripts" / "review_region.py").read_text(encoding="utf-8"))
    recorded = next(
        ast.literal_eval(node.value)
        for node in tree.body
        if isinstance(node, ast.Assign)
        and isinstance(node.targets[0], ast.Name)
        and node.targets[0].id == "PROMPT"
    )
    assert prompt_file == recorded
    assert abs(trace["markers"]["A"]["x"] - 0.3267) < 0.01
    assert abs(trace["markers"]["B"]["x"] - 0.9267) < 0.01
    assert trace["markers"]["A"]["y"] == 0.5
    assert len(trace["pairs"]) == 4
    for pair in trace["pairs"]:
        assert pair["original"]["image"].startswith("/challenge/img/")
        assert (out / pair["original"]["image"].lstrip("/")).is_file()
        assert (out / pair["mirror"]["image"].lstrip("/")).is_file()

    coverage = data["coverage"]
    assert coverage["requested"] == 2001
    a, b = coverage["candidates"]["A"], coverage["candidates"]["B"]
    assert (a["returned"], a["coverage_pct"], a["delivered"], a["missing"]) == (
        1969,
        98.4,
        14,
        32,
    )
    assert (b["returned"], b["coverage_pct"], b["delivered"], b["missing"]) == (
        1813,
        90.6,
        1767,
        188,
    )
    assert len(coverage["samples"]["depths"]) == 2001
    assert coverage["scan_url"].endswith("wvges-4700100668-gr.json")
    assert coverage["track"]["scale_max"] == 250.0

    gap = data["gap"]
    assert gap["synthetic"] is True
    assert gap["mae"] == 0
    assert gap["pearson_r"] == 1
    assert gap["missing_positions"] == 100
    assert gap["missing_feet"] == 25
    assert (gap["gap_start_ft"], gap["gap_stop_ft"]) == (1575, 1600)
    assert len(gap["samples"]["depths"]) == 2001


def test_review_data_hides_answers_and_neutralizes_candidates(tmp_path: Path) -> None:
    out = tmp_path / "dist"
    build_static.build(out)
    data_text = (out / "review" / "data.json").read_text(encoding="utf-8")
    data = json.loads(data_text)

    def keys(obj):
        if isinstance(obj, dict):
            for key, value in obj.items():
                yield key
                yield from keys(value)
        elif isinstance(obj, list):
            for value in obj:
                yield from keys(value)

    assert not {
        "delivered",
        "missing",
        "outside",
        "method",
        "better",
        "metrics",
    } & set(keys(data))
    for leak in ("Grid filtered", "Scan baseline", "rightmost", "Inkwell"):
        assert leak not in data_text
    assert [well["key"] for well in data["wells"]] == ["4700101200", "4700100668"]
    for well in data["wells"]:
        assert len(well["samples"]["depths"]) == 2001
        assert well["samples"]["reference"][0] is not None

    for api, stem, number in (
        ("4700100668", "scan-only-668", "1"),
        ("4700100668", "grid-filtered-668", "2"),
        ("4700101200", "scan-only", "1"),
        ("4700101200", "grid-filtered", "2"),
    ):
        neutral = (out / "review" / "files" / api / f"candidate-{number}.las").read_text()
        header = neutral.split("~ASCII", 1)[0]
        for word in ("Inkwell", "grid-filtered", "scan-only", "rightmost"):
            assert word not in header
        original = (WEB / f"{stem}.las").read_text()
        assert neutral.split("~ASCII", 1)[1] == original.split("~ASCII", 1)[1]

    answer = json.loads((out / "review" / "answer.json").read_text())
    for api, expected in build_static.EXPECTED_REVIEW.items():
        entry = answer["wells"][api]
        assert entry["better"] == "candidate_2"
        assert (entry["candidate_1"]["delivered"], entry["candidate_1"]["missing"]) == (
            expected["scan-only"]
        )
        assert (entry["candidate_2"]["delivered"], entry["candidate_2"]["missing"]) == (
            expected["grid-filtered"]
        )
        assert len(entry["candidate_1"]["bands"]) == 10
