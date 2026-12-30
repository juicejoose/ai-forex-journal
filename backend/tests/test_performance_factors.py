"""The dashboard should only describe evidence saved with the assessment."""
from copy import deepcopy
from unittest import TestCase

from performance_factors import project_factors


END = "2026-10-22T21:00:00+00:00"
REVIEW = {"cutoff_at": "2026-10-22T21:15:00+00:00", "data_through": END}


def candle():
    def factor(key, outcome, bull=0, bear=0, **detail):
        return dict(factor_id=key, outcome=outcome, bullish_points=bull, bearish_points=bear, **detail)

    return {"open_time": "2026-10-22T17:00:00+00:00", "close_time": END, "net_score": -2,
            "direction": "bearish", "factors": [
                factor("ema_sma", "bearish", bear=2),
                factor("momentum", "bullish", bull=0.5, momentum_change={"pace": "slowing"}),
                factor("rsi_extreme", "bearish", bear=0.5),
                factor("two_closes_ema", "neutral")]}


def weights(**changes):
    return {"version": 1, "side": "short", "through": END, "components": [
        {"key": "latest", "points": 12}, {"key": "structure", "points": 15},
        {"key": "zones", "points": -12, "event": "rejection"},
        {"key": "daily", "points": 0}, {"key": "weekly", "points": None}], **changes}


class PerformanceFactorsTests(TestCase):
    def test_setup_latest_factors_survive_without_newer_weighting(self):
        snap = {**REVIEW, "entry": {"direction": "long"},
                "rule_evaluation": {"candles": [{"net_score": 5}, candle()], "summary": {"net_score": 3}},
                "forming_candle": {"if_closed_now": {"net_score": 4}}}
        self.assertEqual(project_factors(snap, None), {
            "ema_sma": -2, "momentum": 0.5, "pace": "slowing", "rsi_extreme": -0.5,
            "two_closes_ema": 0, "net": -2})

    def test_short_trade_inverts_market_scores_once_and_preserves_relative_components(self):
        snap = {**REVIEW, "trade": {"direction": "short"}, "latest": candle(),
                "entry_score": {"net_score": 5}, "review_observations": "Private notes"}
        weighting = weights()
        original = deepcopy((snap, weighting))
        self.assertEqual(project_factors(snap, weighting), {
            "ema_sma": 2, "momentum": -0.5, "pace": "slowing", "rsi_extreme": 0.5, "net": 2,
            "two_closes_ema": 0, "structure": 15, "zones": -12, "event": "rejection", "daily": 0})
        self.assertEqual(original, (snap, weighting))

    def test_bad_or_partial_evidence_is_never_counted_as_neutral(self):
        row = candle()
        row["factors"][0]["outcome"] = "unavailable"
        row["factors"][1]["bullish_points"] = True
        row["factors"].append(row["factors"][2])
        snap = {**REVIEW, "trade": {"direction": "long"}, "latest": row}
        self.assertEqual(project_factors(snap, None), {"two_closes_ema": 0})
        row.update(candle(), net_score=float("nan"))
        self.assertNotIn("net", project_factors(snap, None))
        row.update(net_score=1)
        self.assertNotIn("net", project_factors(snap, None))

    def test_missing_coverage_stale_and_forming_candles_are_excluded(self):
        snap = {**REVIEW, "trade": {"direction": "short"}, "latest": candle()}
        for bad in ({"cutoff_at": candle()["open_time"]}, {"covers_latest_close": False}, {"latest": None},
                    {"latest": dict(candle(), complete=False)}, {"latest": dict(candle(), close_time=REVIEW["cutoff_at"])},
                    {"latest": dict(candle(), open_time=END)}, {"latest": {"factors": []}}):
            self.assertEqual(project_factors({**snap, **bad}, None), {})
        for bad in ({"version": 2}, {"through": snap["cutoff_at"]}, {"side": "long"}, {"limitation": "no_new_close"}):
            self.assertEqual(project_factors(snap, weights(**bad)), project_factors(snap, None))

    def test_zone_events_come_from_the_saved_component_only(self):
        snap = {**REVIEW, "trade": {"direction": "short"}, "zones": [{"patterns": {"status": "covered"}}]}
        for event, points in (("opposed", 0), ("no_match", 0), ("breakout", -10), ("retest_held", 15)):
            part = {"key": "zones", "points": points, "event": event}
            self.assertEqual(project_factors(snap, weights(components=[part])), {"zones": points, "event": event})
            self.assertEqual(project_factors(snap, weights(components=[part, part])), {})
        for part in ({"points": 0, "event": "rejection"}, {"points": None}, {"points": 1, "event": "invented"}):
            self.assertEqual(project_factors(snap, weights(components=[{"key": "zones", **part}])), {})
