"""Monthly journal generation with a temporary database and offline providers."""
import json
import time
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch

import database as db
from journals import month
from journals import schedule
from market import data as market_data
from market.data import MarketDataError
from journals.scored_journal import build_summary_context
from market.strategy_rules import evaluate_strategy
from tests.test_scored_journal import ENTRY, ScoredJournalTestCase, valid_scored_commentary
from tests.test_market_data import FixedDateTime, payload
import main


URL = "/journal/month"
CLOSE = datetime(2026, 10, 20, 21, tzinfo=timezone.utc)
DAY = "2026-10-20"


class Clock(datetime):
    @classmethod
    def now(cls, tz=None):
        return CLOSE.astimezone(tz)


class MonthCase(ScoredJournalTestCase):
    def setUp(self):
        self.enterContext(patch.object(month, "datetime", Clock))
        super().setUp()
        context = build_summary_context(self.snapshot, evaluate_strategy(self.snapshot))
        self.ai.return_value.output_text = json.dumps(valid_scored_commentary(context))

    def start(self, *days):
        response = self.client.post(URL, json={"month": "2026-10", "dates": list(days)})
        self.assertEqual(response.status_code, 202, response.text)
        return response.json()

    def progress(self):
        return self.client.get(URL).json()["batch"]

    def manual(self, day):
        entry = {**ENTRY, "journal_date": day}
        partial = {**self.snapshot, "journal_date": day, "session": {"complete": False}}
        token = db.store_generated_draft(entry, "Earlier review", partial, None)
        db.save_generated_journal(token, "Keep my work")


class MonthTests(MonthCase):
    def setUp(self):
        # Drive claims explicitly to simulate concurrent saves and interrupted work.
        self.enterContext(patch.object(month, "worker", return_value=nullcontext(Mock())))
        super().setUp()

    def test_month_and_calendar_skip_only_closed_fx_sessions(self):
        end = datetime(2027, 1, 8, tzinfo=timezone.utc)
        with db.get_connection() as con:
            dates = month.missing_dates(con, "2026-12", end)
            self.assertIn("2026-12-24", dates)
            self.assertNotIn("2026-12-25", dates)
            self.assertIn("2026-12-31", dates)
            self.assertNotIn("2027-01-01", month.missing_dates(con, "2027-01", end))
            self.assertIn("2026-11-26", month.missing_dates(con, "2026-11", end))
        calendar = self.client.get("/journals/calendar?month=2026-12").json()
        self.assertEqual(calendar["closures"], {"2026-12-25": "Christmas Day"})
        options = self.client.get("/range-journal/options").json()
        self.assertEqual(options["closures"]["2026-12-25"], "Christmas Day")

    def test_preview_weekday_cutoffs_dst_and_any_saved_journal(self):
        self.manual("2026-10-19")
        preview = self.client.get(URL, params={"month": "2026-10"}).json()
        self.assertEqual(preview["dates"], [f"2026-10-{n:02}" for n in
                                          (1, 2, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 20)])
        with db.get_connection() as con:
            self.assertNotIn(DAY, month.missing_dates(con, "2026-10", CLOSE - timedelta(seconds=1)))
            winter = datetime(2026, 11, 2, 22, tzinfo=timezone.utc)
            self.assertEqual(month.missing_dates(con, "2026-11", winter - timedelta(seconds=1)), [])
            self.assertEqual(month.missing_dates(con, "2026-11", winter), ["2026-11-02"])
            self.assertIn("2024-02-29", month.missing_dates(con, "2024-02", CLOSE))
            self.assertEqual(month.missing_dates(con, "9999-12", CLOSE), [])
        for invalid in ("2026-00", "0000-01", "2026-13", "2026-1"):
            self.assertEqual(self.client.get(URL, params={"month": invalid}).status_code, 422)
        self.market.assert_not_called()
        self.ai.assert_not_called()

    def test_confirmation_never_expands_dates_or_runs_two_batches(self):
        self.manual("2026-10-19")
        batch = self.start(DAY, "2026-10-19", "2026-10-18", "2026-10-21", "2026-09-01", DAY)
        self.assertEqual(batch["days"], {DAY: "queued"})
        self.assertEqual(self.client.post(URL, json={"month": "2026-10", "dates": [DAY]}).status_code, 409)
        self.manual(DAY)
        self.assertFalse(month.run_next(main._automatic_draft, CLOSE))
        self.assertEqual(self.progress()["days"], {DAY: "existing"})
        self.assertEqual(self.client.post(URL, json={"month": "2026-10", "dates": [DAY]}).status_code, 409)
        self.market.assert_not_called()

    def test_full_month_preserves_existing_date_and_rerun_is_empty(self):
        self.manual("2026-07-03")
        preview = self.client.get(URL + "?month=2026-07").json()
        self.assertEqual(len(preview["dates"]), 22)
        self.assertNotIn("2026-07-03", preview["dates"])
        body = {"month": preview["month"], "dates": preview["dates"]}
        self.assertEqual(self.client.post(URL, json=body).status_code, 202)

        def session(day):
            with patch.object(market_data, "datetime", FixedDateTime), \
                    patch.object(market_data, "_fetch_candles", return_value=payload(day)):
                return market_data.get_market_data(day)

        self.market.side_effect = session
        for _ in preview["dates"]:
            self.assertTrue(month.run_next(main._automatic_draft, CLOSE))
        self.assertFalse(month.run_next(main._automatic_draft, CLOSE))
        self.assertEqual(self.progress()["days"], dict.fromkeys(preview["dates"], "saved"))
        self.assertEqual(self.client.get(URL + "?month=2026-07").json()["dates"], [])
        self.assertEqual(self.client.post(URL, json=body).status_code, 409)
        calendar = self.client.get("/journals/calendar?month=2026-07").json()
        self.assertEqual(calendar["journal_count"], 23)
        self.assertTrue(all(day["journal_count"] == 1 for day in calendar["days"]))
        self.assertEqual(self.market.call_count, 22)
        self.ai.assert_not_called()

    def test_holiday_failed_day_and_success_are_independent(self):
        self.start("2026-10-16", "2026-10-19", DAY)
        self.market.side_effect = [MarketDataError("Holiday", 422), MarketDataError("Unavailable", 502),
                                   self.snapshot]
        for _ in range(3):
            self.assertTrue(month.run_next(main._automatic_draft, CLOSE))
        self.assertFalse(month.run_next(main._automatic_draft, CLOSE))
        self.assertEqual(self.progress()["days"], {"2026-10-16": "incomplete", "2026-10-19": "failed",
                                                    DAY: "saved"})
        self.ai.assert_not_called()
        self.assertEqual(self.client.get("/journals").json()["total"], 1)

    def test_stop_only_cancels_queued_dates_and_manual_save_during_generation_wins(self):
        batch = self.start("2026-10-19", DAY)
        self.client.post(URL + "/old/stop")
        self.assertEqual(self.progress(), batch)

        def during(day):
            self.assertFalse(month.run_next(main._automatic_draft, CLOSE))
            self.client.post(f"{URL}/{batch['id']}/stop")
            self.manual(day.isoformat())
            return {"entry": {"journal_date": day.isoformat()}, "market_data": {"journal_date": day.isoformat()},
                    "rule_evaluation": {"rule_set": {"id": schedule.RULE_SET_ID}}}

        month.run_next(during, CLOSE)
        self.assertFalse(month.run_next(main._automatic_draft, CLOSE))
        self.assertEqual(self.progress()["days"], {"2026-10-19": "existing", DAY: "stopped"})
        items = self.client.get("/journals").json()["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(db.fetch_journal(items[0]["id"])["edited_draft"], "Keep my work")

    def test_month_already_in_flight_when_auto_save_is_due(self):
        schedule.configure(True, CLOSE - timedelta(seconds=1))
        self.start(DAY)

        def during(day):
            self.assertIsNone(schedule._claim(CLOSE))
            return main._automatic_draft(day)

        month.run_next(during, CLOSE)
        schedule.run_due(main._automatic_draft, CLOSE)
        self.assertEqual(schedule.get_schedule()["last_status"], "existing")
        self.ai.assert_not_called()
        self.assertEqual(self.client.get("/journals").json()["total"], 1)

    def test_auto_save_already_in_flight(self):
        schedule.configure(True, CLOSE - timedelta(seconds=1))
        self.start(DAY)

        def during(day):
            self.assertFalse(month.run_next(main._automatic_draft, CLOSE))
            return main._automatic_draft(day)

        schedule.run_due(during, CLOSE)
        self.assertFalse(month.run_next(main._automatic_draft, CLOSE))
        self.assertEqual(self.progress()["days"], {DAY: "existing"})
        self.ai.assert_not_called()

    def test_restart_continues_queue_without_resending_interrupted_day(self):
        self.start("2026-10-19", DAY)
        self.assertIsNotNone(month._claim(CLOSE))
        schedule.init_schedule()
        self.assertFalse(month.run_next(main._automatic_draft, CLOSE))
        self.assertTrue(month.run_next(main._automatic_draft, CLOSE + schedule.LEASE))
        self.assertEqual(self.progress()["days"], {"2026-10-19": "failed", DAY: "saved"})
        self.ai.assert_not_called()


class MonthWorkerTests(MonthCase):
    def test_worker_saves_calendar_entry_and_leaves_schedule_off(self):
        self.start(DAY)
        deadline = time.monotonic() + 3
        while self.progress()["running"] and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertEqual(self.progress()["days"], {DAY: "saved"})
        self.ai.assert_not_called()
        self.assertFalse(schedule.get_schedule()["enabled"])
        calendar = self.client.get("/journals/calendar?month=2026-10").json()
        self.assertEqual(calendar["journal_count"], 1)
        saved = db.fetch_journal(calendar["days"][0]["source_journal_id"])
        self.assertEqual(saved["market_data"], self.snapshot)
        self.assertEqual(saved["rule_evaluation"], evaluate_strategy(self.snapshot))
        self.assertIn("Session recap", saved["original_draft"])
        self.assertEqual(saved["ai_summary"], "")
        response = self.client.post(f"/journals/{saved['id']}/summary")
        self.assertEqual(response.status_code, 200)
        self.assertIn("Agreement and conflict", response.json()["ai_summary"])
        self.ai.assert_called_once()
        self.assertNotIn(DAY, self.client.get(URL + "?month=2026-10").json()["dates"])
