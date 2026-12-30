"""Point-in-time calendar integration for setups, without market or AI network calls."""
from datetime import timedelta
import json
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

import database
from events import economic_calendar as cal, sources
from market import data as md
from setups import ai, evidence, storage
from tests.test_setup_evaluator import ENVIRONMENT, inputs, main, range_payload, snapshot, valid_assessment
from tests.test_today import Clock, NOW

FED = sources.fed_month(NOW)
DECISION = sources.event(NOW + timedelta(hours=2), "USD", "FOMC rate decision", FED)
CPI = sources.cpi_event(NOW + timedelta(days=1))
ECB = sources.event(NOW - timedelta(hours=3), "EUR", "ECB rate decision", sources.ECB)


class SetupCalendarTests(unittest.TestCase):
    def setUp(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(database, "DB_PATH", directory / "test.db"))
        self.enterContext(patch.dict(os.environ, ENVIRONMENT, clear=True))
        self.client = self.enterContext(TestClient(main.app))
        self.enterContext(patch.object(md, "_fetch_candles", return_value=range_payload()))
        self.enterContext(patch.object(evidence, "datetime", Clock))
        self.refresh = self.enterContext(patch.object(cal, "refresh_calendar"))
        self.provider = self.enterContext(patch.object(main.client.responses, "create"))

    def observe(self, source, events, when=NOW):
        with database.get_connection(write=True) as con:
            con.execute("INSERT INTO calendar_observations VALUES(?,?,?)",
                        (source, when.isoformat(), json.dumps(events)))

    def capture(self, **changes):
        result = self.client.post("/setup-snapshots", json=inputs(**changes))
        self.assertEqual(result.status_code, 201, result.text[:300])
        return result.json()

    def test_live_preview_freezes_calendar_before_capture_edit_and_reopen(self):
        self.refresh.side_effect = lambda: self.observe(FED, [DECISION])
        request = {"request_id": str(uuid4()), "mode": "live", "include_quote": False}
        response = self.client.post("/setup-previews", json=request)
        self.assertEqual(response.status_code, 201, response.text[:300])
        preview = response.json()
        calendar = preview["snapshot"]["economic_calendar"]
        self.assertEqual(calendar["as_of"], preview["snapshot"]["cutoff_at"])
        self.assertEqual(calendar["upcoming"], [DECISION])
        with patch.object(cal, "read_calendar", side_effect=AssertionError("Unexpected calendar lookup")) as read:
            self.assertEqual(self.client.post("/setup-previews", json=request).json(), preview)
            saved = self.capture(mode="live", as_of=None, preview_id=preview["id"])
            url = "/setup-snapshots/" + saved["id"]
            edit = {k: v for k, v in inputs(direction="short").items() if k not in ("mode", "as_of", "include_quote")}
            revised = self.client.post(url + "/revisions", json=edit).json()
            for record in (saved, self.client.get(url).json(), revised):
                self.assertEqual(record["snapshot"]["economic_calendar"], calendar)
                self.assertEqual(record["snapshot"]["official_releases"], preview["snapshot"]["official_releases"])
                self.assertEqual(record["snapshot"]["full_setup_score"], preview["snapshot"]["full_setup_score"])
            read.assert_not_called()
        self.refresh.assert_called_once()
        self.provider.assert_not_called()

    def test_historical_cutoff_filters_revisions_results_and_window_without_changing_points(self):
        before = self.capture()
        self.observe(FED, [DECISION, {**DECISION, "at": (NOW + cal.WEEK).isoformat()}])
        self.observe(sources.ECB, [ECB])
        self.observe(sources.BLS_CPI, [CPI], NOW - timedelta(days=1))
        self.observe(FED, [], NOW + timedelta(seconds=1))
        self.observe(sources.ECB_FEED, [{**ECB, "result": "Later report"}], NOW + timedelta(seconds=1))
        after = self.capture()
        calendar = after["snapshot"]["economic_calendar"]
        self.assertEqual(calendar["upcoming"], [DECISION, CPI])
        self.assertEqual(calendar["recent"], [ECB])
        self.assertEqual(next(s["status"] for s in calendar["sources"] if s["source"] == sources.BLS_CPI), "stale")
        self.assertEqual(after["range_scores"], before["range_scores"])
        self.assertEqual(after["snapshot"]["rule_evaluation"], before["snapshot"]["rule_evaluation"])
        self.assertIsNone(self.client.get("/setup-snapshots/" + before["id"]).json()["snapshot"]["economic_calendar"])
        self.refresh.assert_not_called()

    def test_ai_requires_saved_calendar_as_context_only_alongside_custom_range(self):
        self.observe(FED, [DECISION])
        self.observe(sources.BLS_CPI, [CPI])
        self.observe(sources.ECB_FEED, [{**ECB, "result": "Published decision"}])
        saved = self.capture()
        snap = saved["snapshot"]
        url = "/setup-snapshots/" + saved["id"] + "/evaluate"
        start = snap["full_setup_score"]["candles"][-14]["open_time"]
        request = {"request_id": str(uuid4()), "range_start": start}
        def reply(**kwargs):
            payload = json.loads(kwargs["input"])
            answer = valid_assessment({**snap, "catalog": payload})
            for f in payload["facts"]:
                if "score_window" in f["evidence"]:
                    answer["supporting_facts" if f["role"] == "supports" else "conflicting_facts"].append(f["id"])
            return SimpleNamespace(status="completed", output_text=json.dumps(answer))
        self.provider.side_effect = reply
        with patch.object(cal, "read_calendar") as read, patch("setups.api.release_context", side_effect=AssertionError("Refetched releases")):
            attempt = self.client.post(url, json=request).json()
            self.assertEqual(attempt["status"], "completed", attempt)
            self.assertEqual(self.client.post(url, json=request).json(), attempt)
            read.assert_not_called()
        self.provider.assert_called_once()
        sent = json.loads(self.provider.call_args.kwargs["input"])
        self.assertEqual(sent["score_windows"]["custom"]["start"], start)
        fact = next(f for f in sent["facts"] if f["id"] == "setup_calendar")
        self.assertEqual(fact["role"], "context")
        self.assertIn(fact, attempt["score_context"]["facts"])
        self.assertEqual(fact["evidence"]["economic_calendar"], snap["economic_calendar"])
        self.assertIn("Published decision", json.dumps(fact))
        self.assertEqual(sent["market_context"]["news"], snap["official_releases"])
        self.assertEqual(attempt["result"]["independent_review"]["news_read"]["fact_ids"], ["ecb"])
        self.assertEqual(sent["market_context"], attempt["score_context"]["market_context"])
        self.assertEqual(sent["market_context"]["news"]["reports"][0]["id"], "ecb")
        result = attempt["result"]
        self.assertIn(fact["id"], result["context_facts"])
        merged = ai.assessment_snapshot(snap, attempt["score_context"])
        result["overall_assessment"].pop("verdict")
        ai.parse_assessment(json.dumps(result), merged)
        for bad in ({"context_facts": [i for i in result["context_facts"] if i != fact["id"]]},
                    {"supporting_facts": [fact["id"]]}, {"conflicting_facts": [fact["id"]]}):
            with self.assertRaises(ai.InvalidJournalEvidence):
                ai.parse_assessment(json.dumps({**result, **bad}), merged)

    def test_legacy_setup_only_uses_archive_and_remains_unchanged(self):
        original = snapshot()
        saved = storage.store_snapshot(uuid4(), {}, original)
        url = "/setup-snapshots/" + saved["id"]
        self.observe(FED, [DECISION])
        self.observe(sources.BLS_CPI, [CPI], NOW + timedelta(seconds=1))
        record = self.client.get(url).json()
        self.assertEqual(record["snapshot"], original)
        self.assertEqual(record["archived_calendar"]["upcoming"], [DECISION])
        self.provider.return_value = SimpleNamespace(status="incomplete")
        attempt = self.client.post(url + "/evaluate", json={"request_id": str(uuid4())}).json()
        fact = next(f for f in attempt["score_context"]["facts"] if "economic_calendar" in f["evidence"])
        self.assertEqual(fact["evidence"], {"archived": True, "economic_calendar": record["archived_calendar"]})
        self.assertEqual(storage.fetch_snapshot(saved["id"]), saved)
        self.refresh.assert_not_called()

    def test_outage_keeps_setup_available_and_browser_cannot_inject_events(self):
        self.refresh.side_effect = OSError("Offline")
        self.observe(FED, [DECISION], NOW - timedelta(days=1))
        with self.assertLogs("setups.api", "WARNING"):
            record = self.capture(mode="live", as_of=None)
        self.assertEqual(record["snapshot"]["economic_calendar"]["upcoming"], [DECISION])
        with patch.object(cal, "read_calendar", side_effect=ValueError), self.assertLogs("setups.api", "WARNING"):
            self.assertIsNone(self.capture()["snapshot"]["economic_calendar"])
        invalid = {"economic_calendar": {"upcoming": [DECISION]}}
        self.assertEqual(self.client.post("/setup-snapshots", json=inputs(**invalid)).status_code, 422)
        self.assertEqual(self.client.post("/setup-snapshots/" + record["id"] + "/evaluate",
            json={"request_id": str(uuid4()), **invalid}).status_code, 422)
        self.provider.assert_not_called()
