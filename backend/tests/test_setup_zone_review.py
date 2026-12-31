"""Offline setup zone comparisons, frozen at capture and at the chosen range."""
from copy import deepcopy
from datetime import datetime
import json
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

import database
from market import data as md
from overall_assessment import review_inputs
from setups import ai, scores, storage
from setups.zone_review import assessment_zones
from tests.test_setup_evaluator import ENVIRONMENT, NOW, inputs, main, range_payload, valid_assessment


def fixture():
    raw = range_payload()
    bars = [r for r in raw['candles'] if datetime.fromisoformat(r['time']) + md.CANDLE_DURATION <= NOW][-18:]
    # Resistance. The breakout closes before bar 7, its held retest on bar 7.
    below = (1.1245, 1.1258, 1.1255)
    reject = (1.1250, 1.1264, 1.1256)
    above = (1.1270, 1.1282, 1.1275)
    touch = (1.1264, 1.1279, 1.1272)
    values = [below, reject, below, reject, below, (1.1254, 1.1275, 1.1272), above, touch,
              above, touch, above, (1.1250, 1.1274, 1.1255), below, reject, below, reject, below, reject]
    for bar, (low, high, close) in zip(bars, values, strict=True):
        bar['mid'] = dict(o=str(close), h=str(high), l=str(low), c=str(close))
    level = dict(label='Ceiling', kind='resistance', lower='1.12600', upper='1.12680',
                 origin_at=bars[0]['time'])
    return raw, inputs(zones=[level, dict(level, label='No origin', origin_at=None)])


class SetupZoneReviewTests(unittest.TestCase):
    def setUp(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(database, 'DB_PATH', directory / 'test.db'))
        self.enterContext(patch.dict(os.environ, ENVIRONMENT, clear=True))
        self.client = self.enterContext(TestClient(main.app))
        raw, body = fixture()
        with patch.object(md, '_fetch_candles', return_value=raw):
            captured = self.client.post('/setup-snapshots', json=body)
        self.assertEqual(captured.status_code, 201, captured.text[:200])
        self.record = captured.json()
        self.snap = self.record['snapshot']
        self.path = '/setup-snapshots/' + self.record['id']
        self.start = self.snap['source_candles'][-11]['open_time']
        self.market = self.enterContext(patch.object(md, '_fetch_candles', side_effect=AssertionError('No refetch')))
        self.provider = self.enterContext(patch.object(main.client.responses, 'create', side_effect=self.answer))

    def answer(self, **kwargs):
        payload = json.loads(kwargs['input'])
        result = valid_assessment(self.snap, weighted=True)
        result['zone_comparison'] = 'Earlier resistance gave way, but the latest rejection challenges the idea.'
        for fact in payload['facts']:
            if 'score_window' in fact['evidence'] or (fact['evidence'].get('on_latest_candle')
                                                      and fact['role'] in ('supports', 'conflicts')):
                key = 'supporting_facts' if fact['role'] == 'supports' else 'conflicting_facts'
                if fact['id'] not in result[key]:
                    result[key].append(fact['id'])
        return SimpleNamespace(status='completed', output_text=json.dumps(result))

    def evaluate(self, body):
        response = self.client.post(self.path + '/evaluate', json=body)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'completed', str(response.json().get('error_message')))
        return response.json()

    def test_frozen_input_and_retries_keep_each_range_separate(self):
        body = dict(request_id=str(uuid4()), range_start=self.start)
        first = self.evaluate(body)
        context = first['score_context']
        zones = context['zone_reviews']
        self.assertEqual(list(zones), ['Z1'])
        sent = json.loads(self.provider.call_args.kwargs['input'])
        reaction = sent['evidence_classification']['groups']['zone_reaction']
        self.assertEqual(reaction['category'], 'confirmation')
        self.assertEqual(reaction['use'], 'signal')
        self.assertEqual(reaction['fact_ids'], [zones['Z1']['latest_match']['fact_id']])
        self.assertEqual(zones['Z1']['latest_match']['relation'], 'conflicts')
        self.assertEqual(next(p for p in sent['weighting']['components'] if p['key'] == 'zones')['points'], -12)
        self.assertNotIn('source_candles', sent)
        self.assertNotIn('zone_reviews', sent['score_windows'])
        self.assertEqual(sent['score_windows']['custom']['start'], self.start)
        zone_facts = [f for f in sent['facts'] if 'zone' in f['evidence']]
        self.assertEqual(zone_facts[0]['evidence']['zone'], zones['Z1'])
        self.assertEqual(zone_facts[1]['evidence']['zone']['history']['status'], 'not_requested')
        self.assertTrue(all(f['id'] in first['result']['context_facts'] for f in zone_facts))
        self.assertIn('zone_comparison', self.provider.call_args.kwargs['text']['format']['schema']['required'])
        self.assertEqual(self.evaluate(body), first)
        self.provider.assert_called_once()
        second = self.evaluate(dict(request_id=str(uuid4()), range_start=self.snap['source_candles'][-1]['open_time']))
        changed = second['score_context']['zone_reviews']['Z1']
        self.assertEqual(changed['patterns']['windows']['in_range']['eligible_closes'], 1)
        self.assertEqual(changed['latest_match'], zones['Z1']['latest_match'])
        self.assertEqual(changed['patterns']['counts'], zones['Z1']['patterns']['counts'])
        saved = self.client.get(self.path).json()
        self.assertEqual(saved['evaluations'], [second, first])
        self.assertEqual(saved['snapshot'], self.snap)
        self.market.assert_not_called()

    def test_all_patterns_five_visits_and_a_separate_range_anchor(self):
        zone = assessment_zones(self.snap, self.start)['Z1']
        history = zone['history']
        self.assertEqual(history['visit_count'], 9)
        self.assertEqual([v['id'] for v in history['recent_visits']], [f'Z1-V{i}' for i in range(5, 10)])
        self.assertIn('high', history['recent_visits'][0]['first_candle'])
        previous = history['last_visit_before_range']
        self.assertEqual(previous['id'], 'Z1-V3')
        self.assertEqual(previous['followup']['last_candle']['close_time'], self.start)
        before, during = (zone['patterns']['windows'][key] for key in ('before_range', 'in_range'))
        self.assertEqual((before['eligible_closes'], during['eligible_closes']), (6, 11))
        self.assertEqual(before['per_100_closes']['breakout'], 16.67)
        self.assertEqual(during['per_100_closes']['retest_held'], 9.09)
        self.assertEqual(before['events'][-1]['kind'], 'breakout')
        self.assertEqual(during['events'][0]['breakout_id'], before['events'][-1]['id'])
        self.assertEqual([e['id'] for e in before['events'] + during['events']],
                         [e['id'] for e in self.snap['zones'][0]['patterns']['events']])
        self.assertEqual(zone['latest_match']['relation'], 'conflicts')
        self.assertEqual(zone['latest_match']['event_id'], during['events'][-1]['id'])
        self.assertNotIn('through_entry', zone['patterns']['windows'])

    def test_role_context_is_frozen_at_range_start_without_affecting_the_score(self):
        result = self.evaluate(dict(request_id=str(uuid4()), range_start=self.start))
        sent = json.loads(self.provider.call_args.kwargs['input'])
        fact = next(f for f in sent['facts'] if 'zone' in f['evidence'])
        roles = fact['evidence']['zone']['role_history']
        self.assertEqual(fact['role'], 'context')
        self.assertEqual(roles['original_role'], 'resistance')
        self.assertEqual(roles['at_boundary']['state'], 'potential')
        self.assertEqual(roles['at_boundary']['role'], 'support')
        self.assertEqual(roles['state'], 'confirmed')
        self.assertEqual(roles['role'], 'resistance')
        self.assertNotIn('events', roles)
        self.assertEqual(roles, result['score_context']['zone_reviews']['Z1']['role_history'])
        self.assertIn('role_history', self.provider.call_args.kwargs['instructions'])
        original = deepcopy(self.snap)
        for zone in original['zones']:
            zone.pop('role_history')
        original['catalog'] = ai.build_catalog(original)
        self.assertNotIn('role_history', assessment_zones(original, self.start)['Z1'])
        _, rows = scores.assessment_inputs(original, datetime.fromisoformat(self.start), None)
        context = {**result['score_context'], 'zone_reviews': assessment_zones(original, self.start)}
        baseline = review_inputs(ai.assessment_snapshot(original, context), setup_rows=rows)
        self.assertEqual(baseline['weighting'], sent['weighting'])

    def test_saved_role_events_after_cutoff_are_rejected(self):
        bad = deepcopy(self.snap)
        bad['zones'][0]['role_history']['events'][-1]['close_time'] = '2099-01-01T00:00:00Z'
        with self.assertRaises(md.MarketDataError):
            assessment_zones(bad, self.start)

    def test_same_rejection_supports_a_short_and_earlier_reactions_are_only_context(self):
        raw, body = fixture()
        body['direction'] = 'short'
        with patch.object(md, '_fetch_candles', return_value=raw):
            short = self.client.post('/setup-snapshots', json=body).json()['snapshot']
        latest = assessment_zones(short, self.start)['Z1']['latest_match']
        self.assertEqual((latest['kind'], latest['relation']), ('rejection', 'supports'))
        body['request_id'] = str(uuid4())
        body['as_of'] = self.snap['source_candles'][-2]['close_time']
        with patch.object(md, '_fetch_candles', return_value=raw):
            earlier = self.client.post('/setup-snapshots', json=body).json()['snapshot']
        review = assessment_zones(earlier, self.start)['Z1']
        self.assertTrue(review['patterns']['windows']['in_range']['events'])
        self.assertIsNone(review['latest_match'])

    def test_earlier_records_missing_history_and_chart_only_prices(self):
        old = deepcopy(self.snap)
        old['zones'][0].pop('patterns')
        self.assertEqual(assessment_zones(old, self.start), {})
        self.assertNotIn('zone_comparison', ai.response_format()['schema']['properties'])
        modified = deepcopy(self.snap)
        modified['market_data']['chart_context']['candles'].append(dict(close_time='2099-01-01T00:00:00Z'))
        self.assertEqual(assessment_zones(modified, self.start), assessment_zones(self.snap, self.start))
        for change in [dict(complete=False), dict(close_time='2099-01-01T00:00:00Z')]:
            bad = deepcopy(self.snap)
            bad['source_candles'][-1].update(change)
            with self.assertRaises(md.MarketDataError):
                assessment_zones(bad, self.start)

    def test_cross_boundary_visit_has_no_later_followup_and_prose_is_checked(self):
        attempt = self.evaluate(dict(request_id=str(uuid4()), range_start=self.snap['source_candles'][-2]['open_time']))
        context = attempt['score_context']
        anchor = context['zone_reviews']['Z1']['history']['last_visit_before_range']
        self.assertEqual(anchor['last_candle']['close_time'], context['custom']['start'])
        self.assertEqual(anchor['followup']['candle_count'], 0)
        evidence = ai.assessment_snapshot(self.snap, context)
        attempt['result']['overall_assessment'].pop('verdict')
        ai.parse_assessment(json.dumps(attempt['result']), evidence)
        missing = deepcopy(attempt['result'])
        missing['conflicting_facts'].remove(context['zone_reviews']['Z1']['latest_match']['fact_id'])
        with self.assertRaises(ai.InvalidJournalEvidence):
            ai.parse_assessment(json.dumps(missing), evidence)
        for text in (None, '', 'Buy now.', 'There were 3 rejections.', 'Confirmed breakout.'):
            bad = {**attempt['result'], 'zone_comparison': text}
            if text is None:
                del bad['zone_comparison']
            with self.assertRaises(ai.InvalidJournalEvidence):
                ai.parse_assessment(json.dumps(bad), evidence)
        self.assertEqual(storage.fetch_snapshot(self.record['id'])['snapshot'], self.snap)
