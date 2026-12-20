"""Full setup scores use only pre-cutoff H4 bars and immutable session results."""
from copy import deepcopy
from datetime import datetime
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from market import data as md
from setups import ai, evidence, scores, storage
from setups.models import SetupInput
from tests.test_setup_evaluator import Clock, ENVIRONMENT, inputs, instant, main, NOW, range_payload, snapshot
import database


def capture(raw, cutoff=NOW):
    with patch.object(md, '_fetch_candles', return_value=raw) as fetch, patch.object(evidence, 'datetime', Clock):
        result = evidence.build_setup_snapshot(SetupInput(**inputs(as_of=cutoff.isoformat())), include_full_score=True)
    fetch.assert_called_once()
    assert fetch.call_args.kwargs['count'] >= 466
    return result


class SetupScoreTests(unittest.TestCase):
    def test_full_average_reuses_frozen_session_and_first_history_bar_gets_lookback(self):
        for when, count in [('2026-10-22T21:00:00', 1), ('2026-10-23T06:00:00', 3), ('2026-10-22T18:00:00', 6)]:
            with self.subTest(when=when):
                saved = capture(range_payload(), instant(when))
                original = snapshot(as_of=instant(when).isoformat())
                for key in ('source_candles', 'zones', 'rule_evaluation', 'data_through'):
                    self.assertEqual(saved[key], original[key])
                self.assertEqual(ai.build_catalog(saved), original['catalog'])
                full = saved['full_setup_score']
                rows, summary = full['candles'], full['summary']
                self.assertEqual((full['history_count'], summary['candle_count']), (160, 160 + count))
                self.assertTrue(summary['complete'])
                self.assertEqual(summary['expected_factors'], 4 * (160 + count))
                self.assertEqual(len(set(summary['candle_ids'])), len(rows))
                self.assertEqual(len(saved['score_warmup']), 160)
                self.assertEqual([row['open_time'] for row in rows],
                                 [row['open_time'] for row in saved['source_candles'][-160-count:]])
                self.assertEqual(rows[-1]['close_time'], saved['data_through'])
                for row, frozen in zip(rows[160:], original['rule_evaluation']['candles'], strict=True):
                    self.assertEqual(row, {k: frozen[k] for k in row})
                for metric in ('bullish_points', 'bearish_points', 'net_score'):
                    self.assertAlmostEqual(summary[metric], sum(row[metric] for row in rows) / len(rows))
                with patch.object(md, '_fetch_candles', side_effect=AssertionError('Unexpected OANDA request')):
                    self.assertEqual(scores.calculate(saved)[0], full)

    def test_every_origin_includes_its_own_score_until_the_same_last_close(self):
        saved = capture(range_payload())
        full = saved['full_setup_score']
        rows = full['candles']
        with patch.object(md, '_fetch_candles', side_effect=AssertionError('Unexpected OANDA request')):
            ranges = scores.range_scores(rows)
        self.assertEqual(len(ranges), len(rows))
        for i, row in enumerate(rows):
            summary = ranges[row['open_time']]
            self.assertEqual(summary['candle_count'], len(rows) - i)
            for metric in ('bullish_points', 'bearish_points', 'net_score'):
                self.assertAlmostEqual(summary[metric], sum(r[metric] for r in rows[i:]) / (len(rows) - i))
        for index, expected in [(0, full['summary']), (160, saved['rule_evaluation']['summary']), (-1, rows[-1])]:
            actual = ranges[rows[index]['open_time']]
            for field in ('net_score', 'bullish_points', 'bearish_points', 'direction'):
                self.assertEqual(actual[field], expected[field])

    def test_unavailable_bar_only_blocks_ranges_that_include_it(self):
        def bar(key, bull, bear, direction):
            return dict(open_time=key, bullish_points=bull, bearish_points=bear, direction=direction)
        result = scores.range_scores([
            bar('A', 5, 0, 'bullish'), bar('B', None, None, 'insufficient_data'),
            bar('C', 1.5, 0, 'bullish'), bar('D', 0, 1.5, 'bearish'), bar('E', 0, 0, 'neutral'),
        ])
        for key in ('A', 'B'):
            self.assertIsNone(result[key]['net_score'])
            self.assertFalse(result[key]['complete'])
        self.assertEqual(result['C']['direction'], 'mixed')
        self.assertEqual(result['C']['bullish_points'], 0.5)
        self.assertEqual(result['D']['net_score'], -0.75)
        self.assertEqual(result['E']['direction'], 'neutral')

    def test_future_forming_and_older_unscored_bars_cannot_change_the_result(self):
        raw = range_payload()
        expected = capture(raw)['full_setup_score']
        for bar in raw['candles'][:20] + raw['candles'][-3:]:
            bar['mid'] = dict.fromkeys('ohlc', '9')
        raw['candles'][-3]['complete'] = False
        self.assertEqual(capture(raw)['full_setup_score'], expected)

    def test_unavailable_inputs_never_shorten_the_average(self):
        raw = range_payload()
        raw['candles'].pop(-50)
        result = capture(raw)['full_setup_score']
        self.assertFalse(result['summary']['complete'])
        self.assertIsNone(result['summary']['net_score'])
        self.assertEqual(result['summary']['candle_count'], 163)

    def test_legacy_reconstruction_checks_version_and_session_before_fetching(self):
        original = snapshot()
        with patch.object(md, '_fetch_candles') as fetch:
            for bad in ('version', 'forming', 'future'):
                saved = deepcopy(original)
                if bad == 'version':
                    saved['rule_evaluation']['rule_set']['revision'] += 1
                elif bad == 'forming':
                    saved['market_data']['candles'][-1]['complete'] = False
                else:
                    saved['cutoff_at'] = saved['market_data']['candles'][-1]['open_time']
                with self.assertRaises(md.MarketDataError):
                    scores.calculate(saved)
            fetch.assert_not_called()


class SetupScoreApiTests(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(database, 'DB_PATH', Path(directory) / 'journal.db'))
        self.enterContext(patch.dict(os.environ, ENVIRONMENT, clear=True))
        self.client = self.enterContext(TestClient(main.app))
        self.enterContext(patch.object(main.client.responses, 'create', side_effect=AssertionError('Unexpected AI request')))

    def test_preview_capture_reopen_and_edit_retain_exact_scores_without_refresh(self):
        request = {key: value for key, value in inputs().items() if key in ('request_id','mode','as_of','include_quote')}
        with patch.object(md, '_fetch_candles', return_value=range_payload()) as fetch:
            response = self.client.post('/setup-previews', json=request)
            self.assertEqual(response.status_code, 201, response.text)
            preview = response.json()
            fetch.assert_called_once()
        full = preview['snapshot']['full_setup_score']
        with patch.object(md, '_fetch_candles', side_effect=AssertionError('Unexpected refresh')):
            saved = self.client.post('/setup-snapshots', json=inputs(preview_id=preview['id'])).json()
            self.assertEqual(saved['snapshot']['full_setup_score'], full)
            self.assertNotIn('range_scores', saved['snapshot'])
            self.assertEqual(saved['range_scores'], scores.range_scores(full['candles']))
            url = '/setup-snapshots/' + saved['id']
            self.assertEqual(self.client.get(url + '/full-score').json(), full)
            self.assertEqual(self.client.get(url).json()['snapshot']['full_setup_score'], full)
            edit = {k: v for k, v in inputs(direction='short').items() if k not in ('mode','as_of','include_quote')}
            updated = self.client.post(url + '/revisions', json=edit)
            self.assertEqual(updated.status_code, 201, updated.text)
            self.assertEqual(updated.json()['snapshot']['full_setup_score'], full)
            self.assertEqual(updated.json()['range_scores'], self.client.get(url).json()['range_scores'])

    def test_legacy_reconstruction_only_fetches_older_seeds_and_leaves_snapshot_intact(self):
        original = snapshot()
        record = storage.store_snapshot(uuid4(), {}, original)
        path = '/setup-snapshots/' + record['id'] + '/full-score'
        boundary = datetime.fromisoformat(original['source_candles'][0]['open_time'])
        raw = range_payload()
        for row in raw['candles']:
            if datetime.fromisoformat(row['time']) >= boundary:
                row['mid'] = dict.fromkeys('ohlc', '9')
        with patch.object(md, '_fetch_candles', return_value=raw) as fetch:
            response = self.client.get(path)
            fetch.assert_called_once_with(boundary, count=180)
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(len(data.pop('preceding')), 160)
        self.assertEqual(data.pop('range_scores'), scores.range_scores(data['candles']))
        self.assertEqual(data.pop('reconstruction_key'), scores.reconstruction_key(data))
        self.assertEqual(data, capture(range_payload())['full_setup_score'])
        with patch.object(md, '_fetch_candles', side_effect=md.MarketDataError('Offline', 503)):
            self.assertEqual(self.client.get(path).status_code, 503)
        self.assertEqual(storage.fetch_snapshot(record['id']), record)
