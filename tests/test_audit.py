import pytest

from inkwell.audit import SECOND_TASK_ID, TASK_ID, audit, synthetic_las


@pytest.mark.parametrize("task_id", [TASK_ID, SECOND_TASK_ID])
def test_las_controls_on_the_verified_window(task_id: str) -> None:
    baseline_report = audit(synthetic_las("control", task_id), task_id=task_id)
    baseline = baseline_report["metrics"]
    assert not any(w["flagged"] or w["focus"] for w in baseline_report["windows"])
    assert baseline_report["review_order"] == []
    assert baseline["samples"] == 2001
    assert baseline["coverage"] == 1
    assert baseline["mae"] == 0
    shifted = audit(synthetic_las("shift", task_id), task_id=task_id)["metrics"]
    assert shifted["best_lag_depth"] == 5
    assert shifted["pearson_r_after_lag"] == pytest.approx(1)
    assert shifted["mae"] > 0
    inverted = audit(synthetic_las("inverted", task_id), task_id=task_id)
    assert inverted["metrics"]["pearson_r"] == pytest.approx(-1)
    noise = audit(synthetic_las("noise", task_id), task_id=task_id)["metrics"]
    assert noise["mae"] > 0
    if task_id == TASK_ID:
        assert noise["mae"] < shifted["mae"]
    offscale = audit(synthetic_las("offscale", task_id), task_id=task_id)["metrics"]
    assert offscale["offscale_samples"] == (baseline["offscale_samples"] + 40)


@pytest.mark.parametrize("task_id, start", [(TASK_ID, 1550), (SECOND_TASK_ID, 250)])
def test_missing_readings_survive_las_roundtrip_and_are_localized(task_id: str, start: int) -> None:
    report = audit(synthetic_las("gap", task_id), task_id=task_id)
    assert report["candidate"]["synthetic"]
    assert report["metrics"]["largest_missing_gap_depth"] == 25
    assert report["metrics"]["coverage"] == pytest.approx(1901 / 2001)
    assert report["metrics"]["mae"] == 0
    assert [(w["start"], w["missing"]) for w in report["windows"] if w["missing"]] == [(start, 100)]
    assert report["review_order"] == [3]
    assert report["metrics"]["delivered_within_5pct"] == pytest.approx(1901 / 2001)
    focus = report["windows"][3]["focus"]
    assert focus["reason"] == "missing"
    assert focus["candidate_gapi"] is None
    assert focus["depth_ft"] == start + 25


@pytest.mark.parametrize("old,new", [(b"DEPT.FT", b"DEPT.M"), (b"GR.GAPI", b"GR.V")])
def test_incompatible_units_are_not_scored(old: bytes, new: bytes) -> None:
    with pytest.raises(ValueError, match="Expected"):
        audit(synthetic_las("control").replace(old, new))
