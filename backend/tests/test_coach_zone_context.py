"""Offline verification of the evidence visible at each open-trade review."""
from datetime import datetime, timedelta
from unittest import TestCase
from unittest.mock import patch

from market import data as md
from market.zone_history import analyze_zone_history, history_summary
from market.zone_patterns import analyze_zone_patterns
from setups.models import SetupZone
from tests.test_trade_timeline import NOW, provider
from tests.test_zone_history import START, candle
from trades.coach import zone_context
from trades.coach.zone_context import coach_zone_context, earlier_zone_candles


ABOVE = (1.102, 1.104, 1.103)
TOUCH = (1.1005, 1.103, 1.102)
BELOW = (1.097, 1.099, 1.098)
RETEST = (1.097, 1.1005, 1.099)


def review(rows, entry, origin=START, cutoff=None):
    zone = dict(id='Z1', kind='support', lower='1.10000', upper='1.10100',
                origin_at=origin.isoformat() if origin else None)
    cutoff = cutoff or datetime.fromisoformat(rows[-1]['close_time'])
    zone['history'] = analyze_zone_history(zone, rows, cutoff)
    zone['patterns'] = analyze_zone_patterns(zone, rows, cutoff, zone['history'])
    return coach_zone_context(zone, rows, entry)


class ZoneContextTests(TestCase):
    def test_five_detailed_visits_plus_last_at_entry_and_all_events(self):
        rows = [candle(i, *(TOUCH if i % 2 else ABOVE)) for i in range(15)]
        entry = START + timedelta(hours=8)
        zone = review(rows, entry)
        history = zone['history']
        self.assertEqual(history['visit_count'], 7)
        self.assertEqual([v['id'] for v in history['recent_visits']], [f'Z1-V{i}' for i in range(3, 8)])
        self.assertEqual(history['omitted_visits'], 2)
        self.assertEqual(history['recent_visits'][-1]['first_candle']['low'], TOUCH[0])
        self.assertEqual(history['last_visit_through_entry']['id'], 'Z1-V1')
        self.assertEqual(history['last_visit_through_entry']['followup']['candle_count'], 0)
        windows = zone['patterns']['windows']
        self.assertEqual(windows['through_entry']['counts']['rejection'], 1)
        self.assertEqual(windows['since_entry']['counts']['rejection'], 6)
        self.assertEqual(windows['since_entry']['eligible_closes'], 13)
        self.assertEqual(windows['since_entry']['per_100_closes']['rejection'], 46.15)
        self.assertEqual([e['id'] for w in windows.values() for e in w['events']],
                         [f'Z1-P{i}' for i in range(1, 8)])
        self.assertNotIn('evidence', windows['through_entry']['events'][0])
        self.assertEqual(len(zone['patterns']['recent_events']), 3)
        # Shared setup summaries retain their own limit.
        raw = analyze_zone_history(zone, rows, START + timedelta(hours=60))
        self.assertEqual(len(history_summary(raw)['recent_visits']), 3)

    def test_cross_entry_retest_cannot_change_through_entry_or_visit_followup(self):
        rows = [candle(i, *v) for i, v in enumerate([ABOVE, TOUCH, BELOW, RETEST])]
        entry = START + timedelta(hours=13)
        baseline = review(rows, entry, cutoff=entry)
        self.assertIsNone(baseline['patterns']['windows']['since_entry']['counts'])
        for value, status in [(RETEST, 'retest_held'), (ABOVE, 'retest_invalidated')]:
            after = review(rows[:3] + [candle(3, *value)], entry)
            windows = after['patterns']['windows']
            self.assertEqual(windows['through_entry'], baseline['patterns']['windows']['through_entry'])
            self.assertEqual(after['history']['last_visit_through_entry'],
                             baseline['history']['last_visit_through_entry'])
            self.assertEqual(windows['through_entry']['events'][-1]['kind'], 'breakout')
            self.assertEqual(windows['since_entry']['events'][0]['breakout_id'], 'Z1-P2')
            self.assertEqual(windows['since_entry']['counts'][status], 1)

    def test_continuous_visit_straddling_entry_is_one_visit(self):
        rows = [candle(i, *v) for i, v in enumerate([ABOVE, TOUCH, TOUCH, ABOVE])]
        history = review(rows, START + timedelta(hours=9))['history']
        self.assertEqual(history['visit_count'], 1)
        self.assertEqual(history['last_visit_through_entry']['overlap_candles'], 1)
        self.assertEqual(history['recent_visits'][0]['overlap_candles'], 2)
        self.assertEqual(history['last_visit_through_entry']['end_status'], 'overlapping_at_cutoff')

    def test_missing_origin_single_candle_gap_and_partial_coverage(self):
        rows = [candle(i, *TOUCH) for i in [0, 2, 3]]
        for data, origin in [(rows, None), (rows[:1], START), (rows[:2], START)]:
            result = review(data, START, origin)
            self.assertIsNone(result['history']['last_visit_through_entry'])
            for window in result['patterns']['windows'].values():
                self.assertIsNone(window['per_100_closes'])
                self.assertEqual(window['events'], [])
        result = review(rows, START)
        self.assertEqual(result['history']['status'], 'partial_history')
        self.assertEqual(result['patterns']['windows']['since_entry']['eligible_closes'], 1)

    def test_paginated_backfill_only_adds_completed_earlier_rows(self):
        fetch = provider(NOW)
        data = fetch(NOW, count=28)['candles']
        first = data[-2]['time']
        source = [{'open_time':first}]
        zone = SetupZone(label='Floor', kind='support', lower='1.10', upper='1.11', origin_at=data[-9]['time'])
        with patch.object(md, '_fetch_candles', side_effect=fetch) as request, patch.object(zone_context, 'PAGE_SIZE', 4):
            self.assertEqual(earlier_zone_candles([], source), [])
            self.assertEqual(earlier_zone_candles([zone.model_copy(update={'origin_at':NOW})], source), [])
            request.assert_not_called()
            past = earlier_zone_candles([zone], source)
            self.assertEqual([row['open_time'] for row in past], [r['time'] for r in data[-9:-2]])
            self.assertEqual(request.call_count, 2)
            self.assertLessEqual(past[-1]['close_time'], first)
            request.side_effect = md.MarketDataError('No earlier prices')
            self.assertEqual(earlier_zone_candles([zone], source), [])
