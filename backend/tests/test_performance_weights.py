"""Archived decisions, allocations and optional metadata for dashboard comparisons."""
from copy import deepcopy
from datetime import timedelta
from unittest import TestCase
from unittest.mock import patch

from assessment_weighting import calculate
from performance import _summary, build_report
from performance_weights import project_weights
from tests.test_assessment_weighting import make
from tests.test_performance import saved
from tests.test_performance_prices import START, LATER


def reviewed():
    row = saved()
    row["weighting"]["overrides"].update(
        severity="cap", triggers=["two_closes", "critical_zone"],
        recent=[{"close_time": (START - timedelta(hours=4)).isoformat(), "net_score": -2},
                {"close_time": START.isoformat(), "net_score": -3}],
        critical_zones=[{"status": "broken", "broken_at": START.isoformat(), "reclaimed_at": None,
                         "id": "private"}])
    return row


class PerformanceWeightTests(TestCase):
    def test_redistributed_window_weights_are_preserved_including_empty_windows(self):
        for custom, nets, allocation in [
            (1, [1, -2, 4], [36.67, 0, 18.33]), (3, [1, 3, 5], [24.44, 30.56, 0]),
            (2, [3, 2, 0], [20, 25, 10]), (None, [4], [55, 0]),
        ]:
            with self.subTest(custom=custom):
                snap, rows = make(nets, custom=custom, side="short")
                frozen = calculate(snap, None, setup_rows=rows)
                original = deepcopy(frozen)
                source = "setup" if custom else "trade"
                result = project_weights(frozen, source)
                self.assertEqual(frozen, original)
                self.assertEqual(result["coverage"], 55)
                strategy = result["components"][:len(allocation)]
                self.assertEqual([c["weight"] for c in strategy], allocation)
                self.assertEqual(strategy[0]["points"], frozen["components"][0]["points"])
                self.assertTrue(all(c["weight"] or c["points"] is None for c in strategy))

    def test_missing_window_keeps_its_weight_and_a_neutral_reading_counts_toward_coverage(self):
        snap, rows = make([1, 0])
        rows[0]["direction"] = "insufficient_data"
        result = project_weights(calculate(snap, None), "trade")
        self.assertEqual(result["coverage"], 30)
        self.assertEqual(result["components"][:2], [
            {"key": "latest", "weight": 30, "points": 0},
            {"key": "earlier_trade", "weight": 25, "points": None}])

    def test_invalid_saved_breakdowns_stay_unavailable(self):
        snap, _ = make([2, 3])
        frozen = calculate(snap, None)
        self.assertIsNone(project_weights(frozen, "setup"))
        for bad in ({"components": None}, {"coverage": 100}, {"coverage": True},
                    {"score": 30}, {"score": float("nan")}, {"max_points": 0}):
            self.assertIsNone(project_weights({**frozen, **bad}, "trade"))
        for patch_part in ({"key": "earlier_trade"}, {"weight": 25}, {"end": LATER.isoformat()},
                           {"points": True}, {"points": float("inf")}, {"points": 31}, {"candle_count": 0}):
            bad = deepcopy(frozen)
            bad["components"][0].update(patch_part)
            self.assertIsNone(project_weights(bad, "trade"))

    def test_cap_keeps_overlapping_trigger_ids_and_advisory_separate_from_official(self):
        row = _summary(reviewed(), START, LATER)
        self.assertIsNone(row["weights"])
        self.assertEqual(row["override"], {"version": 1, "severity": "cap",
                                           "triggers": ["two_closes", "critical_zone"]})
        self.assertNotIn("private", repr(row))
        self.assertEqual((row["verdict"], row["advisory"]), ("mixed", "supported"))

    def test_step_may_be_active_without_changing_an_ineligible_baseline(self):
        item = reviewed()
        item["weighting"].update(score=-40, verdict="contradicted")
        item["overall"] = {"verdict": "contradicted"}
        item["weighting"]["overrides"].update(
            severity="step", triggers=["two_closes"], critical_zones=[],
            final_verdict="contradicted", one_step=None)
        row = _summary(item, START, LATER)
        self.assertEqual(row["override"]["severity"], "step")
        self.assertEqual(row["baseline"], row["verdict"])
        self.assertIsNone(row["advisory"])

    def test_unverified_metadata_is_never_reported_as_no_trigger(self):
        cases = [{"severity": "step"}, {"triggers": ["critical_zone", "critical_zone"]},
                 {"triggers": ["opposing_choch", "critical_zone"]}, {"triggers": ["three_closes", "critical_zone"]},
                 {"recent": []}, {"recent": [{"close_time": START.isoformat(), "net_score": -2}]},
                 {"critical_zones": []}, {"opposing_choch_at": LATER.isoformat()},
                 {"recent": [{"close_time": LATER.isoformat(), "net_score": 2}]}]
        for changes in cases:
            item = reviewed()
            item["weighting"]["overrides"].update(changes)
            row = _summary(item, START, LATER)
            self.assertIsNone(row["override"])
            self.assertEqual(row["verdict"], "mixed")
        legacy = _summary(saved(weighting=None, overall={"verdict": "mixed"}), START, LATER)
        self.assertIsNone(legacy["weights"])
        self.assertIsNone(legacy["override"])

    def test_malformed_core_record_does_not_erase_another_review(self):
        bad = reviewed()
        bad["weighting"]["score"] = True
        with patch("performance.iter_records", return_value=[bad, reviewed()]), patch(
                "performance.price_outcomes", return_value={}):
            result = build_report("setup", START.date(), LATER.date(), LATER)
        self.assertEqual(result["skipped"]["invalid"], 1)
        self.assertEqual(len(result["rows"]), 1)
        self.assertEqual(result["rows"][0]["override"]["severity"], "cap")
