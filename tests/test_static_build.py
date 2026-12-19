"""Tests for the static hosted demonstration and reviewer-pilot build."""

from __future__ import annotations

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


def test_build_writes_static_demo_and_review(tmp_path: Path) -> None:
    out = tmp_path / "dist"
    summary = build_static.build(out)
    assert summary == {"tasks": 3, "audit_reports": 24, "review_wells": 2}

    index = (out / "index.html").read_text(encoding="utf-8")
    assert "static-demo.js" in index
    assert "demo-banner" in index
    assert "Hosted demonstration" in index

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
