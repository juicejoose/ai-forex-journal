"""Completed H4 contact geometry and sustained testing are descriptive only."""
from datetime import datetime, timedelta
from unittest import TestCase

from market.zone_history import analyze_zone_history, history_summary
from tests.test_today import instant
from tests.test_zone_history import START, candle, zone


def history(rows, **changes):
    return analyze_zone_history(zone(**changes), rows, datetime.fromisoformat(rows[-1]["close_time"]))


def contact(i):
    return candle(i, 1.1008, 1.1015, 1.1012)


class ZoneTestingTests(TestCase):
    def test_exact_edges_interior_and_both_edges_are_distinct(self):
        rows = [candle(0, 1.099, 1.100, 1.0995), candle(1, 1.101, 1.102, 1.101),
                candle(2, 1.099, 1.10001, 1.10001), contact(3),
                candle(4, 1.1002, 1.1008, 1.1004), candle(5, 1.100, 1.101, 1.1007),
                candle(6, 1.099, 1.102, 1.1018)]
        saved = history(rows)
        testing = saved["testing"]
        self.assertEqual(testing["version"], "zone_testing_v1")
        self.assertEqual(testing["counts"], {"touch": 2, "penetration": 3, "full_span": 2, "line_cross": 0})
        self.assertEqual(sum(testing["counts"].values()), saved["overlap_candles"])
        contacts = testing["candles"]
        self.assertEqual([c["kind"] for c in contacts], ["touch"]*2 + ["penetration"]*3 + ["full_span"]*2)
        self.assertEqual([c["overlap_pips"] for c in contacts], [0, 0, 0.1, 2, 6, 10, 10])
        self.assertEqual([c["overlap_percent"] for c in contacts], [0, 0, 1, 20, 60, 100, 100])
        self.assertEqual([c["close_position"] for c in contacts], ["below", "inside", "inside", "above",
                                                                  "inside", "inside", "above"])
        for item, row in zip(contacts, rows, strict=True):
            for key in ("open_time", "close_time", "low", "high", "close"):
                self.assertEqual(item[key], row[key])
        self.assertNotIn("testing", history_summary(saved))

    def test_single_price_level_requires_a_strict_straddle_to_cross(self):
        rows = [candle(0, 1.099, 1.100, 1.099), candle(1, 1.100, 1.101, 1.100),
                candle(2, 1.099, 1.101, 1.100), candle(3, 1.100, 1.100, 1.100)]
        testing = history(rows, upper="1.10000")["testing"]
        self.assertEqual([c["kind"] for c in testing["candles"]], ["touch", "touch", "line_cross", "touch"])
        for item in testing["candles"]:
            self.assertIsNone(item["overlap_pips"])
            self.assertIsNone(item["overlap_percent"])

    def test_sustained_starts_at_third_completed_contact_and_counts_once_per_visit(self):
        rows = [contact(i) for i in range(8)]
        rows[4] = candle(4, 1.11, 1.12, 1.115)
        before = history(rows[:2])["testing"]
        self.assertEqual(before["sustained_visits"], 0)
        result = history(rows)["testing"]
        self.assertEqual((result["sustained_after"], result["sustained_visits"]), (3, 2))
        contacts = result["candles"]
        self.assertEqual(contacts[:2], before["candles"])
        self.assertEqual([c["visit_id"] for c in contacts], ["Z1-V1"]*4 + ["Z1-V2"]*3)
        self.assertEqual([c["index_in_visit"] for c in contacts], [1, 2, 3, 4, 1, 2, 3])
        self.assertEqual([c["sustained"] for c in contacts], [False, False, True, True, False, False, True])

    def test_missing_or_incomplete_bars_cannot_join_a_visit(self):
        rows = [contact(0), contact(1), contact(3)]
        missing = history(rows)
        self.assertEqual(missing["status"], "partial_history")
        self.assertEqual([c["index_in_visit"] for c in missing["testing"]["candles"]], [1, 2, 1])
        unfinished = {**contact(2), "complete": False, "low": "unavailable"}
        self.assertEqual(history([*rows[:2], unfinished, rows[2]])["testing"], missing["testing"])
        future = {**contact(4), "high": "unavailable"}
        cutoff = datetime.fromisoformat(rows[-1]["close_time"])
        self.assertEqual(analyze_zone_history(zone(), rows + [future], cutoff)["testing"], missing["testing"])

    def test_scheduled_weekend_keeps_one_visit_across_dst(self):
        friday, sunday = instant("2026-10-30T09:00:00"), instant("2026-11-01T17:00:00")
        rows = [candle(i, 1.099, 1.100, 1.100, start=day) for i, day in [(0, friday), (1, friday), (0, sunday)]]
        testing = history(rows, origin_at=friday.isoformat())["testing"]
        self.assertEqual(testing["sustained_visits"], 1)
        self.assertTrue(testing["candles"][-1]["sustained"])

    def test_unavailable_is_distinct_from_no_contact_and_origin_excludes_partial_bars(self):
        self.assertNotIn("testing", history([contact(0)], origin_at=None))
        self.assertNotIn("testing", analyze_zone_history(zone(), [], START))
        origin = (START + timedelta(minutes=1)).isoformat()
        rows = [contact(0), candle(1, 1.098, 1.099, 1.099), candle(2, 1.102, 1.103, 1.103)]
        testing = history(rows, origin_at=origin)["testing"]
        self.assertEqual(testing["candles"], [])
        self.assertEqual(sum(testing["counts"].values()), 0)
        self.assertEqual(testing["sustained_visits"], 0)
