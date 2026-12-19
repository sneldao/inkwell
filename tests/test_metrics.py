import numpy as np
import pytest

from inkwell.metrics import Scale, compare_curves, make_depth_shifted_candidate
from inkwell.models import CurveSeries


def fixture_curve() -> CurveSeries:
    depth = np.arange(1000.0, 1200.0, 0.5)
    values = 80 + 30 * np.sin((depth - 1000) / 25) + 4 * np.cos((depth - 1000) / 4)
    return CurveSeries(depth, values, mnemonic="GR", unit="API")


def test_perfect_candidate_scores_perfectly() -> None:
    reference = fixture_curve()
    candidate = CurveSeries(reference.depth, reference.values.copy(), "GR", "API")
    result = compare_curves(reference, candidate, Scale(0, 250))

    assert result["coverage"] == pytest.approx(1.0)
    assert result["mae"] == pytest.approx(0.0)
    assert result["rmse"] == pytest.approx(0.0)
    assert result["pearson_r"] == pytest.approx(1.0)
    assert result["best_lag_depth"] == pytest.approx(0.0)
    assert result["within_2pct_scale"] == pytest.approx(1.0)


def test_depth_lag_is_detected() -> None:
    reference = fixture_curve()
    shifted = make_depth_shifted_candidate(reference, 5.0)
    result = compare_curves(reference, shifted, Scale(0, 250))

    assert result["best_lag_depth"] == pytest.approx(5.0)
    assert result["pearson_r_after_lag"] > result["pearson_r"]
    assert result["mae"] > 0


def test_missing_segments_reduce_coverage_and_create_gap() -> None:
    reference = fixture_curve()
    values = reference.values.copy()
    values[(reference.depth >= 1100) & (reference.depth < 1110)] = np.nan
    candidate = CurveSeries(reference.depth, values, "GR", "API")
    result = compare_curves(reference, candidate, Scale(0, 250))

    assert result["coverage"] < 0.98
    assert result["largest_missing_gap_depth"] == pytest.approx(10.0)


def test_no_overlap_is_an_error() -> None:
    reference = fixture_curve()
    candidate = CurveSeries(reference.depth + 1000, reference.values.copy(), "GR", "API")
    with pytest.raises(ValueError, match="do not overlap"):
        compare_curves(reference, candidate, Scale(0, 250))


def test_truncated_curve_does_not_shrink_scoring_window() -> None:
    ref = fixture_curve()
    candidate = CurveSeries(ref.depth[20:120], ref.values[20:120], "GR")
    result = compare_curves(ref, candidate, Scale(0, 250))
    assert result["coverage"] == pytest.approx(0.25)
    assert result["largest_missing_gap_depth"] == 140
    assert result["mae"] == 0


def test_constant_curve_has_no_lag_or_implicit_scale() -> None:
    ref = CurveSeries(np.arange(5), np.ones(5), "GR")
    result = compare_curves(ref, ref)
    assert result["best_lag_depth"] is None
    assert result["mae_pct_scale"] is None
