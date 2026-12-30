"""Alignment is signed for the chosen side. Only disjoint completed periods contribute."""
from copy import deepcopy
import json
import unittest

from assessment_weighting import calculate, _verdict
from journals.grounding import InvalidJournalEvidence
from overall_assessment import review_inputs
from setups import ai, scores
from tests.test_review_market_context import candles
from tests.test_setup_evaluator import snapshot, valid_assessment


def make(nets, *, side="long", custom=None, maximum=5):
    rows = candles(len(nets))
    for row, net in zip(rows, nets):
        row.update(net_score=net, direction="bullish" if net > 0 else "bearish" if net < 0 else "neutral")
    end = rows[-1]["close_time"]
    market = {"through": end, "structure": {}, "daily": {}, "weekly": {}}
    data = {"catalog": {"facts": []}, "cutoff_at": end, "data_through": end, "market_context": market}
    definition = {"max_points": maximum}
    if custom is None:
        data.update(trade={"entry_at": rows[0]["open_time"], "direction": side},
                    full_trade={"candles": rows}, rule_set=definition)
    else:
        data.update(entry={"direction": side}, rule_evaluation={"rule_set": definition},
                    score_windows={"custom": {"candle_count": custom, "start": rows[-custom]["open_time"]}})
    return data, rows


def zone(snap, kind, role, time=None):
    facts = snap["catalog"]["facts"]
    facts.append({"id": str(len(facts)), "role": role, "evidence": {
        "pattern_event": {"kind": kind, "close_time": time or snap["data_through"]}}})


def swings(snap, direction="rising", strength="persistent", age=0):
    snap["market_context"]["structure"] = {
        "direction": direction, "persistence": {"strength": strength},
        "highs": [{"confirmed_bars_ago": age + 3}], "lows": [{"confirmed_bars_ago": age}]}


class WeightingTests(unittest.TestCase):
    def test_trade_example_and_short_mirror(self):
        for side, sign, reaction in [("long", 1, "conflicts"), ("short", -1, "supports")]:
            snap, rows = make([1, 3, 4], side=side)
            swings(snap)
            snap["market_context"].update(daily={"direction": "rising"}, weekly={"direction": "falling"})
            zone(snap, "rejection", reaction)
            original = deepcopy(snap)
            result = calculate(snap, None)
            self.assertEqual(snap, original)
            self.assertEqual([c["points"] for c in result["components"]],
                             [sign * v for v in [24, 10, 15, 5, -12, 7, -3]])
            self.assertEqual(result["coverage"], 100)
            self.assertEqual(result["score"], sign * 46)
            self.assertEqual(result["verdict"], "supported" if sign == 1 else "contradicted")

    def test_other_components_outweigh_partial_strategy_but_cannot_reverse_full_strength(self):
        for net, score, verdict in [(2, -23, "mixed"), (1, -34, "contradicted"), (5, 10, "mixed")]:
            snap, rows = make([net] * 6, custom=3)
            swings(snap, "falling")
            snap["market_context"].update(daily={"direction": "falling"}, weekly={"direction": "falling"})
            zone(snap, "retest_held", "conflicts")
            result = calculate(snap, None, setup_rows=rows)
            self.assertEqual((result["score"], result["verdict"]), (score, verdict))

    def test_setup_origin_partitions_and_redistributes_only_empty_segments(self):
        for custom, counts, weights in [(3, [1, 2, 2], [20, 25, 10]), (1, [1, 0, 4], [36.67, 0, 18.33]),
                                        (5, [1, 4, 0], [24.44, 30.56, 0])]:
            snap, rows = make([-5, 0, 2, 4, 5], custom=custom)
            result = calculate(snap, None, setup_rows=rows)
            parts = result["components"][:3]
            self.assertEqual([c["candle_count"] for c in parts], counts)
            self.assertEqual([c["weight"] for c in parts], weights)
            self.assertEqual(result["coverage"], 55)
            if custom == 3:
                self.assertEqual([c["points"] for c in parts], [20, 15, -5])
        for custom in (1, None):
            snap, rows = make([-4], custom=custom, maximum=4)
            self.assertEqual(calculate(snap, None, setup_rows=rows)["score"], -55)

    def test_no_double_counting_or_rewards_for_historical_events(self):
        snap, rows = make([0, 0])
        zone(snap, "retest_held", "supports", rows[0]["close_time"])
        zone(snap, "retest_invalidated", "supports")
        self.assertEqual(calculate(snap, None)["coverage"], 55)
        snap["zones"] = [{"patterns": {"status": "covered"}}]
        self.assertEqual(calculate(snap, None)["coverage"], 70)
        zone(snap, "breakout", "conflicts")
        self.assertEqual(calculate(snap, None)["score"], -10)
        zone(snap, "rejection", "supports")
        zone(snap, "rejection", "supports")
        self.assertEqual(calculate(snap, None)["score"], 12)
        zone(snap, "rejection", "conflicts")
        self.assertEqual(calculate(snap, None)["score"], 0)
        self.assertEqual(calculate(snap, None)["verdict"], "mixed")

    def test_freshness_and_thresholds(self):
        snap, _ = make([0])
        for age, strength, expected in [(5, "persistent", 20), (6, "persistent", 15),
                                        (1, "established", 17.5), (0, "emerging", 15)]:
            swings(snap, "rising", strength, age)
            self.assertEqual(calculate(snap, None)["score"], expected)
        for score, verdict in [(60, "strongly_supported"), (59.99, "supported"), (25, "supported"),
                               (24.99, "neutral"), (0, "neutral"), (-24.99, "neutral"), (-25, "contradicted"),
                               (-59.99, "contradicted"), (-60, "strongly_contradicted")]:
            self.assertEqual(_verdict(score, [{"points": score}]), verdict)

    def test_missing_and_pending_inputs_never_turn_into_zero_scores(self):
        snap, rows = make([4, 5])
        rows[0]["direction"] = "insufficient_data"
        result = calculate(snap, None)
        self.assertEqual((result["score"], result["coverage"]), (30, 30))
        self.assertIsNone(result["components"][1]["points"])
        rows[-1]["net_score"] = None
        self.assertIsNone(calculate(snap, None)["score"])
        snap["full_trade"]["candles"] = []
        result = calculate(snap, "no_new_close")
        self.assertEqual((result["verdict"], result["score"], result["coverage"]), ("insufficient_evidence", None, 0))

    def test_cutoff_and_unscored_inputs(self):
        snap, rows = make([3, 4, 2])
        before = calculate(snap, None)
        snap.update(forming_candle={"if_closed_now": {"net_score": -5}}, unrealized={"pips": 100},
                    review_calendar={"upcoming": ["event"]}, entry_score={"net_score": -5})
        snap["market_context"].update(volatility={"atr_pips": 100}, news={"reports": ["release"]})
        self.assertEqual(before, calculate(snap, None))
        rows[-1]["complete"] = False
        with self.assertRaises(ValueError):
            calculate(snap, None)
        rows[-1]["complete"] = True
        snap["cutoff_at"] = rows[-2]["close_time"]
        with self.assertRaises(ValueError):
            calculate(snap, None)

    def test_model_can_supply_explanations_but_cannot_set_the_score_or_verdict(self):
        snap = snapshot()
        context, rows = scores.assessment_inputs(snap, None)
        context.update(facts=[], market_context={"through": snap["data_through"], "structure": {}, "daily": {}, "weekly": {}})
        frozen = ai.assessment_snapshot(snap, context)
        frozen.update(review_inputs(frozen, setup_rows=rows))
        answer = valid_assessment(snap, weighted=True)
        result = ai.parse_assessment(json.dumps(answer), frozen)
        self.assertEqual(result["overall_assessment"]["verdict"], frozen["weighting"]["overrides"]["final_verdict"])
        for field, value in (("score", 100), ("verdict", "supported"), ("fact_ids", ["unknown"])):
            bad = deepcopy(answer)
            bad["overall_assessment"][field] = value
            with self.assertRaises(InvalidJournalEvidence):
                ai.parse_assessment(json.dumps(bad), frozen)
