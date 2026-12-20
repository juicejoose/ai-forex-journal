"""Causal H4, daily and weekly context for both independent reviews."""
import unittest
from datetime import date, datetime, timedelta
from copy import deepcopy

from market.data import CANDLE_DURATION, session_bounds
from market.review_context import market_context


def candles(count=150, end_day=date(2026, 11, 13)):
    bars = []
    day = end_day
    while len(bars) < count:
        if day.weekday() < 5:
            start = session_bounds(day)[0]
            for index in reversed(range(6)):
                opened = start + CANDLE_DURATION * index
                bars.append(dict(open_time=opened.isoformat(), close_time=(opened + CANDLE_DURATION).isoformat(),
                                 open=1.1, close=1.1, high=1.101, low=1.099))
        day -= timedelta(days=1)
    return list(reversed(bars[:count]))


def context(rows, through=None):
    stamp = through or rows[-1]["close_time"]
    return market_context(dict(source_candles=rows, data_through=stamp, cutoff_at=stamp), {})


class ReviewContextTests(unittest.TestCase):
    def test_wilder_smoothing_and_baseline_exclude_the_latest_move(self):
        bars = candles(36)
        self.assertEqual(context(bars)["volatility"]["atr_pips"], 20)
        bars[-1]["high"] += .0014
        v = context(bars)["volatility"]
        self.assertEqual((v["atr_pips"], v["prior_mean_pips"], v["ratio"]), (21, 20, 1.05))
        self.assertIsNone(context(bars[-14:])["volatility"])
        self.assertIsNone(context(bars[-15:])["volatility"]["ratio"])
        # A gap outside the current range must count in true range.
        bars[-1].update(open=1.104, high=1.105, low=1.103, close=1.104)
        self.assertAlmostEqual(context(bars)["volatility"]["atr_pips"], (20 * 13 + 50) / 14, places=3)

    def test_swings_wait_for_confirmation_and_ignore_ties(self):
        bars = candles(18)
        bars[2]["high"], bars[10]["high"] = 1.11, 1.12
        bars[6]["low"], bars[14]["low"] = 1.08, 1.09
        self.assertIsNone(context(bars[:16])["structure"]["direction"])
        result = context(bars[:17])["structure"]
        self.assertEqual(result["direction"], "rising")
        self.assertEqual(result["lows"][-1]["confirmed_at"], bars[16]["close_time"])
        bars[14]["low"] = 1.07
        self.assertEqual(context(bars)["structure"]["direction"], "mixed")
        bars[2]["high"] = 1.13
        self.assertEqual(context(bars)["structure"]["direction"], "falling")
        bars[3]["high"] = bars[2]["high"]
        self.assertIsNone(context(bars)["structure"]["direction"])

    def test_daily_and_weekly_closes_require_complete_sessions_across_dst(self):
        bars = candles()
        for i, row in enumerate(bars):
            row["close"] = 1.1 + i * 0.000001
        value = context(bars)
        self.assertEqual(value["structure"]["bars"], 60)
        self.assertEqual(value["daily"]["direction"], "rising")
        self.assertEqual(value["weekly"]["direction"], "rising")
        weekly = value["weekly"]["periods"]
        self.assertEqual([p["end"] for p in weekly], [bars[i]["close_time"] for i in (-61, -31, -1)])
        self.assertEqual(datetime.fromisoformat(weekly[0]["end"]).hour, 21)
        self.assertEqual(datetime.fromisoformat(weekly[1]["end"]).hour, 22)
        self.assertEqual(context(bars[:-1])["weekly"]["periods"][-1], weekly[-2])
        self.assertEqual(context(bars[:-1])["daily"]["periods"][-1]["end"], bars[-7]["close_time"])
        for row in bars:
            row["close"] = 2.2 - row["close"]
        self.assertEqual(context(bars)["daily"]["direction"], "falling")

    def test_missing_bar_interrupts_continuity_and_incomplete_periods(self):
        for change in ({"complete": False}, {"low": 2}, {"close_time": "2027-01-01T00:00:00Z"}):
            bars = candles()
            bars[-4].update(change)
            value = context(bars)
            self.assertIsNone(value["volatility"])
            self.assertEqual(value["structure"]["bars"], 3)
            self.assertEqual(value["daily"]["periods"], [])
            self.assertEqual(value["weekly"]["periods"], [])

    def test_future_rows_cannot_move_the_window_or_confirm_a_pivot(self):
        rows = candles(340)
        rows[319]["high"] = 1.6
        original = deepcopy(rows)
        self.assertEqual(context(rows, rows[320]["close_time"]), context(rows[:321]))
        self.assertEqual(rows, original)
        self.assertEqual(context(rows, rows[320]["close_time"])["structure"]["highs"], [])
        self.assertEqual(len(context(rows)["structure"]["highs"]), 1)
