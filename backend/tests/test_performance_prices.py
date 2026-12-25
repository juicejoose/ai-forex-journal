"""Dashboard market reads use offline OANDA fixtures only."""
from copy import deepcopy
from datetime import datetime, timedelta
from unittest import TestCase
from unittest.mock import patch

from market import data as md, hours
from performance_prices import price_outcomes


def ny(value):
    return datetime.fromisoformat(value).replace(tzinfo=hours.NY).astimezone(hours.UTC)


START = ny("2026-10-18T19:00")
LATER = ny("2026-10-23T13:00")


def review(identifier, cutoff=START, side="long", price=1.1):
    return {"review_id": identifier, "side": side, "cutoff_at": cutoff.isoformat(),
            "reference": {"time": cutoff.isoformat(), "basis": "quote_midpoint", "value": price}}


def feed(end, *, start, count):
    rows = []
    for i, opened in enumerate(hours.scheduled_bars(start, start + timedelta(days=count + 1)), 1):
        price = 1.1 + i * .0001
        rows.append({"time": opened.isoformat(), "volume": 1, "complete": True,
                     "mid": {"o": price, "c": price, "h": price + .0001, "l": price - .0001}})
        if len(rows) == count:
            break
    return {"instrument": "EUR_USD", "granularity": "H4", "candles": rows}


class PerformancePricesTests(TestCase):
    def setUp(self):
        self.fetch = self.enterContext(patch.object(md, "_fetch_candles", side_effect=feed))

    def test_unsorted_overlapping_reviews_keep_individual_references_and_directions(self):
        entries = [review("later", START + hours.H4), review("short", side="short"),
                   review("long"), review("other", price=1.10015)]
        original = deepcopy(entries)
        results = price_outcomes(entries, LATER)
        self.assertEqual(entries, original)
        self.fetch.assert_called_once()
        self.assertEqual(self.fetch.call_args.kwargs["start"], ny("2026-10-18T21:00"))
        self.assertEqual(results["long"]["closes"][2]["pips"], 3)
        self.assertEqual(results["short"]["closes"][2]["pips"], -3)
        self.assertEqual(results["later"]["closes"][2]["pips"], 4)
        self.assertEqual(results["other"]["closes"][2]["pips"], 1.5)
        self.assertEqual(len(results["long"]["closes"]), 12)

    def test_no_request_for_pending_reviews_and_no_partial_bar(self):
        self.assertEqual(price_outcomes([], START), {})
        pending = price_outcomes([review("fresh")], START + hours.H4)["fresh"]
        self.assertTrue(all(check["status"] == "pending" for check in pending["checkpoints"]))
        self.assertIsNone(price_outcomes([review("future", LATER)], START)["future"])
        self.fetch.assert_not_called()
        # The provider fixture includes an additional close beyond the review clock.
        result = price_outcomes([review(1)], ny("2026-10-19T10:00"))[1]
        self.assertEqual(len(result["closes"]), 3)
        self.assertEqual([row["status"] for row in result["checkpoints"]], ["complete", "pending", "pending"])

    def test_incomplete_scheduled_close_blocks_only_windows_that_need_it(self):
        def missing(*args, **kwargs):
            payload = feed(*args, **kwargs)
            payload["candles"][3]["complete"] = False
            return payload

        self.fetch.side_effect = missing
        results = price_outcomes([review("first"), review("second", START + 4 * hours.H4)], LATER)
        self.assertEqual([row["status"] for row in results["first"]["checkpoints"]], ["complete", "gap", "gap"])
        self.assertEqual(len(results["second"]["closes"]), 12)

    def test_provider_error_isolated_to_one_batch(self):
        def partial(end, *, start, count):
            if start < START:
                raise md.MarketDataError("Offline", 503)
            return feed(end, start=start, count=count)

        self.fetch.side_effect = partial
        answers = price_outcomes([review(1, ny("2026-01-22T09:00")), review(2), review(3, LATER)], LATER)
        self.assertEqual(self.fetch.call_count, 2)
        self.assertIsNone(answers[1])
        self.assertEqual(len(answers[2]["closes"]), 12)
        self.assertEqual(answers[3]["closes"], [])

    def test_year_of_daily_reviews_batches_dst_and_christmas_without_false_gaps(self):
        start = ny("2026-01-01T12:00")
        items = [review(i, start + timedelta(days=i)) for i in range(365)]
        outcomes = price_outcomes(items, start + timedelta(days=365))
        self.assertLessEqual(self.fetch.call_count, 4)
        self.assertTrue(all(call.kwargs["count"] < 750 for call in self.fetch.call_args_list))
        self.assertTrue(all(o["missing_close"] is None for o in outcomes.values()))
        self.assertEqual(outcomes[358]["first_open"], ny("2026-12-27T17:00").isoformat())
