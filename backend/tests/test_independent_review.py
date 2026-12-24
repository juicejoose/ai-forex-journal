"""Both review types share these constraints. No live providers."""
import json
import unittest
from copy import deepcopy

from journals.grounding import InvalidJournalEvidence
from setups import ai
from tests.test_setup_evaluator import snapshot, valid_assessment


class IndependentReviewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.snapshot = snapshot()

    def setUp(self):
        self.snap = deepcopy(self.snapshot)
        self.answer = valid_assessment(self.snap)
        self.review = self.answer["independent_review"]
        self.fact = self.review["perspective"]["fact_ids"][0]

    def parse(self):
        return ai.parse_assessment(json.dumps(self.answer), self.snap)

    def test_references_are_scoped_to_the_saved_attempt(self):
        custom = {"id": "score_custom", "role": "supports", "text": "Custom range",
                  "evidence": {"score_window": "custom"}}
        self.review["perspective"]["fact_ids"] = [self.fact, custom["id"]]
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()
        self.snap = ai.assessment_snapshot(self.snap, {"facts": [custom]})
        self.answer["supporting_facts"].append(custom["id"])
        self.assertEqual(self.parse(), self.answer)

    def test_requires_an_actual_conflict_when_available(self):
        facts = self.snap["catalog"]["facts"]
        self.assertTrue(any(f["role"] == "conflicts" for f in facts))
        other = next(f["id"] for f in facts if f["role"] != "conflicts")
        self.review["counterargument"]["fact_ids"] = [other]
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()

    def test_can_question_a_premise_without_inventing_a_conflict_or_condition(self):
        catalog = self.snap["catalog"]
        catalog["facts"] = [f for f in catalog["facts"] if f["role"] != "conflicts"]
        catalog["conditions"] = []
        self.answer = valid_assessment(self.snap)
        result = self.parse()
        self.assertIsNone(result["independent_review"]["check_id"])
        self.assertEqual(result["conflicting_facts"], [])
        self.assertEqual(result["assessment"], self.answer["assessment"])

    def test_disallows_calendar_references_in_both_formats(self):
        for evidence in ({"economic_calendar": {}}, {"scope": "economic_calendar"}):
            self.snap = deepcopy(self.snapshot)
            self.snap["catalog"]["facts"].append({"id": "calendar", "role": "context", "evidence": evidence})
            self.answer = valid_assessment(self.snap)
            self.assertEqual(self.parse(), self.answer)
            self.answer["independent_review"]["blind_spots"][0]["fact_ids"] = ["calendar"]
            with self.subTest(evidence=evidence), self.assertRaises(InvalidJournalEvidence):
                self.parse()

    def test_observations_require_distinct_known_facts_and_qualitative_prose(self):
        for ids in ([], ["unknown"], [self.review["check_id"]], [self.fact, self.fact]):
            self.review["perspective"]["fact_ids"] = ids
            with self.subTest(ids=ids), self.assertRaises(InvalidJournalEvidence):
                self.parse()
        self.review["perspective"]["fact_ids"] = [self.fact]
        for text in ("", "Price is 1.4000.", "There are three patterns.", "Buy now.",
                     "Move your stop.", "Buy EUR/USD.", "Go long.", "A confirmed rejection guarantees profit.",
                     self.review["counterargument"]["explanation"]):
            self.review["perspective"]["explanation"] = text
            with self.subTest(text=text), self.assertRaises(InvalidJournalEvidence):
                self.parse()

    def test_requires_bounded_blind_spots_and_separate_condition_ids(self):
        original = deepcopy(self.review)
        extra = {"explanation": "A zone may be a retrospective annotation.", "fact_ids": [self.fact]}
        spots = [*original["blind_spots"], extra]
        self.review["blind_spots"] = spots
        self.review["check_id"] = next(c["id"] for c in self.snap["catalog"]["conditions"]
                                       if c["kind"] == "invalidation")
        self.assertEqual(self.parse(), self.answer)
        third = dict(extra, explanation="A matched rule may be short lived.")
        for change in ({"blind_spots": []}, {"blind_spots": [*spots, third]}, {"check_id": self.fact},
                       {"check_id": "missing"}, {"net_score": 5}, {"assessment": "supported"}):
            self.answer["independent_review"] = {**original, **change}
            with self.subTest(fields=change.keys()), self.assertRaises(InvalidJournalEvidence):
                self.parse()
        del self.answer["independent_review"]
        with self.assertRaises(InvalidJournalEvidence):
            self.parse()
