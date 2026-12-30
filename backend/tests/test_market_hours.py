"""OANDA holiday regression tests. All prices and the review clock are local fixtures."""
from datetime import date, datetime, timedelta
from unittest import TestCase
from unittest.mock import patch

from journals import date_range
from journals.grounding import build_evidence_catalog
from journals.scored_journal import build_summary_context
from market import data as md, hours, today
from market.strategy_rules import _consecutive
from market.zone_history import analyze_zone_history
from market.zone_patterns import analyze_zone_patterns
from setups import evidence, ai
from setups.models import SetupInput
from tests.test_custom_range import range_payload
from tests.test_review_market_context import candles, context
from tests.test_setup_evaluator import inputs
from tests.test_today import instant
from trades.analysis import latest_scheduled_close
from trades.timeline import build_timeline
from tests.test_trade_timeline import record

CHRISTMAS = date(2026, 12, 25)
EVE = instant("2026-12-24T17:00")
HOLIDAY = instant("2026-12-25T01:22")
REOPEN = instant("2026-12-27T17:00")


class Clock(datetime):
    @classmethod
    def now(cls, tz=None):
        return instant("2027-01-06T12:00").astimezone(tz)


def christmas_feed():
    payload = range_payload(date(2026, 12, 30))
    # Deliberately exclude the six absent buckets without using calendar logic under test.
    payload["candles"] = [r for r in payload["candles"] if not EVE <= datetime.fromisoformat(r["time"]) < REOPEN]
    return payload


class MarketHoursTests(TestCase):
    def test_early_close_late_open_and_adjacent_weekend(self):
        self.assertIsNone(hours.closure_at(EVE - timedelta(seconds=61)))
        for t in (EVE - timedelta(minutes=1), HOLIDAY, REOPEN, REOPEN + timedelta(minutes=4)):
            closure = hours.closure_at(t)
            self.assertEqual(closure["name"], "Christmas Day")
            self.assertEqual(closure["last_session"], "2026-12-24")
            self.assertEqual(closure["reopens_at"], "2026-12-27T17:05:00-05:00")
        self.assertIsNone(hours.closure_at(REOPEN + timedelta(minutes=5)))
        self.assertEqual(hours.next_open(EVE), REOPEN)
        self.assertEqual(hours.previous_close(REOPEN), EVE)
        self.assertEqual(list(hours.scheduled_bars(EVE, REOPEN)), [])
        self.assertEqual(list(hours.scheduled_bars(EVE - hours.H4, REOPEN + hours.H4)), [EVE - hours.H4, REOPEN])
        self.assertTrue(hours.is_session(date(2026, 11, 26)))  # US Thanksgiving, regular FX hours
        self.assertIsNone(hours.closure_at(instant("2026-11-26T13:00")))

    def test_midweek_holiday_and_new_year_turn(self):
        for start, opened in [("2025-12-24", "2025-12-25"), ("2025-12-31", "2026-01-01"),
                              ("2026-12-31", "2027-01-03")]:
            first, following = [instant(day + "T17:00") for day in (start, opened)]
            self.assertEqual(hours.next_open(first), following)
            self.assertEqual(latest_scheduled_close(following + timedelta(hours=3)), first)
            self.assertEqual(latest_scheduled_close(following + hours.H4), following + hours.H4)
            self.assertIsNotNone(hours.closure_at(following + timedelta(minutes=4)))
            self.assertIsNone(hours.closure_at(following + timedelta(minutes=5)))

    def test_holiday_view_uses_last_complete_session_and_preserves_real_gaps(self):
        payload = christmas_feed()
        with patch.object(md, "_fetch_candles", return_value=payload):
            view = today.build_today_view(HOLIDAY)
            self.assertEqual(view["market_state"], "holiday_closed")
            self.assertEqual(view["journal_date"], "2026-12-24")
            self.assertEqual(view["next_open"], "2026-12-27T17:05:00-05:00")
            snap = view["market_data"]
            self.assertEqual(snap["data_through"], EVE.isoformat())
            self.assertEqual(len(build_evidence_catalog(snap, allow_partial=True)), 6)
            self.assertEqual(build_summary_context(snap, view["rule_evaluation"])["market_closure"], view["market_closure"])
            self.assertTrue(all(row["status"] == "completed" for row in view["slots"]))
            self.assertEqual(today.build_today_view(REOPEN + timedelta(minutes=5))["session"]["candle_count"], 0)
            first = today.build_today_view(REOPEN + hours.H4)
            self.assertEqual(first["session"]["candle_count"], 1)
            self.assertEqual(first["rule_evaluation"]["summary"]["unavailable_factors"], 0)
            payload["candles"] = [r for r in payload["candles"] if r["time"] != (EVE - hours.H4).isoformat()]
            with self.assertRaisesRegex(md.MarketDataError, "should have closed"):
                today.build_today_view(HOLIDAY)

    def test_setup_live_historical_and_first_reopened_candle(self):
        with patch.object(md, "_fetch_candles", return_value=christmas_feed()), patch.object(md, "datetime", Clock), \
                patch.object(evidence, "datetime", Clock), patch.object(evidence, "fetch_quote") as quote:
            for when in (HOLIDAY, REOPEN + timedelta(hours=1)):
                snap = evidence.build_setup_snapshot(SetupInput(**inputs(as_of=when.isoformat())))
                self.assertEqual(snap["data_through"], EVE.isoformat())
                self.assertEqual(snap["prior_session_context"], when > REOPEN)
                self.assertTrue(all(datetime.fromisoformat(c["close_time"]) <= EVE for c in snap["source_candles"]))
            with patch.object(Clock, "now", return_value=HOLIDAY):
                live = evidence.build_setup_snapshot(SetupInput(**inputs(mode="live", as_of=None, include_quote=True)))
            quote.assert_not_called()
            self.assertEqual(live["reference_price"]["basis"], "last_completed_close")
            self.assertIsNone(live["forming_candle"])
            live["catalog"] = ai.build_catalog(live)
            self.assertEqual(ai.ai_input(live)["market_closure"]["name"], "Christmas Day")

    def test_journals_and_range_skip_only_known_closures(self):
        with patch.object(md, "_fetch_candles", return_value=christmas_feed()) as fetch, patch.object(date_range, "datetime", Clock):
            with self.assertRaisesRegex(md.MarketDataError, "Christmas Day"):
                md.get_market_data(CHRISTMAS)
            with self.assertRaises(md.MarketDataError):
                date_range.trading_dates(CHRISTMAS, CHRISTMAS)
            fetch.assert_not_called()
            snap = date_range.get_range_market_data(date(2026, 12, 24), date(2026, 12, 28))
            self.assertEqual(snap["range"]["trading_dates"], ["2026-12-24", "2026-12-28"])
            self.assertEqual(snap["range"]["closures"], {"2026-12-25": "Christmas Day"})
            result = date_range.evaluate_range_strategy(snap)
            self.assertEqual(len(result["candles"]), 12)
            self.assertEqual(result["summary"]["unavailable_factors"], 0)
            fetch.return_value["candles"].pop(-18)
            with self.assertRaisesRegex(md.MarketDataError, "missing completed"):
                date_range.get_range_market_data(date(2026, 12, 24), date(2026, 12, 28))

    def test_price_context_uses_short_holiday_week_and_detects_unscheduled_gap(self):
        rows = [r for r in candles(170, date(2026, 12, 28)) if not EVE < datetime.fromisoformat(r["close_time"]) <= REOPEN]
        result = context(rows)
        self.assertEqual(result["volatility"]["bars"], len(rows))
        self.assertEqual(result["daily"]["periods"][-2]["end"], EVE.isoformat())
        self.assertEqual(len(result["weekly"]["periods"]), 3)
        self.assertEqual(result["weekly"]["periods"][-1]["end"], EVE.isoformat())
        self.assertTrue(_consecutive(rows[-7], rows[-6]))
        self.assertFalse(_consecutive(rows[-8], rows[-6]))
        del rows[-7]
        self.assertEqual(context(rows)["volatility"], None)
        self.assertEqual(context(rows)["weekly"]["periods"], [])

    def test_zone_retest_and_trade_chart_bridge_holiday(self):
        rows = [r for r in candles(14, date(2026, 12, 28)) if not EVE < datetime.fromisoformat(r["close_time"]) <= REOPEN]
        rows[1].update(close=1.102, high=1.103)
        rows[2].update(open=1.102, close=1.102, high=1.103, low=1.1007)
        zone = dict(id="Z1", label="Test", kind="resistance", lower="1.1005", upper="1.1010", origin_at=rows[0]["open_time"])
        end = REOPEN + hours.H4
        history = analyze_zone_history(zone, rows, end)
        self.assertEqual(history["gap_count"], 0)
        events = analyze_zone_patterns(zone, rows, end, history)["events"]
        self.assertIn("retest_held", [e["kind"] for e in events])
        with patch.object(md, "_fetch_candles", return_value=christmas_feed()):
            chart = build_timeline(record(entry_at="2026-12-24T10:00:00-05:00"), HOLIDAY)
            self.assertEqual(chart["coverage"]["missing_candle_count"], 0)
            self.assertEqual(chart["coverage"]["forming_count"], 0)
            self.assertEqual(chart["coverage"]["last_candle_close"], EVE.isoformat())
