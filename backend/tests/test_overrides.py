"""Completed H4 safeguards and the advisory-only second opinion."""
from copy import deepcopy
from datetime import date
import json
import unittest

from pydantic import ValidationError

from assessment_weighting import calculate
from conditional_overrides import evaluate
from journals.grounding import InvalidJournalEvidence
from overall_assessment import review_inputs
from setups import ai, scores, storage
from setups.models import SetupZone
from tests.test_assessment_weighting import make, swings
from tests.test_review_market_context import candles
from tests.test_setup_evaluator import snapshot, valid_assessment


def checks(data, rows, baseline="strongly_supported"):
    return evaluate(data, {"side": (data.get("trade") or data["entry"])["direction"],
                           "max_points": 5, "verdict": baseline}, setup_rows=rows)


def level(**values):
    return {"id": "Z1", "kind": "support", "lower": "1.10000", "upper": "1.10100", "critical": True, **values}


class OverrideTests(unittest.TestCase):
    def test_side_relative_thresholds_and_one_custom_close_does_not_hide_history(self):
        for custom in (None, 1):
            for side, sign in [("short", -1), ("long", 1)]:
                for series, expected in [([-2, -2], ["two_closes"]), ([-1.5, -5], []),
                                         ([-4, -1, -4], ["three_closes"]), ([-4, -1, -3.5], []),
                                         ([0, -5, -5], ["two_closes"]), ([-3, -4, -2], ["two_closes", "three_closes"])]:
                    snap, rows = make([sign * n for n in series], side=side, custom=custom)
                    self.assertEqual(checks(snap, rows)["triggers"], expected)

    def test_change_of_character_is_recent_adverse_and_needs_latest_opposition(self):
        for side, direction, last in [("long", "down", -0.5), ("short", "up", 0.5)]:
            data, rows = make([2, 1, last], side=side)
            event = {"kind": "choch", "direction": direction}
            data["market_context"]["structure"]["breaks"] = [event]
            for index in (-1, -2, -3):
                event["break_close"] = rows[index]["close_time"]
                self.assertEqual(checks(data, rows)["severity"], "none" if index == -3 else "step")
            event["break_close"] = rows[-1]["close_time"]
            event["kind"] = "bos"
            self.assertEqual(checks(data, rows)["triggers"], [])
            event["kind"] = "choch"
            for score in (0, -last):
                rows[-1]["net_score"] = score
                self.assertEqual(checks(data, rows)["triggers"], [])

    def test_multiple_rules_never_stack_reverse_or_upgrade(self):
        data, rows = make([-2, -2])
        data["market_context"]["structure"]["breaks"] = [
            {"kind": "choch", "direction": "down", "break_close": rows[0]["close_time"]}]
        self.assertEqual(checks(data, rows)["triggers"], ["opposing_choch", "two_closes"])
        self.assertEqual(checks(data, rows)["final_verdict"], "supported")
        self.assertEqual(checks(data, rows, "supported")["final_verdict"], "mixed")
        rows[0]["open"] = 1.10050
        data.update(source_candles=rows, zones=[level(lower="1.10001")])
        self.assertEqual(checks(data, rows)["severity"], "cap")
        self.assertEqual(checks(data, rows)["final_verdict"], "mixed")
        for baseline in ("mixed", "neutral", "contradicted", "strongly_contradicted", "insufficient_evidence"):
            decision = checks(data, rows, baseline)
            self.assertEqual(decision["final_verdict"], baseline)
            self.assertIsNone(decision["one_step"])

    def test_missing_scores_gaps_and_normal_weekend(self):
        data, rows = make([-5, -5, -5])
        rows[1]["direction"] = "insufficient_data"
        self.assertEqual(checks(data, rows)["triggers"], [])
        del rows[1]
        self.assertEqual(checks(data, rows)["triggers"], [])
        for row, stamp in zip(rows, candles(7, date(2026, 11, 2))[:2]):
            row.update(stamp)
        self.assertEqual(checks(data, rows)["triggers"], ["two_closes"])

    def test_critical_zones_require_strict_closes_and_full_reclaim(self):
        for side, kind, edge, breach, reclaim_edge, reclaimed in [
                ("long", "support", 1.10, 1.09999, 1.101, 1.10101),
                ("short", "resistance", 1.101, 1.10101, 1.10, 1.09999)]:
            for custom in (None, 1):
                data, rows = make([1]*6, side=side, custom=custom)
                data.update(source_candles=rows, zones=[level(kind=kind), level(id="Z2", critical=False, kind=kind),
                            level(id="Z3", kind="resistance" if side == "long" else "support")])
                for i, (price, status) in enumerate(zip([edge, breach, 1.1004, reclaim_edge, reclaimed, breach],
                                                        ["intact", "broken", "broken", "broken", "reclaimed", "broken"])):
                    rows[i].update(close=price, low=1.09, high=1.11)
                    if not custom:
                        data["full_trade"]["candles"] = rows[:i+1]
                    result = checks(data, rows[:i+1])
                    self.assertEqual(len(result["critical_zones"]), 1)
                    state = result["critical_zones"][0]
                    self.assertEqual(state["status"], status)
                    self.assertEqual("critical_zone" in result["triggers"], status == "broken")
                    if status == "reclaimed":
                        self.assertEqual(state["reclaimed_at"], rows[i]["close_time"])
                    if i == 5:
                        self.assertEqual(state["broken_at"], rows[i]["close_time"])
                        self.assertIsNone(state["reclaimed_at"])

    def test_pre_entry_future_and_formation_excluded_and_origin_respected(self):
        data, rows = make([4, 4, 4])
        data["catalog"]["readout"] = {"hold_closes": 3, "strategy_alignment": "supported"}
        prior = candles(4)[0]
        prior.update(close=1.09, low=1.09)
        future = candles(1, date(2026, 11, 16))[0]
        future["close"] = 1.09
        data.update(zones=[level()], source_candles=[prior, *rows, future],
                    forming_candle={"close": 1.09, "if_closed_now": {"net_score": -5}})
        swings(data)
        expected = calculate(data, None)
        original = deepcopy(data)
        weighted = review_inputs(data)["weighting"]
        self.assertEqual(data, original)
        self.assertEqual(weighted.pop("overrides")["triggers"], [])
        self.assertEqual(weighted, expected)
        rows[0].update(close=1.09, low=1.09)
        self.assertEqual(review_inputs(data)["weighting"]["overrides"]["final_verdict"], "mixed")
        for name in ("origin_at", "observed_at"):
            data["zones"] = [level(**{name: rows[0]["close_time"]})]
            self.assertEqual(checks(data, rows)["triggers"], [])
        data["zones"] = [level()]
        rows[-1]["complete"] = False
        with self.assertRaises(ValueError):
            review_inputs(data)

    def test_already_beyond_a_zone_at_entry_requires_a_fresh_break(self):
        data, rows = make([4, 4, 4])
        data["trade"]["entry_price"] = "1.09990"
        data.update(zones=[level()], source_candles=rows)
        for row in rows:
            row["close"] = 1.0998
        self.assertEqual(checks(data, rows)["triggers"], [])
        rows[1]["close"] = 1.10
        state = checks(data, rows)
        self.assertEqual(state["triggers"], ["critical_zone"])
        self.assertEqual(state["critical_zones"][0]["broken_at"], rows[2]["close_time"])

    def test_setup_flag_is_optional_strict_and_reusable(self):
        fields = dict(label="My floor", kind="support", lower="1.100", upper="1.101")
        self.assertNotIn("critical", SetupZone(**fields).model_dump())
        with self.assertRaises(ValidationError):
            SetupZone(**fields, critical="yes")
        snap = snapshot(zones=[dict(fields, critical=True)])
        self.assertTrue(storage._zone_inputs(snap)[0]["critical"])
        self.assertTrue(snap["zones"][0]["critical"])
        context, rows = scores.assessment_inputs(snap, None)
        context.update(facts=[], market_context={"through": snap["data_through"], "structure": {}, "daily": {}, "weekly": {}})
        frozen = ai.assessment_snapshot(snap, context)
        self.assertEqual(len(review_inputs(frozen, setup_rows=rows)["weighting"]["overrides"]["critical_zones"]), 1)


class AdvisoryTests(unittest.TestCase):
    def setUp(self):
        snap = snapshot()
        context, rows = scores.assessment_inputs(snap, None)
        context.update(facts=[], market_context={"through": snap["data_through"], "structure": {},
                                                 "daily": {"direction": "falling"}, "weekly": {}})
        self.frozen = ai.assessment_snapshot(snap, context)
        self.frozen.update(review_inputs(self.frozen, setup_rows=rows))
        self.weight = self.frozen["weighting"]
        self.weight.update(verdict="strongly_supported", score=65)
        self.rules = self.weight["overrides"]
        self.rules.update(final_verdict="strongly_supported", one_step="supported", triggers=[], severity="none")
        self.answer = valid_assessment(snap, weighted=True)
        self.opinion = self.answer["overall_assessment"]["second_opinion"]
        self.opinion.update(would_downgrade=True, explanation="The opposing daily trend challenges the long premise.",
                            fact_ids=[], context_ids=["daily"])

    def parse(self):
        return ai.parse_assessment(json.dumps(self.answer), self.frozen)["overall_assessment"]

    def test_ai_can_disagree_in_both_directions_without_changing_python(self):
        before = deepcopy(self.weight)
        result = self.parse()
        self.assertEqual(result["verdict"], "strongly_supported")
        self.assertTrue(result["second_opinion"]["would_downgrade"])
        self.assertEqual(self.weight, before)
        self.rules.update(final_verdict="mixed", severity="cap", triggers=["critical_zone"])
        self.opinion.update(rule_ids=["critical_zone"], context_ids=[])
        self.assertEqual(self.parse()["verdict"], "mixed")
        self.opinion.update(would_downgrade=False)
        self.assertEqual(self.parse()["verdict"], "mixed")

    def test_advisory_requires_cited_conflict_and_cannot_emit_numbers_or_a_verdict(self):
        for changes in ({"rule_ids": ["critical_zone"]}, {"fact_ids": ["invented"]}, {"context_ids": []},
                        {"context_ids": ["forming"]}, {"context_ids": ["daily", "daily"]},
                        {"explanation": "The level is 1.3000."}, {"verdict": "mixed"}, {"score": 20}):
            saved = deepcopy(self.opinion)
            self.opinion.update(changes)
            with self.assertRaises(InvalidJournalEvidence):
                self.parse()
            self.opinion.clear()
            self.opinion.update(saved)
        self.frozen["market_context"]["daily"]["direction"] = "rising"
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()
        self.frozen["market_context"]["daily"]["direction"] = "falling"
        self.rules.update(one_step=None, final_verdict="mixed")
        self.weight["verdict"] = "mixed"
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()
