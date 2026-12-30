"""Session scheduling against temporary SQLite, simulated time and offline providers."""
import asyncio
import json
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch

from tests.test_scored_journal import ENTRY, ScoredJournalTestCase, valid_scored_commentary
from market.data import MarketDataError
from journals.scored_journal import build_summary_context
from market.strategy_rules import RULE_SET_ID, evaluate_strategy
import database as db
from journals import schedule
import main


CLOSE = datetime(2026, 10, 20, 21, tzinfo=timezone.utc)
BEFORE = CLOSE - timedelta(seconds=1)
URL = "/journal/auto-save"


class SessionJournalTests(ScoredJournalTestCase):
    def setUp(self):
        super().setUp()
        self.evaluation = evaluate_strategy(self.snapshot)
        context = build_summary_context(self.snapshot, self.evaluation)
        self.ai.return_value.output_text = json.dumps(valid_scored_commentary(context))

    def test_holiday_auto_save_and_previously_queued_closure(self):
        eve = datetime(2026, 12, 24, 22, tzinfo=timezone.utc)
        self.assertEqual(schedule.configure(True, eve)["next_date"], "2026-12-28")
        with db.get_connection(write=True) as con:
            con.execute("UPDATE journal_schedule SET next_date='2026-12-25',ready_at=? WHERE id=1",
                        ((eve + timedelta(days=1)).isoformat(),))
        schedule.init_schedule()
        self.assertEqual(schedule.get_schedule()["next_date"], "2026-12-28")
        schedule.run_due(main._automatic_draft, eve + timedelta(days=2))
        self.market.assert_not_called()

    def test_api_is_opt_in_and_repeated_enable_preserves_pending_date(self):
        self.assertFalse(self.client.get(URL).json()["enabled"])
        schedule.run_due(main._automatic_draft, CLOSE)
        self.market.assert_not_called()
        for invalid in [{"enabled": "false"}, {"enabled": True, "next_date": "2000-01-01"}]:
            self.assertEqual(self.client.patch(URL, json=invalid).status_code, 422)
        enabled = self.client.patch(URL, json={"enabled": True}).json()
        self.assertTrue(enabled["enabled"])
        self.assertEqual(self.client.get(URL).json(), enabled)
        self.assertEqual(schedule.configure(True, CLOSE + timedelta(days=500)), enabled)
        self.assertFalse(self.client.patch(URL, json={"enabled": False}).json()["enabled"])
        schedule.run_due(main._automatic_draft, CLOSE + timedelta(days=500))
        self.market.assert_not_called()

    def test_calendar_snapshot_at_close_once_and_deletion_is_respected(self):
        self.assertEqual(schedule.configure(True, BEFORE)["next_date"], "2026-10-20")
        schedule.run_due(main._automatic_draft, BEFORE)
        self.market.assert_not_called()
        schedule.run_due(main._automatic_draft, CLOSE)
        self.market.assert_called_once_with(CLOSE.date())
        self.ai.assert_not_called()
        status = self.client.get(URL).json()
        self.assertEqual((status["last_status"], status["next_date"]), ("saved", "2026-10-21"))
        calendar = self.client.get("/journals/calendar?month=2026-10").json()
        self.assertEqual(calendar["total_journals"], 1)
        day = calendar["days"][0]
        self.assertEqual(day["date"], "2026-10-20")
        self.assertAlmostEqual(day["change_percent"], self.snapshot["summary"]["change_percent"])
        self.assertEqual(day["average_net_score"], self.evaluation["summary"]["net_score"])
        path = f"/journals/{day['source_journal_id']}"
        saved = self.client.get(path).json()
        self.assertEqual(saved["title"], "Session close · 2026-10-20")
        self.assertEqual(saved["market_data"], self.snapshot)
        self.assertEqual(saved["rule_evaluation"], self.evaluation)
        self.assertEqual(saved["original_draft"], saved["edited_draft"])
        self.assertEqual(saved["ai_summary"], "")
        self.assertIn("Session recap", saved["original_draft"])
        with db.get_connection() as con:
            self.assertEqual(con.execute("SELECT COUNT(*) FROM generated_drafts").fetchone()[0], 0)
        self.assertEqual(self.client.delete(path).status_code, 204)
        schedule.init_schedule()
        schedule.run_due(main._automatic_draft, CLOSE + timedelta(hours=4))
        self.assertEqual(self.client.get("/journals").json()["total"], 0)
        self.ai.assert_not_called()

    def test_after_close_weekend_and_daylight_saving_transitions(self):
        for friday, monday in [("2026-10-30T21:00:00+00:00", "2026-11-02T22:00:00+00:00"),
                               ("2026-03-06T22:00:00+00:00", "2026-03-09T21:00:00+00:00")]:
            start, end = datetime.fromisoformat(friday), datetime.fromisoformat(monday)
            schedule.configure(False, start)
            self.assertEqual(schedule.configure(True, start)["next_date"], monday[:10])
            self.assertIsNone(schedule._claim(end - timedelta(seconds=1)))
            self.assertEqual(schedule._claim(end)[0], end.date())

    def automatic_journal(self):
        schedule.configure(True, BEFORE)
        schedule.run_due(main._automatic_draft, CLOSE)
        journal_id = self.client.get("/journals").json()["items"][0]["id"]
        path = f"/journals/{journal_id}"
        journal = self.client.get(path).json()
        self.ai.assert_not_called()
        self.assertEqual(journal["ai_summary"], "")
        return path, journal

    def test_only_explicit_summary_uses_ai_once_on_recorded_evidence(self):
        path, original = self.automatic_journal()
        self.market.reset_mock()
        response = self.client.post(path + "/summary")
        self.assertEqual(response.status_code, 200, response.text)
        saved = response.json()
        self.assertIn("Agreement and conflict", saved["ai_summary"])
        self.assertEqual(saved["ai_summary"], saved["edited_draft"])
        for key in ("id", "market_data", "rule_evaluation", "original_draft", "title"):
            self.assertEqual(saved[key], original[key])
        sent = json.loads(self.ai.call_args.kwargs["input"])
        self.assertEqual(sent["rule_evaluation"], original["rule_evaluation"])
        self.assertNotIn("chart_context", sent["market_data"])
        self.assertEqual(self.client.post(path + "/summary").json(), saved)
        self.assertEqual(self.client.get(path).json(), saved)
        self.market.assert_not_called()
        self.ai.assert_called_once()

    def test_summary_respects_manual_edits_and_rejects_duplicate_inflight_call(self):
        path, original = self.automatic_journal()
        def during(**kwargs):
            self.assertEqual(self.client.post(path + "/summary").status_code, 409)
            self.client.patch(path, json={"title": "My title", "edited_draft": "My own analysis"})
            return self.ai.return_value
        self.ai.side_effect = during
        saved = self.client.post(path + "/summary").json()
        self.assertEqual(saved["original_draft"], original["original_draft"])
        self.assertEqual(saved["edited_draft"], "My own analysis")
        self.assertEqual(saved["title"], "My title")
        self.assertIn("Agreement and conflict", saved["ai_summary"])
        self.ai.assert_called_once()

    def test_unverified_summary_does_not_change_journal_and_user_can_retry(self):
        path, original = self.automatic_journal()
        valid = self.ai.return_value.output_text
        self.ai.return_value.output_text = "{}"
        self.assertEqual(self.client.post(path + "/summary").status_code, 502)
        self.assertEqual(self.client.get(path).json(), original)
        self.ai.return_value.output_text = valid
        self.assertEqual(self.client.post(path + "/summary").status_code, 200)
        self.assertEqual(self.ai.call_count, 2)

    def test_mismatched_saved_evidence_rejected_before_spending_credits(self):
        path, journal = self.automatic_journal()
        evaluation = journal["rule_evaluation"]
        evaluation["candles"][0]["close_time"] = evaluation["candles"][1]["close_time"]
        with db.get_connection(write=True) as con:
            con.execute("UPDATE journals SET rule_evaluation_json = ? WHERE id = ?",
                        (json.dumps(evaluation), journal["id"]))
        self.assertEqual(self.client.post(path + "/summary").status_code, 422)
        self.ai.assert_not_called()

    def test_existing_or_deleted_journal_cannot_request_more_ai(self):
        manual = self.generate({**ENTRY, "rule_set_id": RULE_SET_ID})
        saved = db.save_generated_journal(manual["generation_id"], "My edits")
        path = f"/journals/{saved['id']}"
        self.assertEqual(self.client.post(path + "/summary").status_code, 409)
        self.assertEqual(self.client.delete(path).status_code, 204)
        self.assertEqual(self.client.post(path + "/summary").status_code, 404)
        self.ai.assert_called_once()

    def test_manual_full_save_before_or_during_request_wins(self):
        for before in (True, False):
            schedule.configure(False, BEFORE)
            schedule.configure(True, BEFORE)
            draft = self.generate({**ENTRY, "rule_set_id": RULE_SET_ID})
            def save():
                return db.save_generated_journal(draft["generation_id"], "Keep my edits")
            if before:
                save()
            def race(day):
                save()
                return draft
            generate = Mock(side_effect=race)
            schedule.run_due(generate, CLOSE)
            self.assertEqual(generate.call_count, int(not before))
            self.assertEqual(schedule.get_schedule()["last_status"], "existing")
            items = self.client.get("/journals").json()["items"]
            self.assertEqual(len(items), 1)
            self.assertEqual(db.fetch_journal(items[0]["id"])["edited_draft"], "Keep my edits")
            db.delete_journal(items[0]["id"])

    def test_intraday_and_written_entries_are_preserved_alongside_close(self):
        schedule.configure(True, BEFORE)
        partial = {**self.snapshot, "session": {"complete": False, "candle_count": 3},
                   "candles": self.snapshot["candles"][:3]}
        for snapshot, evaluation in [(partial, self.evaluation), (self.snapshot, None)]:
            generation = db.store_generated_draft(ENTRY, "Earlier review", snapshot, evaluation)
            db.save_generated_journal(generation, "My notes")
        schedule.run_due(main._automatic_draft, CLOSE)
        self.assertEqual(self.client.get("/journals").json()["total"], 3)
        self.ai.assert_not_called()

    def test_late_data_retries_then_saves_without_any_ai_call(self):
        schedule.configure(True, BEFORE)
        self.market.side_effect = [MarketDataError("Late", 422), self.snapshot]
        schedule.run_due(main._automatic_draft, CLOSE)
        retry = CLOSE + timedelta(minutes=5)
        self.assertEqual(schedule.get_schedule()["retry_at"], retry.isoformat())
        schedule.init_schedule()
        schedule.run_due(main._automatic_draft, retry - timedelta(seconds=1))
        self.ai.assert_not_called()
        schedule.run_due(main._automatic_draft, retry)
        self.assertEqual(schedule.get_schedule()["last_status"], "saved")
        self.ai.assert_not_called()

    def test_short_session_and_provider_failure_never_save_or_block_next_day(self):
        for reason in ["incomplete", "failed"]:
            schedule.configure(False, BEFORE)
            schedule.configure(True, BEFORE)
            self.market.side_effect = MarketDataError("Unavailable", 422 if reason == "incomplete" else 502)
            for minutes in (0, 5, 20, 40):
                schedule.run_due(main._automatic_draft, CLOSE + timedelta(minutes=minutes))
            status = schedule.get_schedule()
            self.assertEqual((status["last_status"], status["next_date"]), (reason, "2026-10-21"))
            self.assertEqual(self.client.get("/journals").json()["total"], 0)
        self.ai.assert_not_called()

    def test_interrupted_claim_expires_and_disable_revokes_inflight_work(self):
        schedule.configure(True, BEFORE)
        self.assertIsNotNone(schedule._claim(CLOSE))
        schedule.init_schedule()
        schedule.run_due(main._automatic_draft, CLOSE + timedelta(minutes=1))
        self.market.assert_not_called()
        def turn_off(day):
            result = main._automatic_draft(day)
            schedule.configure(False, CLOSE + schedule.LEASE)
            return result
        schedule.run_due(turn_off, CLOSE + schedule.LEASE)
        self.ai.assert_not_called()
        self.assertFalse(schedule.get_schedule()["enabled"])
        self.assertEqual(self.client.get("/journals").json()["total"], 0)

    def test_restart_catches_up_without_browser_and_workers_do_not_duplicate(self):
        schedule.configure(True, BEFORE)
        async def restart():
            async with schedule.worker(main._automatic_draft), schedule.worker(main._automatic_draft):
                async with asyncio.timeout(3):
                    while not schedule.get_schedule()["last_date"]:
                        await asyncio.sleep(0.01)
        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                return (CLOSE + timedelta(hours=8)).astimezone(tz)
        with patch.object(schedule, "POLL_SECONDS", 0.01), patch.object(schedule, "datetime", Clock):
            asyncio.run(restart())
        self.assertEqual(schedule.get_schedule()["last_status"], "saved")
        self.ai.assert_not_called()
