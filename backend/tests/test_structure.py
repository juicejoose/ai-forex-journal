"""Saved H4 structure is causal, bounded and independent of the proposed side."""
from copy import deepcopy
from datetime import datetime, timedelta
import unittest

from market.review_context import market_context
from tests.test_review_market_context import candles, context


def swings(count=21, *, down=False):
    rows = candles(count)
    rows[2]["high"], rows[10]["high"] = 1.11, 1.12
    rows[6]["low"], rows[14]["low"] = 1.08, 1.09
    if down:
        for bar in rows:
            bar["low"], bar["high"] = round(2.2 - bar["high"], 5), round(2.2 - bar["low"], 5)
    return rows


def close_at(bar, price):
    bar.update(close=price, high=max(bar["high"], price), low=min(bar["low"], price))


class StructureTests(unittest.TestCase):
    def test_close_beyond_a_known_swing_is_classified_against_the_prior_trend(self):
        for down, price, kind, level in [(False, 1.12001, "bos", 1.12), (False, 1.08999, "choch", 1.09),
                                         (True, 1.07999, "bos", 1.08), (True, 1.11001, "choch", 1.11)]:
            with self.subTest(down=down, price=price):
                rows = swings(18, down=down)
                close_at(rows[-1], price)
                result = context(rows)["structure"]
                self.assertEqual(result["break_count"], 1)
                event = result["breaks"][0]
                self.assertEqual(event["kind"], kind)
                self.assertEqual(event["direction"], "up" if price > level else "down")
                self.assertEqual(event["level"], level)
                self.assertEqual(event["prior_direction"], "falling" if down else "rising")
                index = 10 if kind == "bos" else 14
                self.assertEqual(event["swing_close"], rows[index]["close_time"])
                self.assertEqual(event["confirmed_at"], rows[index+2]["close_time"])
                self.assertEqual(event["break_close"], rows[-1]["close_time"])
                self.assertEqual(event["bars_ago"], 0)
                self.assertEqual(result["direction"], event["prior_direction"])

    def test_wicks_and_equal_closes_do_not_break_and_each_level_only_breaks_once(self):
        rows = swings(22)
        rows[17].update(high=1.12010, close=1.12)
        rows[18].update(low=1.08990, close=1.09)
        self.assertEqual(context(rows[:19])["structure"]["breaks"], [])
        close_at(rows[19], 1.121)
        close_at(rows[21], 1.122)
        value = context(rows)["structure"]
        self.assertEqual(value["break_count"], 1)
        self.assertEqual(value["breaks"][0]["bars_ago"], 2)
        self.assertEqual(value["breaks"][0]["break_close"], rows[19]["close_time"])

    def test_new_confirmed_swings_rearm_and_only_three_recent_breaks_are_saved(self):
        rows = candles(44)
        for step in range(5):
            peak = 2 + 8 * step
            rows[peak]["high"] = 1.11 + step * .005
            rows[peak + 4]["low"] = 1.08 + step * .002
            if step >= 2:
                close_at(rows[peak], rows[peak - 8]["high"] + .001)
        close_at(rows[42], 1.131)
        value = context(rows)["structure"]
        self.assertEqual(value["break_count"], 4)
        self.assertEqual([e["break_close"] for e in value["breaks"]],
                         [rows[i]["close_time"] for i in (26, 34, 42)])
        self.assertEqual(context(rows[:34])["structure"]["break_count"], 2)

    def test_mixed_unknown_or_only_just_confirmed_direction_cannot_label_a_break(self):
        rows = swings(18)
        rows[14]["low"] = 1.07
        close_at(rows[17], 1.125)
        self.assertEqual(context(rows)["structure"]["breaks"], [])
        rows = swings(18)
        close_at(rows[16], 1.125)
        close_at(rows[17], 1.126)
        self.assertEqual(context(rows[:16])["structure"]["direction"], None)
        self.assertEqual(context(rows)["structure"]["direction"], "rising")
        self.assertEqual(context(rows)["structure"]["breaks"], [])

    def test_freshness_and_persistence_count_closed_bars_and_consecutive_moves(self):
        bars = swings(35)
        bars[18]["high"], bars[22]["low"] = 1.13, 1.092
        bars[26]["high"], bars[30]["low"] = 1.14, 1.094
        def read(n):
            return context(bars[:n])["structure"]
        self.assertIsNone(read(16)["persistence"])
        self.assertEqual(read(17)["persistence"]["strength"], "emerging")
        self.assertEqual(read(17)["highs"][-1]["confirmed_bars_ago"], 4)
        self.assertEqual(read(17)["lows"][-1]["confirmed_bars_ago"], 0)
        self.assertEqual(read(21)["persistence"], {"high_steps": 2, "low_steps": 1, "strength": "emerging"})
        self.assertEqual(read(25)["persistence"]["strength"], "established")
        self.assertEqual(read(33)["persistence"], {"high_steps": 3, "low_steps": 3, "strength": "persistent"})
        bars[30]["low"] = 1.092
        self.assertEqual(read(33)["lows"][-1]["comparison"], "equal")
        self.assertIsNone(read(33)["persistence"])

    def test_atr_baseline_precedes_all_six_candles_and_includes_wicks_at_the_limit(self):
        bars = candles(21)
        bars[-6]["high"] = 1.103
        check = context(bars)["structure"]["range_check"]
        self.assertEqual(check["baseline_end"], bars[-7]["close_time"])
        self.assertEqual(check["start"], bars[-6]["open_time"])
        self.assertEqual(check["end"], bars[-1]["close_time"])
        self.assertEqual((check["range_pips"], check["prior_atr_pips"], check["limit_pips"]), (40, 20, 40))
        self.assertTrue(check["possible_range"])
        bars[-1]["low"] -= .00001
        after = context(bars)["structure"]["range_check"]
        self.assertEqual(after["limit_pips"], 40)
        self.assertFalse(after["possible_range"])
        self.assertIsNone(context(bars[1:])["structure"]["range_check"])
        for bar in bars[:-6]:
            bar.update(high=1.1, low=1.1)
        self.assertIsNone(context(bars)["structure"]["range_check"])

    def test_gaps_forming_and_future_bars_never_create_evidence(self):
        rows = swings(24)
        close_at(rows[17], 1.13)
        original = deepcopy(rows)
        stamp = rows[16]["close_time"]
        saved = market_context({"data_through": rows[-1]["close_time"], "cutoff_at": stamp,
                                "source_candles": rows}, {})
        self.assertEqual(saved, context(rows[:17]))
        self.assertEqual(rows, original)
        self.assertEqual(saved["structure"]["breaks"], [])
        rows[17]["complete"] = False
        value = context(rows)["structure"]
        self.assertEqual(value["bars"], 6)
        self.assertIsNone(value["range_check"])
        self.assertEqual(value["breaks"], [])
        # The cutoff is inside the last bar, so even its final high cannot be known.
        inside = (datetime.fromisoformat(rows[-1]["close_time"]) - timedelta(hours=2)).isoformat()
        self.assertEqual(context(rows, inside)["structure"]["bars"], 0)
