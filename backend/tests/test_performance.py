"""Check that the dashboard reports saved judgments and never selects by outcome."""
from datetime import timedelta
from unittest import TestCase
from unittest.mock import patch

from performance import build_report, _summary
from tests.test_performance_prices import START, LATER


def saved(**changes):
    stamp = START.isoformat()
    row = dict(review_id="a", group_id="group", subject_id="setup", side="long", title="Test",
               reference={"time": stamp, "basis": "quote_midpoint", "value": 1.1},
               cutoff_at=stamp, data_through=stamp, assessed_at=(START + timedelta(minutes=1)).isoformat(),
               mode="live", revised=False, exit_at=None, strategy_version=8,
               weighting={"version": 1, "side": "long", "through": stamp, "score": 67,
                          "verdict": "strongly_supported", "overrides": {
                              "version": 1, "triggers": ["critical_zone"], "one_step": "supported",
                              "final_verdict": "mixed"}},
               overall={"verdict": "mixed", "second_opinion": {"would_downgrade": True}})
    return {**row, **changes}


class PerformanceTests(TestCase):
    def test_official_cap_is_distinct_from_ai_single_step_and_missing_opinions(self):
        row = _summary(saved(), START, LATER)
        self.assertEqual((row["baseline"], row["verdict"], row["advisory"]),
                         ("strongly_supported", "mixed", "supported"))
        self.assertEqual(row["score"], 67)
        same = saved(overall={"verdict": "mixed", "second_opinion": {"would_downgrade": False}})
        self.assertEqual(_summary(same, START, LATER)["advisory"], "strongly_supported")
        no_opinion = saved(overall={"verdict": "mixed"})
        self.assertIsNone(_summary(no_opinion, START, LATER)["advisory"])
        old = saved(weighting=None, overall={"verdict": "mixed"})
        self.assertEqual(_summary(old, START, LATER)["method"], "legacy")

    def test_timing_requires_forward_inputs_and_completion_by_first_open(self):
        first = START + timedelta(hours=2)
        for reason, changes in [
            ("forward", {"assessed_at": first.isoformat()}),
            ("late", {"assessed_at": (first + timedelta(microseconds=1)).isoformat()}),
            ("revised", {"revised": True}),
            ("already_exited", {"exit_at": START.isoformat()}),
            ("historical", {"mode": "historical"}),
        ]:
            with self.subTest(reason=reason):
                self.assertEqual(_summary(saved(**changes), START, LATER)["timing"], reason)

    def test_invalid_verdict_or_reference_never_enters_market_request(self):
        mismatch = saved()
        mismatch["weighting"]["side"] = "short"
        future = saved()
        future["reference"]["time"] = LATER.isoformat()
        records = [None, mismatch, future, saved(overall={"verdict": "supported"}),
                   saved(overall=None), saved(overall={"verdict": "insufficient_evidence"})]
        with patch("performance.iter_records", return_value=records), patch("performance.price_outcomes") as prices:
            report = build_report("setup", START.date(), LATER.date(), LATER)
        prices.assert_called_once_with([], LATER)
        self.assertEqual(report["skipped"], {"invalid": 4, "no_verdict": 1, "insufficient": 1})
        self.assertEqual(report["rows"], [])

    def test_repeated_assessments_order_by_completion_even_if_prices_are_unavailable(self):
        records = [saved(review_id="late", assessed_at=(START + timedelta(minutes=45)).isoformat()), saved()]
        with patch("performance.iter_records", return_value=records), patch("performance.price_outcomes", return_value={}):
            rows = build_report("trade", START.date(), LATER.date(), LATER)["rows"]
        self.assertEqual([item["review_id"] for item in rows], ["a", "late"])
        self.assertTrue(all(point["status"] == "unavailable" for item in rows for point in item["checkpoints"]))
