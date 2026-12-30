"""Offline checks for the prose in each assessment tab."""
import json
import unittest

from journals.grounding import InvalidJournalEvidence
from setups import ai as setup
from setups.zone_review import assessment_zones
from tests.test_setup_evaluator import snapshot, valid_assessment
from tests.test_trade_coach import assessment
from trades.coach import ai as coach


class AssessmentLanguageTests(unittest.TestCase):
    def check_fields(self, parse, frozen, answer, fields):
        parsed = parse(json.dumps(answer), frozen)
        for section, key in fields:
            original = section[key]
            for text in ("Move your stop.", "Go long.", "Buy EUR/USD.", "You should go short.",
                         "If support holds, sell EUR/USD.", "Enter a long trade now.",
                         "Close the trade.", "Hold the trade.", "This is guaranteed.",
                         "A confirmed breakout.", "The move was 30 pips."):
                with self.subTest(field=key, text=text), self.assertRaises(InvalidJournalEvidence):
                    section[key] = text
                    parse(json.dumps(answer), frozen)
            section[key] = original
        return parsed

    def test_setup_explanation_and_both_comparisons(self):
        zone = dict(label="Floor", kind="support", lower="1.10000", upper="1.10100",
                    origin_at=snapshot()["source_candles"][-12]["open_time"])
        frozen = snapshot(zones=[zone])
        frozen["zone_reviews"] = assessment_zones(frozen, frozen["source_candles"][-1]["open_time"])
        answer = valid_assessment(frozen)
        answer["zone_comparison"] = "A close below support could weaken the long premise."
        self.check_fields(setup.parse_assessment, frozen, answer,
                          [(answer, key) for key in ("explanation", "score_comparison", "zone_comparison")])

    def test_trade_prose_is_checked_but_the_traders_exact_premise_is_preserved(self):
        trade = {"direction": "long", "entry_reason": "Go long. My target was 30 pips."}
        catalog = {"facts": [{"id": "F1", "role": "supports", "required": True, "evidence": {}}],
                   "conditions": [], "readout": {"hold_closes": 1, "strategy_alignment": "supported"}}
        weighting = {"overrides": {"final_verdict": "supported", "triggers": []}}
        frozen = {"trade": trade, "catalog": catalog, "premise_evidence": [], "weighting": weighting}
        answer = assessment({**catalog, "trade": trade, "weighting": weighting,
                             "overall_basis": {"limitation": None}})
        answer["main_concern"] = "A stop near support may be vulnerable to normal volatility."
        parsed = self.check_fields(coach.parse, frozen, answer, [
            (answer, "summary"), (answer, "main_concern"), (answer["premise_checks"][0], "explanation"),
            (answer["independent_review"]["perspective"], "explanation"),
            (answer["overall_assessment"], "explanation"),
            (answer["overall_assessment"]["second_opinion"], "explanation"),
        ])
        self.assertEqual(parsed["premise_checks"][0]["excerpt"], trade["entry_reason"])
