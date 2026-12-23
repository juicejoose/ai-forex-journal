"""A qualitative verdict can differ from the individual readings without re-scoring them."""
from copy import deepcopy
import json
import unittest

from journals.grounding import InvalidJournalEvidence
from setups import ai
from tests.test_setup_evaluator import snapshot, valid_assessment


class OverallAssessmentTests(unittest.TestCase):
    def setUp(self):
        self.snap = snapshot(direction="long")
        self.snap["market_context"] = {
            "structure": {"direction": None}, "daily": {"direction": "rising"},
            "weekly": {"direction": "falling"}, "volatility": {"atr_pips": 20},
            "news": {"reports": []},
        }
        self.result = valid_assessment(self.snap)
        self.result["assessment"] = "supported"
        self.overall = self.result["overall_assessment"] = {
            "verdict": "mixed", "explanation": "The long has support on H4 but the weekly closes point lower.",
            "fact_ids": self.result["supporting_facts"][:1], "context_ids": ["weekly"],
        }

    def parse(self):
        return ai.parse_assessment(json.dumps(self.result), self.snap)

    def test_supportive_setup_may_have_mixed_overall_verdict_without_rescoring(self):
        original = deepcopy(self.snap)
        result = self.parse()
        self.assertEqual(result["overall_assessment"]["verdict"], "mixed")
        self.assertEqual(result["assessment"], "supported")
        self.assertEqual(result["independent_review"], self.result["independent_review"])
        self.assertEqual(self.snap, original)
        self.assertEqual(ai.ai_input(self.snap)["overall_basis"]["context_roles"]["weekly"], "conflicts")

    def test_roles_reverse_for_shorts_and_unknown_structure_cannot_be_cited(self):
        self.snap["entry"]["direction"] = "short"
        roles = ai.ai_input(self.snap)["overall_basis"]["context_roles"]
        self.assertEqual((roles["weekly"], roles["daily"]), ("supports", "conflicts"))
        self.assertNotIn("structure", roles)
        self.assertNotIn("news", roles)
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()

    def test_structure_detail_cannot_supply_an_independent_directional_vote(self):
        self.overall["context_ids"] = ["structure_detail"]
        self.overall["verdict"] = "supported"
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()
        self.snap["market_context"].update(version="review_context_v2",
            structure={"direction": "falling", "range_check": {"possible_range": True}})
        self.assertEqual(self.parse(), self.result)
        self.overall["verdict"] = "mixed"
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()
        self.overall["context_ids"].append("structure")
        self.assertEqual(self.parse(), self.result)

    def test_neutral_factors_and_timing_cannot_manufacture_opposition(self):
        self.snap["market_context"]["weekly"]["direction"] = "mixed"
        self.snap["catalog"]["facts"].append({"id": "calendar", "role": "context",
                                               "evidence": {"economic_calendar": {}}})
        self.result["context_facts"].append("calendar")
        for context_id in ("volatility", "weekly", "blind_spots", "counterargument", "daily"):
            self.overall["context_ids"] = [context_id]
            with self.subTest(context_id=context_id), self.assertRaises(InvalidJournalEvidence):
                self.parse()
        self.overall.update(verdict="supported", context_ids=["daily"])
        self.assertEqual(self.parse(), self.result)
        self.overall["fact_ids"].append("calendar")
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()

    def test_official_news_is_context_only_and_needs_a_saved_reading(self):
        self.overall.update(context_ids=["news"], verdict="supported")
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()
        self.snap["market_context"]["news"]["reports"] = [{"id": "fed"}]
        self.result["independent_review"]["news_read"] = {
            "fact_ids": ["fed"], "explanation": "A published figure alone cannot establish a move."}
        self.assertEqual(self.parse(), self.result)
        self.overall["verdict"] = "mixed"
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()

    def test_incomplete_and_invented_outputs_are_rejected(self):
        for changes in ({"context_ids": []}, {"context_ids": ["structure"]}, {"context_ids": ["weekly", "weekly"]},
                        {"fact_ids": ["unknown"]}, {"fact_ids": self.overall["fact_ids"] * 2},
                        {"fact_ids": ["weekly"]}, {"verdict": "buy"}, {"strategy_score": 5},
                        {"explanation": "Price was 1.234."}, {"explanation": "Buy now."}):
            self.result["overall_assessment"] = {**self.overall, **changes}
            with self.subTest(change=changes), self.assertRaises(InvalidJournalEvidence):
                self.parse()
        self.result.pop("overall_assessment")
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()
