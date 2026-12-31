"""Completed H4 role transitions, separate from the original scored pattern rules."""
from copy import deepcopy
from datetime import datetime, timedelta
from unittest import TestCase

from market.zone_review import capture_zone_history, zone_review_context
from market.zone_roles import analyze_zone_roles
from tests.test_zone_history import START, candle
from tests.test_zone_patterns import mirror, zone
from tests.test_today import instant

ABOVE = (1.1015, 1.1030, 1.1020)
BELOW = (1.0980, 1.0998, 1.0990)
FROM_BELOW = (1.0980, 1.1000, 1.0995)
FROM_ABOVE = (1.1010, 1.1020, 1.1015)
INSIDE = (1.0997, 1.1012, 1.1005)


def bars(*values):
    return [candle(i, *triple) for i, triple in enumerate(values)]


def end(row):
    return datetime.fromisoformat(row["close_time"])


def replay(source, kind="support", cutoff=None, **changes):
    return analyze_zone_roles(zone(kind=kind, **changes), source, cutoff or end(source[-1]))


class RoleTests(TestCase):
    def test_both_directions_require_distinct_completed_break_and_hold(self):
        rows = bars(ABOVE, FROM_BELOW, FROM_BELOW, BELOW, FROM_BELOW)
        for source, original, new in [(rows, "support", "resistance"), (mirror(rows), "resistance", "support")]:
            with self.subTest(original=original):
                before = deepcopy(source)
                pending = replay(source, original, end(source[1]))
                self.assertEqual((pending["state"], pending["role"], pending["bars_since_break"]),
                                 ("potential", new, 0))
                self.assertEqual([event["kind"] for event in pending["events"]], ["break"])
                result = replay(source, original)
                self.assertEqual(result["original_role"], original)
                self.assertEqual((result["state"], result["role"]), ("confirmed", new))
                self.assertEqual(result["since"], source[2]["close_time"])
                self.assertEqual([event["kind"] for event in result["events"]],
                                 ["break", "held_retest", "rejection"])
                self.assertEqual(source, before)

    def test_wick_and_edge_close_are_not_breaks_and_inside_does_not_restart_the_clock(self):
        rows = bars(ABOVE, (1.099, 1.102, 1.1015), (1.099, 1.102, 1.1000),
                    BELOW, INSIDE, BELOW, FROM_BELOW)
        self.assertEqual(replay(rows[:3])["events"], [])
        result = replay(rows)
        self.assertEqual([(e["kind"], e["bars_since_break"]) for e in result["events"]],
                         [("break", 0), ("held_retest", 3)])

    def test_window_ends_only_for_scored_patterns(self):
        for n in (6, 7, 14):
            with self.subTest(n=n):
                source = bars(ABOVE, BELOW, *([BELOW] * (n-1)), FROM_BELOW)
                selected = zone(kind="support")
                capture_zone_history(selected, source, end(source[-1]))
                self.assertEqual(selected["kind"], "support")
                self.assertEqual(selected["patterns"]["breakouts"][0]["status"], "held" if n == 6 else "expired")
                roles = selected["role_history"]
                self.assertEqual(roles["state"], "confirmed")
                self.assertEqual(roles["events"][-1]["kind"], "held_retest" if n == 6 else "late_retest")
                self.assertEqual(roles["events"][-1]["bars_since_break"], n)
                self.assertEqual(selected["patterns"]["counts"]["retest_held"], int(n == 6))

    def test_reclaim_restores_previous_role_but_a_new_break_after_a_hold_must_be_retested(self):
        source = bars(ABOVE, BELOW, *([BELOW] * 7), INSIDE, ABOVE, BELOW, FROM_BELOW,
                      ABOVE, BELOW, ABOVE, FROM_ABOVE)
        reclaimed = replay(source[:11])
        self.assertEqual((reclaimed["state"], reclaimed["role"]), ("reclaimed", "support"))
        self.assertEqual([e["kind"] for e in reclaimed["events"]], ["break", "reclaim"])
        self.assertEqual(replay(source[:14])["state"], "potential")
        self.assertEqual(replay(source[:15])["role"], "resistance")
        result = replay(source)
        self.assertEqual((result["state"], result["role"]), ("confirmed", "support"))
        self.assertEqual([e["kind"] for e in result["events"][-4:]],
                         ["break", "reclaim", "break", "held_retest"])

    def test_ignores_forming_candles_and_unavailable_history(self):
        source = bars(ABOVE, BELOW, FROM_BELOW)
        self.assertEqual(replay(source, origin_at=None)["status"], "not_requested")
        self.assertEqual(replay(source, origin_at=source[-1]["close_time"])["events"], [])
        self.assertEqual(replay(source, origin_at=(START + timedelta(minutes=1)).isoformat())["events"], [])
        source[-1]["complete"] = False
        cutoff = end(source[-1]) - timedelta(seconds=1)
        self.assertEqual(replay(source, cutoff=cutoff), replay(source[:2], cutoff=cutoff))
        self.assertEqual(replay(source)["state"], "unknown")
        self.assertEqual(replay(source)["status"], "partial_history")

    def test_data_gaps_interrupt_candidates_but_a_scheduled_weekend_does_not(self):
        interrupted = bars(ABOVE, BELOW, BELOW, FROM_BELOW, BELOW)
        result = replay(interrupted[:2] + interrupted[3:])
        self.assertEqual(result["state"], "unknown")
        self.assertEqual([e["kind"] for e in result["events"]], ["break", "gap"])
        friday = instant("2026-10-23T09:00:00")
        sunday = instant("2026-10-25T17:00:00")
        weekend = [candle(0, *ABOVE, start=friday), candle(1, *BELOW, start=friday),
                   candle(0, *FROM_BELOW, start=sunday)]
        held = replay(weekend, origin_at=friday.isoformat())
        self.assertEqual(held["state"], "confirmed")
        self.assertEqual(held["events"][-1]["bars_since_break"], 1)

    def test_ai_boundary_is_causal_and_context_is_bounded_even_after_many_tests(self):
        source = bars(ABOVE, BELOW, FROM_BELOW, *([BELOW, FROM_BELOW] * 5))
        selected = zone(kind="support")
        capture_zone_history(selected, source, end(source[-1]))
        def review(boundary):
            return zone_review_context(selected, source, boundary, periods=("through_entry", "since_entry"),
                                       anchor="last_visit_through_entry")
        frozen = deepcopy(selected)
        for index, state in [(0, "original"), (1, "potential"), (2, "confirmed")]:
            roles = review(end(source[index]))["role_history"]
            self.assertEqual(roles["at_boundary"]["state"], state)
            self.assertEqual(roles["event_count"], 7)
            self.assertEqual(len(roles["recent_events"]), 5)
            self.assertNotIn("events", roles)
        self.assertEqual(selected, frozen)
        del selected["role_history"]
        self.assertNotIn("role_history", review(end(source[1])))
