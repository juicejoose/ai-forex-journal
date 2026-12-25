"""Saved setup outcomes are retrospective chart data only. No live services."""
from copy import deepcopy
from datetime import timedelta
import os
from pathlib import Path
import tempfile
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

import database as db
from market import data as md
from market.hours import H4
from setups import ai, storage
from setups.outcomes import setup_outcome
from tests.test_setup_evaluator import ENVIRONMENT, main, snapshot
from tests.test_today import instant
from tests.test_trade_timeline import provider


START = instant("2026-10-18T17:00")


def inputs(cutoff=START, side="long"):
    return {"entry": {"direction": side}, "cutoff_at": cutoff.isoformat(),
            "reference_price": {"value": 1.10, "basis": "last_completed_close", "time": START.isoformat()},
            "trade_plan": {"entry_price": "1.12500"}}


def series(first=START, count=13):
    rows = []
    for i in range(1, count + 1):
        end = first + H4 * i
        close = 1.10 + i * 0.0001
        rows.append({"open_time": (end - H4).isoformat(), "close_time": end.isoformat(), "complete": True,
                     "close": close, "low": 1.09950 if i == 2 else 1.10, "high": close + .00005})
    return {"following": rows, "retrieved_at": (first + H4 * count).isoformat()}


class SetupOutcomeTests(TestCase):
    def test_directional_checkpoints_and_extremes_ignore_plan_and_thirteenth_bar(self):
        context = series()
        context["following"][12].update(high=1.50, low=1.00)
        for side, sign in [("long", 1), ("short", -1)]:
            snap = inputs(side=side)
            before = deepcopy((snap, context))
            result = setup_outcome(snap, context)
            self.assertEqual((snap, context), before)
            self.assertFalse(result["skipped_partial"])
            self.assertEqual(result["reference_age_seconds"], 0)
            self.assertEqual(len(result["closes"]), 12)
            self.assertEqual([check["bars"] for check in result["checkpoints"]], [3, 6, 12])
            for check in result["checkpoints"]:
                n = check["bars"]
                self.assertEqual(check["status"], "complete")
                self.assertEqual(result["closes"][n-1]["pips"], n * sign)
                self.assertEqual(check["favorable_pips"], n + .5 if side == "long" else 5)
                self.assertEqual(check["adverse_pips"], -5 if side == "long" else -(n + .5))

    def test_mid_bar_cutoff_omits_entire_straddling_bar_and_preserves_saved_quote(self):
        cutoff = START + timedelta(hours=2)
        snap = inputs(cutoff)
        snap["reference_price"] = {"basis": "quote_midpoint", "value": 1.100005,
                                   "time": (cutoff - timedelta(seconds=12)).isoformat()}
        feed = series()
        feed["following"][0].update(high=1.35, low=.92)
        result = setup_outcome(snap, feed)
        self.assertTrue(result["skipped_partial"])
        self.assertEqual(result["first_open"], (START + H4).isoformat())
        self.assertEqual(result["reference"], snap["reference_price"])
        self.assertEqual(result["reference_age_seconds"], 12)
        self.assertEqual(result["closes"][2]["pips"], 3.95)
        self.assertEqual(result["checkpoints"][0]["favorable_pips"], 4.45)
        self.assertEqual(result["checkpoints"][0]["adverse_pips"], -5.05)
        snap["reference_price"]["time"] = (cutoff + H4).isoformat()
        self.assertIsNone(setup_outcome(snap, feed))

    def test_forming_or_prematurely_flagged_bar_never_counts(self):
        feed = series()
        feed["retrieved_at"] = (START + H4 * 3 + timedelta(minutes=1)).isoformat()
        for flag in [False, True]:
            feed["following"][3].update(complete=flag, high=1.35, low=.92)
            result = setup_outcome(inputs(), feed)
            self.assertEqual(len(result["closes"]), 3)
            self.assertEqual([item["status"] for item in result["checkpoints"]], ["complete", "pending", "pending"])
            self.assertIsNone(result["checkpoints"][1]["favorable_pips"])
            self.assertIsNone(result["missing_close"])
        feed["retrieved_at"] = START.isoformat()
        self.assertEqual(setup_outcome(inputs(), feed)["closes"], [])

    def test_gap_blocks_later_results_without_shifting_or_zero_fill(self):
        feed = series()
        missing = feed["following"].pop(4)
        for present in [False, True]:
            if present:
                feed["following"].insert(4, {**missing, "complete": False})
            result = setup_outcome(inputs(), feed)
            self.assertEqual(result["missing_close"], missing["close_time"])
            self.assertEqual(len(result["closes"]), 4)
            self.assertEqual([i["status"] for i in result["checkpoints"]], ["complete", "gap", "gap"])
            self.assertIsNone(result["checkpoints"][2]["adverse_pips"])

    def test_christmas_weekend_and_dst_do_not_create_missing_bars(self):
        for cutoff, first in [("2026-12-24T17:00", "2026-12-27T17:00"),
                              ("2026-10-30T17:00", "2026-11-01T17:00")]:
            result = setup_outcome(inputs(instant(cutoff)), series(instant(first), 12))
            self.assertFalse(result["skipped_partial"])
            self.assertEqual(result["first_open"], instant(first).isoformat())
            self.assertEqual(result["checkpoints"][-1]["status"], "complete")
            self.assertIsNone(result["missing_close"])

    def test_chart_only_route_keeps_db_ai_and_edit_context_separate(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(db, "DB_PATH", root / "test.db"))
        self.enterContext(patch.dict(os.environ, ENVIRONMENT, clear=True))
        client = self.enterContext(TestClient(main.app))
        snap = snapshot()
        saved = storage.store_snapshot(uuid4(), {}, snap)
        path = "/setup-snapshots/" + saved["id"] + "/chart-context"
        with db.get_connection() as connection:
            before = list(connection.iterdump())
        with patch.object(md, "_fetch_candles", side_effect=provider()) as fetch, \
                patch.object(main.client.responses, "create") as model:
            response = client.get(path + "?include_after=true")
            self.assertEqual(response.status_code, 200, response.text[:250])
            data = response.json()
            self.assertEqual(data["setup_id"], saved["id"])
            self.assertEqual(data["outcome"]["cutoff_at"], snap["cutoff_at"])
            self.assertEqual(len(data["outcome"]["closes"]), 12)
            self.assertEqual(data["outcome"]["closes"][0]["price"], data["following"][1]["close"])
            self.assertEqual(sum("start" in call.kwargs for call in fetch.call_args_list), 1)
            editor = client.get(path).json()
            self.assertNotIn("outcome", editor)
            self.assertEqual(editor["following"], [])
            self.assertEqual(client.get(f"/setup-snapshots/{uuid4()}/chart-context?include_after=true").status_code, 404)
            model.assert_not_called()
        self.assertNotIn("outcome", ai.ai_input(storage.fetch_snapshot(saved["id"])["snapshot"]))
        with db.get_connection() as connection:
            self.assertEqual(list(connection.iterdump()), before)
