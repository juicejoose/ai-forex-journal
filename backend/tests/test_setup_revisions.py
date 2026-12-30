"""Offline edits of immutable setup evidence and links to trades."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import os
from pathlib import Path
import tempfile
from threading import Barrier
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from tests.test_setup_evaluator import ENVIRONMENT, main, snapshot, valid_assessment
from tests.test_trade_log import trade
import database as db
from setups import ai, scores
from setups import storage as sd


class SetupRevisionTests(unittest.TestCase):
    def setUp(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(db, "DB_PATH", directory / "journal.db"))
        self.enterContext(patch.dict(os.environ, ENVIRONMENT, clear=True))
        self.client = self.enterContext(TestClient(main.app))
        self.snap = snapshot()
        self.original = sd.store_snapshot(uuid4(), {}, self.snap)
        self.url = "/setup-snapshots/" + self.original["id"]
        self.provider = self.enterContext(patch.object(main.client.responses, "create"))
        self.market = self.enterContext(patch("market.data._fetch_candles"))
        self.quote = self.enterContext(patch("setups.evidence.fetch_quote"))

    def tearDown(self):
        self.provider.assert_not_called()
        self.market.assert_not_called()
        self.quote.assert_not_called()

    def changes(self, **changes):
        values = dict(request_id=str(uuid4()), title="Revised plan", direction="short",
            observations="Review the resistance test.",
            trade_plan=dict(entry_price="1.12600", stop_loss="1.12800", take_profit="1.12200"),
            zones=[dict(label="Ceiling", kind="resistance", timeframe="H4", lower="1.12600",
                        upper="1.12700", origin_at=self.snap["source_candles"][-12]["open_time"])])
        return {**values, **changes}

    def save(self, body=None, url=None):
        response = self.client.post((url or self.url) + "/revisions", json=body or self.changes())
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_zone_picker_returns_only_inputs_from_latest_versions_on_request(self):
        latest = self.save()
        self.assertNotIn("zones", self.client.get("/setup-snapshots").json()["items"][0])
        response = self.client.get("/setup-snapshots?include_zones=true&limit=1")
        self.assertEqual(response.status_code, 200, response.text)
        page = response.json()
        self.assertEqual(page["total"], 1)
        item = page["items"][0]
        self.assertEqual(item["id"], latest["id"])
        self.assertEqual(item["zones"], latest["snapshot"]["entry"]["zones"])
        self.assertNotIn("snapshot", item)
        self.assertNotIn("observations", item)
        self.assertNotIn("history", item["zones"][0])
        self.assertEqual(self.client.get("/setup-snapshots?include_zones=true&offset=1").json()["items"], [])
        self.assertEqual(self.client.get(self.url).json()["snapshot"], self.snap)

    def test_older_zone_sources_never_return_calculated_evidence(self):
        old = snapshot()
        del old["entry"]["zones"]
        stored = sd.store_snapshot(uuid4(), {}, old)
        page = self.client.get("/setup-snapshots?include_zones=true").json()
        item = next(row for row in page["items"] if row["id"] == stored["id"])
        self.assertEqual(item["zones"], self.snap["entry"]["zones"])

    def test_reused_levels_rebuild_history_at_the_destination_cutoff(self):
        earlier = datetime.fromisoformat(self.snap["cutoff_at"]) - timedelta(hours=4)
        source = snapshot(as_of=earlier.isoformat(), zones=self.changes()["zones"])
        saved = sd.store_snapshot(uuid4(), {}, source)
        page = self.client.get("/setup-snapshots?include_zones=true").json()
        inputs = next(item["zones"] for item in page["items"] if item["id"] == saved["id"])
        revised = self.save(self.changes(zones=inputs))["snapshot"]
        self.assertEqual(revised["entry"]["zones"], source["entry"]["zones"])
        self.assertEqual(revised["zones"][0]["patterns"]["cutoff_at"], self.snap["cutoff_at"])
        self.assertGreater(revised["zones"][0]["history"]["candle_count"],
                           source["zones"][0]["history"]["candle_count"])
        self.assertEqual(revised["rule_evaluation"], self.snap["rule_evaluation"])
        self.assertEqual(sd.fetch_snapshot(saved["id"])["snapshot"], source)

    def test_frozen_evidence_separate_assessments_and_trade_copy(self):
        response = self.client.post("/trades", json=trade(setup_id=self.original["id"]))
        self.assertEqual(response.status_code, 201, response.text)
        linked = response.json()
        attempt, _ = sd.begin_evaluation(self.original["id"], uuid4(), "offline", ai.PROMPT_VERSION)
        sd.finish_evaluation(attempt["id"], result=valid_assessment(self.snap))
        revised = self.save()
        self.assertNotEqual(revised["id"], self.original["id"])
        self.assertEqual(revised["evaluations"], [])
        old = self.client.get(self.url).json()
        self.assertEqual(old["snapshot"], self.snap)
        self.assertEqual(old["snapshot_hash"], self.original["snapshot_hash"])
        self.assertEqual(old["evaluations"][0]["id"], attempt["id"])
        self.assertEqual(self.client.get("/trades/" + linked["id"]).json()["context"], linked["context"])
        new = revised["snapshot"]
        for key in ("cutoff_at", "captured_at", "mode", "data_through", "quote", "reference_price",
                    "source_candles", "market_data", "rule_evaluation", "calculation_version"):
            self.assertEqual(new[key], self.snap[key], key)
        self.assertEqual(new["entry"]["title"], "Revised plan")
        self.assertEqual(new["trade_plan"]["reward_to_risk_display"], "2.00")
        self.assertEqual(new["trade_plan"]["zone_positions"][0]["entry_position"], "inside")
        self.assertEqual(new["zones"][0]["history"]["candle_count"], 12)
        self.assertEqual(new["zones"][0]["patterns"]["cutoff_at"], new["cutoff_at"])
        model = ai.ai_input(new)
        self.assertEqual(model["direction"], "short")
        self.assertEqual(model["observations"], new["entry"]["observations"])
        self.assertTrue(any("after capture" in text for text in model["limitations"]))
        self.assertEqual(new["catalog"], ai.build_catalog(new))
        roles = {"supports": "conflicts", "conflicts": "supports"}
        for before, after in zip(self.snap["catalog"]["facts"], new["catalog"]["facts"]):
            if before["role"] in roles:
                self.assertEqual(after["role"], roles[before["role"]])
                break
        else:
            self.fail("Expected a directional factor in the fixture")

    def test_stale_writes_and_retries_preserve_one_history_entry(self):
        body = self.changes()
        second = self.save(body)
        self.assertEqual(self.save(body), second)
        for change in ({**body, "title": "Another"}, self.changes()):
            self.assertEqual(self.client.post(self.url+"/revisions", json=change).status_code, 409)
        third = self.save(self.changes(zones=[], trade_plan=None, title="Third"),
                          "/setup-snapshots/"+second["id"])
        self.assertEqual(third["snapshot"]["zones"], [])
        self.assertIsNone(third["snapshot"]["trade_plan"])
        self.assertEqual([v["version"] for v in third["versions"]], [3, 2, 1])
        self.assertEqual(self.client.get(self.url).json()["versions"], third["versions"])
        page = self.client.get("/setup-snapshots").json()
        self.assertEqual(page["total"], 1)
        self.assertEqual((page["items"][0]["id"], page["items"][0]["version"]), (third["id"], 3))
        self.assertEqual(self.client.get("/setup-snapshots?offset=1").json()["items"], [])

    def test_live_preview_edits_use_original_quote_and_time_even_after_expiry(self):
        snap = snapshot(mode="live", as_of=None, include_quote=False)
        snap.update(preview_id=str(uuid4()), quote={"status":"available", "bid":1.1, "ask":1.1002},
                    reference_price={"value":1.1001,"time":snap["cutoff_at"],"basis":"quote_midpoint"})
        saved = sd.store_snapshot(uuid4(), {}, snap)
        edited = self.save(url="/setup-snapshots/"+saved["id"])["snapshot"]
        for key in ("quote", "reference_price", "preview_id", "cutoff_at", "rule_evaluation"):
            self.assertEqual(edited[key], snap[key])
        self.assertEqual(edited["zones"][0]["distance_pips"], 259.0)
        self.assertEqual(edited["observation_provenance"], "edited_after_capture")

    def test_reject_client_evidence_future_zones_and_invalid_plans(self):
        future = (datetime.fromisoformat(self.snap["cutoff_at"]) + timedelta(seconds=1)).isoformat()
        zone = self.changes()["zones"][0]
        for change in ({"mode":"live"}, {"as_of":future}, {"include_quote":True}, {"preview_id":str(uuid4())},
                       {"market_data":{}}, {"rule_evaluation":{}}, {"direction":"long"},
                       {"zones":[zone,zone]}, {"zones":[dict(zone, origin_at=future)]},
                       {"zones":[dict(zone, observed_at=future)]}):
            with self.subTest(change=change):
                self.assertEqual(self.client.post(self.url+"/revisions",json=self.changes(**change)).status_code,422)
        self.assertEqual(sd.fetch_snapshot(self.original["id"]), self.original)

    def test_earlier_versions_allow_saved_retries_but_no_new_assessments(self):
        request = {"request_id": str(uuid4())}
        context = scores.assessment_context(self.snap, None)
        attempt, _ = sd.begin_evaluation(self.original["id"], request["request_id"], "offline",
                                         ai.PROMPT_VERSION, context)
        saved = sd.finish_evaluation(attempt["id"], result=valid_assessment(self.snap))
        second = self.save()
        second_url = "/setup-snapshots/" + second["id"]
        latest = self.save(url=second_url)
        with patch.object(scores, "assessment_inputs") as calculate:
            for url in (self.url, second_url):
                response = self.client.post(url + "/evaluate", json={"request_id": str(uuid4())})
                self.assertEqual(response.status_code, 409)
                self.assertIn("latest version", response.json()["detail"])
            self.assertEqual(self.client.post(self.url + "/evaluate", json=request).json(), saved)
            calculate.assert_not_called()
        self.assertEqual(self.client.get(self.url).json()["evaluations"], [saved])
        self.assertEqual(sd.list_evaluations(second["id"]), [])
        _, created = sd.begin_evaluation(latest["id"], uuid4(), "offline", ai.PROMPT_VERSION)
        self.assertTrue(created)

    def test_edit_between_score_preparation_and_reservation_blocks_ai(self):
        reserve = sd.begin_evaluation

        def edit_first(*args, **kwargs):
            sd.store_snapshot(uuid4(), {}, self.snap, revises=self.original["id"])
            return reserve(*args, **kwargs)

        with patch.object(sd, "begin_evaluation", side_effect=edit_first):
            response = self.client.post(self.url + "/evaluate", json={"request_id": str(uuid4())})
        self.assertEqual(response.status_code, 409)
        self.assertIn("latest version", response.json()["detail"])
        self.assertEqual(sd.list_evaluations(self.original["id"]), [])

    def test_delete_requires_latest_and_explicit_confirmation_and_guards_earlier_attempts(self):
        attempt, _ = sd.begin_evaluation(self.original["id"], uuid4(), "offline", ai.PROMPT_VERSION)
        body = self.changes()
        second = self.save(body)
        latest = "/setup-snapshots/" + second["id"]
        self.assertEqual(self.client.delete(self.url+"?all_versions=true").status_code,409)
        self.assertEqual(self.client.delete(latest).status_code,409)
        retry = self.client.post(self.url + "/evaluate", json={"request_id": attempt["request_id"]})
        self.assertEqual(retry.json(), attempt)
        self.assertEqual(self.client.delete(latest+"?all_versions=true").status_code,409)
        sd.finish_evaluation(attempt["id"], error="offline")
        self.assertEqual(self.client.delete(latest+"?all_versions=true").status_code,204)
        for url in (self.url,latest):
            self.assertEqual(self.client.get(url).status_code,404)
        self.assertEqual(self.client.post(self.url+"/revisions",json=body).status_code,409)
        self.assertEqual(self.client.post(self.url+"/revisions",json=self.changes()).status_code,404)
        with db.get_connection() as con:
            self.assertEqual(con.execute("SELECT count(*) FROM setup_versions").fetchone()[0],0)

    def test_parallel_edits_cannot_fork(self):
        barrier = Barrier(2)
        def save_one(title):
            barrier.wait(timeout=5)
            return self.client.post(self.url+"/revisions", json=self.changes(title=title)).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(save_one, ["First", "Second"])), [201,409])
        self.assertEqual(len(sd.fetch_snapshot(self.original["id"])["versions"]),2)

    def test_additive_migration_leaves_unedited_rows_untouched(self):
        with db.get_connection(write=True) as con:
            con.execute("DROP TABLE setup_versions")
            con.execute("DELETE FROM setup_schema_migrations WHERE version=4")
        sd.init_setup_db()
        sd.init_setup_db()
        self.assertEqual(sd.fetch_snapshot(self.original["id"]), self.original)
        self.assertEqual(len(self.save()["versions"]), 2)
