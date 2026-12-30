"""Real saved-review contracts and HTTP projections, using only fixture data."""
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from tests import test_setup_evaluator as setup, test_trade_coach as coach
import database as db
from market import data as md


class ReportClock(datetime):
    @classmethod
    def now(cls, tz=None):
        return (coach.NOW + timedelta(days=8)).astimezone(tz)


class PerformanceAPITests(TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(db, "DB_PATH", root / "test.db"))
        self.enterContext(patch.dict(os.environ, setup.ENVIRONMENT, clear=True))
        self.enterContext(patch("performance.datetime", ReportClock))
        self.enterContext(patch("setups.storage.datetime", ReportClock))
        self.enterContext(patch("trades.storage.datetime", ReportClock))
        self.enterContext(patch.object(coach.Clock, "value", coach.NOW))
        self.enterContext(patch("trades.coach.storage.datetime", coach.Clock))
        self.enterContext(patch("trades.coach.evidence.datetime", coach.Clock))
        self.enterContext(patch("trades.coach.evidence.refresh_calendar"))
        self.enterContext(patch("setups.evidence.fetch_quote", return_value=setup.quote_at(coach.NOW)))
        self.market = self.enterContext(patch.object(md, "_fetch_candles", side_effect=coach.provider(ReportClock.now())))
        self.ai = self.enterContext(patch.object(setup.main.client.responses, "create"))
        self.client = self.enterContext(TestClient(setup.main.app))

    def post(self, path, body):
        response = self.client.post(path, json=body)
        self.assertTrue(response.is_success, response.text[:200])
        return response.json()

    @staticmethod
    def reply(result):
        return SimpleNamespace(status="completed", output_text=json.dumps(result), model="fixture", id="test")

    @staticmethod
    def database_dump():
        with db.get_connection() as con:
            return list(con.iterdump())

    def report(self, source, day, attempt, weights):
        self.assertEqual(attempt["status"], "completed")
        before = self.database_dump()
        self.ai.reset_mock()
        self.market.reset_mock()
        response = self.client.get("/assessment-performance", params={"source": source, "start": day, "end": day})
        self.assertEqual(response.status_code, 200, response.text[:200])
        self.assertEqual(response.headers["cache-control"], "no-store")
        payload = response.json()
        self.assertEqual((payload["source"], payload["start"], payload["end"]), (source, day, day))
        self.assertEqual(sum(payload["skipped"].values()), 0)
        self.assertEqual(len(payload["rows"]), 1)
        row = payload["rows"][0]
        self.assertEqual(row["review_id"], attempt["id"])
        self.assertEqual(row["method"], "weighted")
        self.assertEqual(row["score"], weights["score"])
        self.assertEqual(row["baseline"], weights["verdict"])
        self.assertEqual(row["verdict"], attempt["result"]["overall_assessment"]["verdict"])
        self.assertEqual([c["bars"] for c in row["checkpoints"]], [3, 6, 12])
        self.assertTrue(all(c["status"] == "complete" for c in row["checkpoints"]))
        self.assertNotIn("snapshot", row)
        self.assertNotIn("entry_reason", response.text)
        self.market.assert_called_once()
        self.ai.assert_not_called()
        self.assertEqual(self.database_dump(), before)
        return row

    def test_setup_uses_new_york_cutoff_day_not_utc_or_generation_day(self):
        cutoff = "2026-10-23T02:15:00+00:00"
        snap = setup.snapshot(as_of=cutoff)
        with patch("setups.api.build_setup_snapshot", return_value=snap):
            saved = self.post("/setup-snapshots", setup.inputs(as_of=cutoff))
        self.ai.return_value = self.reply(setup.valid_assessment(snap, weighted=True))
        path = f"/setup-snapshots/{saved['id']}/evaluate"
        assessment = self.post(path, {"request_id": str(uuid4())})
        row = self.report("setup", "2026-10-22", assessment, assessment["score_context"]["weighting"])
        self.assertEqual(row["timing"], "historical")
        self.assertEqual(row["subject_id"], saved["id"])
        self.assertEqual(row["reference"], snap["reference_price"])
        self.market.reset_mock()
        other = self.client.get("/assessment-performance?start=2026-10-23&end=2026-10-23")
        self.assertEqual(other.json()["rows"], [])
        self.market.assert_not_called()

    def test_completed_coach_review_keeps_post_exit_context_separate(self):
        self.ai.side_effect = lambda **kw: self.reply(coach.assessment(json.loads(kw["input"])))
        record = self.post("/trades", coach.trade(entry_at=coach.ENTERED))
        url = f"/trades/{record['id']}"
        attempt = self.post(f"{url}/coach-reviews", {"request_id": str(uuid4())})
        exited = (coach.NOW + timedelta(hours=15)).isoformat()
        self.post(f"{url}/close", coach.full_exit(exit_at=exited))
        row = self.report("trade", "2026-11-10", attempt, attempt["snapshot"]["weighting"])
        self.assertEqual(row["timing"], "forward")
        self.assertEqual(row["subject_id"], record["id"])
        self.assertEqual(row["reference"], attempt["snapshot"]["reference_price"])
        self.assertEqual(row["exit_at"], exited)
        self.assertEqual([c["after_exit"] for c in row["checkpoints"]], [False, True, True])

    def test_invalid_dates_and_sources_never_call_providers(self):
        for query in ("days=0", "days=366", "start=2026-10-01", "end=2026-10-01", "source=unknown",
                      "start=2026-11-02&end=2026-11-01", "start=2026-11-18&end=2026-11-19",
                      "start=2025-11-18&end=2026-11-18", "start=2026-02-30&end=2026-03-02"):
            with self.subTest(query=query):
                response = self.client.get("/assessment-performance?" + query)
                self.assertEqual(response.status_code, 422)
        self.market.assert_not_called()
        self.ai.assert_not_called()
