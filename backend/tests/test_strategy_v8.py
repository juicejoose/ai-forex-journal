"""Widened RSI MA bands and compatibility with previously scored trades."""
import unittest

from tests.test_strategy_rules import scoring_snapshot
from tests.test_strategy_v5 import set_values
from market.strategy_rules import RSI_PROXIMITY_RULE_SET_ID, evaluate_strategy


class WidenedRsiTests(unittest.TestCase):
    def setUp(self):
        self.snapshot = scoring_snapshot()

    def test_unrounded_thresholds_and_three_reading_trends(self):
        cases = [
            ([38, 37, 36], "oversold", 1, 0),
            ([39, 38, 36.000001], "falling", 0, 0.5),
            ([42, 41, 40], "falling", 0, 0.5),
            ([42, 41, 40.000001], "falling", 0, 1),
            ([37, 38, 39], "rising", 1, 0),
            ([57, 58, 59.999999], "rising", 1, 0),
            ([58, 59, 60], "rising", 0.5, 0),
            ([61, 62, 63.999999], "rising", 0.5, 0),
            ([62, 63, 64], "overbought", 0, 1),
            ([64, 63, 62], "falling", 0, 1),
            ([59, 60, 60], "mixed_or_flat", 0, 0),
            ([41, 39, 40], "mixed_or_flat", 0, 0),
            ([None, None, 36], "oversold", 1, 0),
            ([None, None, 64], "overbought", 0, 1),
            ([None, None, 60], "unavailable", 0, 0),
            ([None, None, 40], "unavailable", 0, 0),
        ]
        for readings, basis, bull, bear in cases:
            with self.subTest(readings=readings):
                set_values(self.snapshot, "rsi14_sma14", readings)
                result = evaluate_strategy(self.snapshot)["candles"][0]["factors"][2]
                self.assertEqual(result["rsi_signal"]["basis"], basis)
                self.assertEqual((result["bullish_points"], result["bearish_points"]), (bull, bear))
                self.assertEqual(result["rsi_signal"]["reduced"], 0.5 in (bull, bear))

    def test_same_candles_keep_v7_scores_and_other_factors(self):
        set_values(self.snapshot, "rsi14_sma14", [58, 59, 60, 61, 62, 63, 64, 65])
        old = evaluate_strategy(self.snapshot, RSI_PROXIMITY_RULE_SET_ID)
        current = evaluate_strategy(self.snapshot)
        self.assertEqual(current["rule_set"]["version"], 8)
        self.assertEqual(old["candles"][0]["factors"][2]["bearish_points"], 1)
        self.assertEqual(current["candles"][0]["factors"][2]["bullish_points"], 0.5)
        for old_row, new_row in zip(old["candles"], current["candles"]):
            for index in (0, 1, 3):
                self.assertEqual(old_row["factors"][index], new_row["factors"][index])
        self.assertAlmostEqual(current["summary"]["net_score"] - old["summary"]["net_score"], 1)
