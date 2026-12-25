"""Exercise the saved-review reader against a temporary SQLite database only."""
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

import database as db
from performance_records import iter_records
from setups import storage as setups
from trades import storage as trades
from trades.coach import storage as coach
from trades.coach.models import CoachRequest
from trades.edits import save_edit
from trades.models import TradeCloseInput, TradeEditInput, TradeInput


PRICE = {"basis": "last_completed_close", "time": "2025-01-06T22:00:00+00:00", "value": 1.101}
MARKET = {"reference_price": PRICE, "cutoff_at": "2025-01-06T22:09:00+00:00", "data_through": PRICE["time"]}
WEIGHT = {"version": 1, "score": 32, "verdict": "supported"}
RESULT = {"overall_assessment": {"verdict": "mixed"}}


class PerformanceRecordsTests(TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(db, "DB_PATH", root / "test.db"))
        self.enterContext(patch.object(trades, "read_calendar", return_value=None))
        db.init_db()
        setups.init_setup_db()
        trades.init_trade_db()

    def setup_id(self, parent=None):
        snap = {**MARKET, "entry": {"title": "Level", "direction": "short"}, "mode": "historical",
                "rule_evaluation": {"rule_set": {"version": 8}}}
        return setups.store_snapshot(uuid4(), {}, snap, revises=parent)["id"]

    def assess(self, identifier, context=None, result=RESULT):
        attempt, _ = setups.begin_evaluation(identifier, uuid4(), "test", "fixture", context)
        return setups.finish_evaluation(attempt["id"], result=result)

    def test_repeats_versions_and_legacy_attempts_are_not_merged_or_upgraded(self):
        first = self.setup_id()
        old = self.assess(first, result={"assessment": "mixed"})
        current = self.assess(first, {"weighting": WEIGHT})
        second = self.setup_id(first)
        revised = self.assess(second, {"weighting": WEIGHT})
        failure, _ = setups.begin_evaluation(second, uuid4(), "test", "fixture")
        setups.finish_evaluation(failure["id"], error="Offline")
        setups.begin_evaluation(second, uuid4(), "test", "fixture")
        rows = {r["review_id"]: r for r in iter_records("setup")}
        self.assertEqual(set(rows), {x["id"] for x in (old, current, revised)})
        self.assertIsNone(rows[old["id"]]["overall"])
        self.assertIsNone(rows[old["id"]]["weighting"])
        self.assertEqual(rows[old["id"]]["factors"], {})
        self.assertFalse(rows[current["id"]]["revised"])
        self.assertEqual(rows[revised["id"]], {
            "review_id": revised["id"], "subject_id": second, "group_id": first,
            "title": "Level", "side": "short", "cutoff_at": MARKET["cutoff_at"],
            "reference": PRICE, "assessed_at": revised["completed_at"], "mode": "historical",
            "revised": True, "exit_at": None, "weighting": WEIGHT, "overall": RESULT["overall_assessment"],
            "data_through": MARKET["data_through"], "strategy_version": 8, "factors": {},
        })

    def test_bad_snapshot_counts_every_attempt_and_does_not_hide_valid_ones(self):
        bad = str(uuid4())
        with db.get_connection(write=True) as con:
            con.execute("INSERT INTO setup_snapshots VALUES (?,?,?,?,?,?)",
                        (bad, str(uuid4()), "{}", "{}", "invalid hash", PRICE["time"]))
        self.assess(bad)
        self.assess(bad)
        valid = self.assess(self.setup_id())
        rows = list(iter_records("setup"))
        self.assertEqual(rows.count(None), 2)
        self.assertEqual([r["review_id"] for r in rows if r], [valid["id"]])

    def coach_review(self, record, result=RESULT):
        attempt, _ = coach.reserve(record["id"], CoachRequest(request_id=uuid4()), "test", "fixture")
        coach.freeze(attempt["id"], {
            **MARKET, "trade_id": record["id"], "trade": record["entry"], "trade_revision": record["revision"],
            "entry_evidence_hash": record["evidence_hash"], "rule_set": {"version": 7}, "weighting": WEIGHT,
        })
        return coach.finish(attempt["id"], result=result)

    def test_trade_reads_saved_evidence_against_current_entry_and_exit_without_writes(self):
        original = trades.create_trade(TradeInput(
            request_id=uuid4(), title="Entry", entry_at="2025-01-06T20:00:00Z",
            direction="long", entry_price="1.10000", entry_reason="Private notes"))
        prior = self.coach_review(original)
        body = {k: v for k, v in original["entry"].items() if k != "setup_id"}
        edited = save_edit(original["id"], TradeEditInput(request_id=uuid4(), expected_revision=0,
                           entry={**body, "direction": "short", "title": "Revised"}, exit=None))
        newer = self.coach_review(edited)
        self.coach_review(edited, result="not an object")
        coach.reserve(edited["id"], CoachRequest(request_id=uuid4()), "test", "fixture")
        closed = trades.close_trade(edited["id"], TradeCloseInput(
            request_id=uuid4(), exit_at="2025-01-07T10:00:00Z", exit_price="1.09900"))
        with db.get_connection() as con:
            before = list(con.iterdump())
        rows = list(iter_records("trade"))
        self.assertEqual(rows.count(None), 1)
        items = {r["review_id"]: r for r in rows if r}
        self.assertEqual(set(items), {prior["id"], newer["id"]})
        row = items[prior["id"]]
        self.assertEqual(row["title"], "Entry")
        self.assertTrue(row["revised"])
        self.assertFalse(items[newer["id"]]["revised"])
        self.assertEqual(row["group_id"], original["id"])
        self.assertEqual(row["subject_id"], original["id"])
        self.assertEqual(row["side"], "long")
        self.assertEqual(row["mode"], "live")
        self.assertEqual(row["reference"], PRICE)
        self.assertEqual(row["strategy_version"], 7)
        self.assertEqual(row["factors"], {})
        self.assertEqual(row["exit_at"], closed["exit"]["exit_at"])
        self.assertEqual(row["assessed_at"], prior["updated_at"])
        self.assertEqual(row["weighting"], WEIGHT)
        self.assertEqual(row["overall"], RESULT["overall_assessment"])
        self.assertNotIn("Private notes", repr(items))
        with db.get_connection() as con:
            self.assertEqual(before, list(con.iterdump()))

    def test_invalid_source_and_storage_errors_are_visible(self):
        with self.assertRaises(ValueError):
            list(iter_records("other"))
        with patch.object(db, "get_connection", side_effect=sqlite3.OperationalError("unavailable")):
            with self.assertRaises(sqlite3.OperationalError):
                list(iter_records("trade"))
