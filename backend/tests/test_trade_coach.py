"""Offline coach contracts, causal evidence, immutability and request lifecycle."""
from copy import deepcopy
from datetime import datetime, timedelta
from decimal import Decimal
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4
from fastapi.testclient import TestClient
from tests.test_setup_evaluator import main, ENVIRONMENT, quote_at, snapshot, sample_independent_review, sample_overall
from tests.test_trade_log import trade, full_exit
from tests.test_trade_timeline import provider, at, NOW, ENTERED
import database as db
from overall_assessment import review_inputs
from trades import storage as td
from trades.coach import storage as cd
from trades.coach import evidence as cm
from trades.coach import outcomes
from trades.coach import ai
from market import data as md
from setups import evidence as sm
from setups import storage as sd
from trades.coach.models import CoachRequest
from trades.coach.readout import hold_alignment
from trades.coach.premise import _fill_proximity, premise_evidence
from setups.models import SetupZone
from journals.grounding import InvalidJournalEvidence

class Clock(datetime):
    value=NOW
    @classmethod
    def now(cls,tz=None):return cls.value.astimezone(tz)


def assessment(catalog):
    facts=catalog['facts']
    support=[f['id'] for f in facts if f['role']=='supports'][:12]
    conflict=[f['id'] for f in facts if f['role']=='conflicts'][:12]
    premise = {'source':'entry_reason','excerpt':catalog['trade']['entry_reason'][:400],
               'window':'at_entry','status':'unverifiable',
               'explanation':'The entry note does not identify a measurable condition.', 'evidence_ids':[]}
    return {'premise_checks':[premise],'summary':'The completed factor readings provide a technical view of support and conflict for the recorded trade direction. Further confirmation remains uncertain.',
            'main_concern':'Initial management levels may differ from the current plan.',
            'independent_review': sample_independent_review(catalog),
            'overall_assessment': sample_overall(catalog, catalog['overall_basis']['limitation']),
            'supporting_facts':support,'conflicting_facts':conflict,
            'change_facts':[f['id'] for f in facts if f['role']=='change'],
            'context_facts':[f['id'] for f in facts if f['role'] in ('context','missing') and f['required']],
            'watch_conditions':[c['id'] for c in catalog['conditions'] if c['kind']=='watch'][:2],
            'invalidation_conditions':[c['id'] for c in catalog['conditions'] if c['kind']=='invalidation'][:2]}


class HoldAlignmentTests(unittest.TestCase):
    def test_all_closes_count_and_short_reverses_only_trade_alignment(self):
        nets = [0.5, 1, 1, 0.5, 0.5, -1, -0.5, -3, -4]
        rows = [{'net_score': n, 'direction': 'bullish' if n > 0 else 'bearish'} for n in nets]
        hold = {'candles': rows, 'summary': {'net_score': sum(nets) / len(rows)}}
        for side, latest, previous in [('long', 'opposing', 'supportive'), ('short', 'supportive', 'opposing')]:
            history = hold_alignment({'trade': {'direction': side}, 'full_trade': hold})
            self.assertEqual(history['latest_run'], {'status': latest, 'count': 4})
            self.assertEqual(history['previous_run'], {'status': previous, 'count': 5})
            self.assertEqual(history['total'], 9)
            self.assertEqual(history['counts'][latest], 4)
            self.assertEqual(history['recent_nets'], [-3, -4])
            self.assertAlmostEqual(history['average_net'], -5 / 9)

    def test_ties_and_incomplete_scores_break_directional_runs(self):
        rows = [{'direction': key, 'net_score': n} for key, n in
                [('bullish', 1), ('mixed', 0), ('neutral', 0), ('bullish', 2)]]
        snapshot = {'trade': {'direction': 'long'}, 'full_trade': {'candles': rows, 'summary': {'net_score': .75}}}
        history = hold_alignment(snapshot)
        self.assertEqual(history['latest_run'], {'status': 'supportive', 'count': 1})
        self.assertEqual(history['previous_run'], {'status': 'balanced', 'count': 2})
        rows.append({'direction': 'insufficient_data', 'net_score': 2})
        history = hold_alignment(snapshot)
        self.assertEqual(history['counts'], {'supportive': 2, 'opposing': 0, 'balanced': 2, 'unavailable': 1})
        self.assertEqual(history['latest_run'], {'status': 'unavailable', 'count': 1})
        self.assertEqual(history['recent_nets'], [2, None])
        self.assertIsNone(history['average_net'])
        self.assertIsNone(hold_alignment({}))


class EntryZoneProximityTests(unittest.TestCase):
    def test_inclusive_range_and_zone_edges(self):
        for kind in ('support', 'resistance'):
            zone = SetupZone(label='Band', kind=kind, lower='1.09800', upper='1.10000')
            for price, description in (
                ('1.10100', '10.0 pips above the upper edge'),
                ('1.09700', '10.0 pips below the lower edge'),
                ('1.10101', '10.1 pips above the upper edge'),
                ('1.09699', '10.1 pips below the lower edge'),
                ('1.10000', 'at the upper edge of Band'),
                ('1.09800', 'at the lower edge of Band'),
                ('1.09900', 'inside Band'),
            ):
                with self.subTest(kind=kind, price=price):
                    text = _fill_proximity(zone, Decimal(price), None)
                    self.assertIn(description, text)
                    if description.startswith('10.'):
                        expected = ', within the 10-pip' if description.startswith('10.0') else ', outside the 10-pip'
                        self.assertIn(expected, text)
            level = zone.model_copy(update={'lower': zone.upper})
            self.assertIn('at the marked level', _fill_proximity(level, level.upper, None))

    def test_comparison_uses_only_the_preceding_completed_close_on_the_same_side(self):
        zone = SetupZone(label='Support 1', kind='support', lower='1.08810', upper='1.09559')
        closed = '2026-11-26T02:00:00+00:00'
        entered = '2026-11-26T03:39:00+00:00'
        row = {'close_time': closed, 'close': 1.09662}
        baseline = {'covers_latest_scheduled_close': True, 'data_through': closed,
                    'candle': {'close_time': closed, 'direction': 'insufficient_data', 'factors': []}}
        snapshot = {'trade': {'entry_at': entered, 'entry_price': '1.09573'}, 'entry_score': baseline,
                    'full_trade': {'candles': []}}
        later = {'close_time': '2026-11-26T06:00:00+00:00', 'close': 1.10}
        def fill_fact(rows):
            facts = premise_evidence(snapshot, rows, [zone])
            return next(f for f in facts if f.get('kind') == 'entry_zone_proximity')
        fact = fill_fact([row, later])
        self.assertEqual((fact['window'], fact['through']), ('at_entry', entered))
        self.assertIn('1.4 pips above the upper edge', fact['text'])
        self.assertIn('10.3 pips above', fact['text'])
        self.assertIn('8.9 pips closer', fact['text'])
        self.assertIn('0.4 pips farther', fill_fact([{**row, 'close': 1.09569}])['text'])
        self.assertIn('same distance', fill_fact([{**row, 'close': 1.09573}])['text'])
        for rows in ([], [later], [{**row, 'close': 1.09559}], [{**row, 'close': 1.08799}]):
            self.assertNotIn('preceding H4 close', fill_fact(rows)['text'])
        snapshot['trade']['entry_at'] = closed
        self.assertNotIn('preceding H4 close', fill_fact([row])['text'])
        snapshot['trade']['entry_at'] = entered
        baseline['covers_latest_scheduled_close'] = False
        self.assertIn('1.4 pips above', fill_fact([row])['text'])
        self.assertNotIn('preceding H4 close', fill_fact([row])['text'])


class CoachTests(unittest.TestCase):
    def setUp(self):
        root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(db,'DB_PATH',root/'test.db'))
        self.enterContext(patch.dict(os.environ,ENVIRONMENT,clear=True))
        self.client=self.enterContext(TestClient(main.app))
        Clock.value=NOW
        self.enterContext(patch.object(cm,'datetime',Clock))
        self.enterContext(patch('trades.coach.evidence.refresh_calendar'))
        self.enterContext(patch.object(cd,'datetime',Clock))
        self.market=self.enterContext(patch.object(md,'_fetch_candles',side_effect=provider(NOW)))
        self.quote=self.enterContext(patch.object(sm,'fetch_quote',return_value=quote_at(NOW)))
        self.ai=self.enterContext(patch.object(main.client.responses,'create',side_effect=self.fake_ai))

    def fake_ai(self,**kwargs):
        payload=json.loads(kwargs['input'])
        return SimpleNamespace(status='completed',output_text=json.dumps(assessment(payload)),model='test-model',id='test-response')

    def create(self,**overrides):
        response=self.client.post('/trades',json=trade(**{'entry_at':ENTERED,**overrides}))
        self.assertEqual(response.status_code,201,response.text)
        return response.json()

    def url(self,record):return '/trades/'+record['id']+'/coach-reviews'

    def test_archived_inputs_match_provider_call_without_refresh_or_cross_trade_access(self):
        record, other = self.create(), self.create()
        body = {'request_id': str(uuid4()), 'observations': 'Watch the prior high.'}
        result = self.review(record, body)
        sent = self.ai.call_args.kwargs
        suffix = '/' + result['id'] + '/inputs'
        self.market.reset_mock()
        self.quote.reset_mock()
        with patch.object(ai, 'INSTRUCTIONS', 'Newer instructions'):
            self.assertEqual(self.review(record, body), result)
            response = self.client.get(self.url(record) + suffix)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['cache-control'], 'no-store')
        self.assertEqual(response.json(), {'request': sent})
        self.assertNotIn('request', result)
        self.assertEqual(self.client.get(self.url(other) + suffix).status_code, 404)
        self.assertEqual(self.client.delete('/trades/' + record['id']).status_code, 204)
        self.assertEqual(self.client.get(self.url(record) + suffix).status_code, 404)
        with db.get_connection() as con:
            self.assertEqual(con.execute('SELECT count(*) FROM trade_assessment_inputs').fetchone()[0], 0)
        self.market.assert_not_called()
        self.quote.assert_not_called()
        self.ai.assert_called_once()

    def test_refresh_over_christmas_then_reopen_and_reject_missing_real_close(self):
        from tests.test_market_hours import christmas_feed, HOLIDAY, EVE, REOPEN
        source = christmas_feed()
        self.market.side_effect = None
        self.market.return_value = source
        Clock.value = HOLIDAY
        with patch.object(td, 'datetime', Clock), patch.object(sm, 'datetime', Clock):
            record = self.create(entry_at='2026-12-24T10:00:00-05:00')
            first = self.review(record)
            snap = first['snapshot']
            self.assertEqual(snap['data_through'], EVE.isoformat())
            self.assertTrue(snap['covers_latest_close'])
            self.assertEqual(len(snap['full_trade']['candles']), 2)
            self.assertIsNone(snap['forming_candle'])
            self.assertEqual(snap['reference_price']['basis'], 'last_completed_close')
            self.quote.assert_not_called()
            sent = json.loads(self.ai.call_args.kwargs['input'])
            self.assertEqual(sent['market_closure']['name'], 'Christmas Day')
            self.assertEqual(sent['weighting']['through'], EVE.isoformat())
            Clock.value = REOPEN + timedelta(hours=4)
            self.quote.side_effect = md.MarketDataError('No quote in this fixture')
            after = self.review(record)['snapshot']
            self.assertIsNone(after['market_closure'])
            self.assertEqual(len(after['full_trade']['candles']), 3)
            self.assertEqual(len(after['weighting']['overrides']['recent']), 3)
            self.assertEqual(after['data_through'], Clock.value.isoformat())
            self.assertEqual(self.client.get(self.url(record)+'/'+first['id']).json()['snapshot'], snap)
            # Even an older, genuinely missing bar in the same trade must still block the review.
            source['candles'] = [r for r in source['candles'] if r['time'] != (EVE-timedelta(hours=4)).isoformat()]
            failed = self.client.post(self.url(record), json={'request_id': str(uuid4())}).json()
            self.assertEqual(failed['status'], 'failed')
            self.assertIn('missing', failed['error_message'])
            self.assertIn('Dec 24, 2026 at 01:00 PM EST', failed['error_message'])
            self.assertEqual(self.ai.call_count, 2)

    def review(self,record,body=None):
        response=self.client.post(self.url(record),json=body or {'request_id':str(uuid4())})
        self.assertEqual(response.status_code,200,response.text)
        result=response.json()
        self.assertEqual(result['status'],'completed',result.get('error_message'))
        return result

    def outcome(self, record, review, now, expected=200):
        path = self.url(record) + '/' + review['id'] + '/outcome'
        with patch.object(outcomes, 'datetime', Clock), patch.object(Clock, 'value', now):
            response = self.client.get(path)
        self.assertEqual(response.status_code, expected, response.text[:250])
        return response.json()

    def test_outcome_preserves_market_path_after_exit_and_keeps_actual_fills_separate(self):
        record = self.create(entry_price='1.12600', initial_stop_loss=None, initial_take_profit=None)
        review = self.review(record)
        later = NOW + timedelta(hours=56)
        self.market.side_effect = provider(later)
        self.market.reset_mock()
        before = self.outcome(record, review, NOW)
        self.assertEqual(before['outcome']['closes'], [])
        self.assertTrue(all(c['status'] == 'pending' for c in before['outcome']['checkpoints']))
        self.market.assert_not_called()
        open_view = self.outcome(record, review, later)
        self.assertIsNone(open_view['execution']['actual_pips'])
        self.assertEqual(len(open_view['outcome']['closes']), 12)
        self.assertEqual(self.market.call_count, 1)
        self.assertEqual(self.market.call_args.kwargs['start'], NOW + timedelta(hours=2))
        self.assertEqual(open_view['outcome']['reference'], review['snapshot']['reference_price'])
        self.assertEqual(open_view['outcome']['reference']['value'], 1.127)
        # The fourth bar spans the recorded exit. It remains review-only context.
        exited = NOW + timedelta(hours=15)
        body = full_exit(exit_price='1.12550', exit_at=exited.isoformat())
        closed = self.client.post('/trades/'+record['id']+'/close', json=body).json()
        with db.get_connection() as con:
            original = list(con.iterdump())
        saved = self.outcome(record, review, later)
        self.assertEqual(saved['outcome'], open_view['outcome'])
        self.assertEqual(saved['execution']['actual_pips'], '-5.0')
        self.assertEqual(saved['execution']['actual_pips'], closed['result']['pips'])
        self.assertEqual(saved['execution']['review_to_exit_pips'], -15)
        self.assertEqual(saved['execution']['exit_at'], exited.isoformat())
        self.assertEqual(self.client.get(self.url(record)+'/'+review['id']).json(), review)
        with db.get_connection() as con:
            self.assertEqual(list(con.iterdump()), original)
        self.assertEqual(self.ai.call_count, 1)
        self.assertNotIn('outcome', review['snapshot'])

    def test_outcome_short_direction_and_different_reviews_use_their_own_references(self):
        record = self.create(direction='short', initial_stop_loss=None, initial_take_profit=None)
        first = self.review(record)
        Clock.value = NOW + timedelta(hours=4)
        later = NOW + timedelta(hours=60)
        self.market.side_effect = provider(later)
        self.quote.side_effect = md.MarketDataError('Offline')
        second = self.review(record)
        closed = self.client.post('/trades/'+record['id']+'/close', json=full_exit(
            exit_at=(NOW+timedelta(hours=10)).isoformat(), exit_price='1.12550')).json()
        one = self.outcome(record, first, later)
        two = self.outcome(record, second, later)
        self.assertEqual(one['outcome']['side'], 'short')
        self.assertEqual(one['execution']['review_to_exit_pips'], 15)
        self.assertEqual(one['execution']['actual_pips'], closed['result']['pips'])
        self.assertEqual(one['outcome']['closes'][0]['pips'], round((1.127-one['following'][0]['close'])*10000, 2))
        self.assertNotEqual(one['outcome']['first_open'], two['outcome']['first_open'])
        self.assertEqual(two['outcome']['reference']['basis'], 'last_completed_close')
        self.assertEqual(two['outcome']['reference'], second['snapshot']['reference_price'])
        self.assertEqual(two['review_id'], second['id'])
        self.assertEqual(self.ai.call_count, 2)

    def test_outcome_gap_and_forming_candle_never_advance_checkpoints(self):
        record = self.create()
        review = self.review(record)
        later = NOW + timedelta(hours=15)
        self.market.side_effect = provider(later)
        data = self.outcome(record, review, later)
        self.assertEqual(len(data['following']), 3)
        self.assertEqual([c['status'] for c in data['outcome']['checkpoints']], ['complete', 'pending', 'pending'])
        raw = provider(later)(None, start=NOW)
        raw['candles'].pop(1)
        self.market.side_effect = None
        self.market.return_value = raw
        gap = self.outcome(record, review, later)['outcome']
        self.assertEqual(len(gap['closes']), 1)
        self.assertTrue(all(c['status'] == 'gap' for c in gap['checkpoints']))
        self.assertEqual(self.ai.call_count, 1)

    def test_outcome_for_backdated_exit_or_corrected_entry_is_market_only(self):
        for corrected in (False, True):
            record = self.create()
            review = self.review(record)
            if corrected:
                entry = {k:v for k,v in record['entry'].items() if k != 'setup_id'}
                entry.update(direction='short', initial_stop_loss=None, initial_take_profit=None)
                edit = self.client.post('/trades/'+record['id']+'/edits', json={
                    'request_id': str(uuid4()), 'entry': entry, 'expected_revision': 0, 'exit': None})
                self.assertEqual(edit.status_code, 200, edit.text[:240])
            exit_at = NOW + timedelta(hours=4 if corrected else -1)
            saved = self.client.post('/trades/'+record['id']+'/close', json=full_exit(exit_at=exit_at.isoformat()))
            self.assertEqual(saved.status_code, 200, saved.text[:200])
            latest = NOW + timedelta(hours=56)
            self.market.side_effect = provider(latest)
            data = self.outcome(record, review, latest)
            self.assertEqual(data['execution']['same_entry'], not corrected)
            self.assertEqual(data['review_revision'], 0)
            self.assertEqual(data['execution']['trade_revision'], int(corrected))
            self.assertIsNone(data['execution']['review_to_exit_pips'])
            self.assertEqual(data['outcome']['side'], 'long')
            self.assertEqual(data['execution']['actual_pips'], saved.json()['result']['pips'])

    def test_outcome_rejects_wrong_trade_unfinished_or_missing_review_before_market_access(self):
        a, b = self.create(), self.create()
        review = self.review(a)
        pending, _ = cd.reserve(a['id'], CoachRequest(request_id=uuid4()), 'test', 'test')
        self.market.reset_mock()
        later = NOW + timedelta(days=3)
        self.outcome(b, review, later, 404)
        self.outcome(a, {'id': str(uuid4())}, later, 404)
        self.outcome(a, pending, later, 409)
        cd.finish(pending['id'], error='Offline')
        self.outcome(a, pending, later, 409)
        self.market.assert_not_called()
        self.market.side_effect = md.MarketDataError('Market data unavailable', 503)
        self.outcome(a, review, later, 503)
        self.assertEqual(self.ai.call_count, 1)

    def test_coach_freezes_entry_schedule_and_only_exposes_a_later_result_at_review(self):
        from events.sources import FED_FEED, fed_month
        entry_at = at(ENTERED)
        release_at = entry_at + timedelta(hours=1)
        source = fed_month(entry_at.date())
        scheduled = dict(at=release_at.isoformat(), currency='USD', title='FOMC rate decision', url=source)
        def observe(url, captured, event):
            with db.get_connection(write=True) as con:
                con.execute('INSERT INTO calendar_observations VALUES(?,?,?)',
                            (url, captured.isoformat(), json.dumps([event])))
        observe(source, entry_at-timedelta(minutes=5), scheduled)
        record = self.create()
        original = record['context']['original_entry_calendar']
        self.assertEqual(original['upcoming'],[scheduled])
        observe(FED_FEED, release_at+timedelta(minutes=2), {**scheduled,'result':'Published range'})
        review = self.review(record)
        snap = review['snapshot']
        self.assertEqual(snap['entry_calendar'],original)
        self.assertEqual(snap['review_calendar']['recent'][0]['release']['result'],'Published range')
        self.assertEqual(snap['market_context']['news']['reports'][0]['result'], 'Published range')
        self.assertEqual(review['result']['independent_review']['news_read']['fact_ids'], ['fed'])
        facts = snap['premise_evidence']
        self.assertTrue(any(f['window']=='at_entry' and 'FOMC' in f['text'] for f in facts))
        self.assertFalse(any(f['window']=='at_entry' and 'Published range' in f['text'] for f in facts))
        self.assertTrue(any(f['window']=='since_entry' and 'Published range' in f['text'] for f in facts))
        self.assertEqual(self.client.get(self.url(record)+'/'+review['id']).json()['snapshot'], snap)

    def test_upcoming_cpi_reaches_model_input_only_after_it_was_observed(self):
        from events.sources import BLS_CPI, cpi_event
        record = self.create()
        cpi = cpi_event(NOW + timedelta(days=1))
        with db.get_connection(write=True) as con:
            con.execute('INSERT INTO calendar_observations VALUES(?,?,?)',
                        (BLS_CPI, (NOW-timedelta(seconds=1)).isoformat(), json.dumps([cpi])))
        review = self.review(record)
        model_input = json.loads(self.ai.call_args.kwargs['input'])
        calendar = next(f['evidence'] for f in model_input['facts'] if f['evidence'].get('scope')=='economic_calendar')
        self.assertEqual(calendar['review']['upcoming'], [cpi])
        self.assertNotIn(cpi, calendar['at_entry']['upcoming'])
        self.assertEqual(review['snapshot']['review_calendar'], calendar['review'])
        self.assertIsNone(review['result']['independent_review']['news_read'])

    def test_manual_review_freezes_before_ai_and_retains_entry_rule_version(self):
        record=self.create();original=deepcopy(record)
        def checked(**kwargs):
            running=cd.listing(record['id'])['items'][0]
            self.assertEqual(running['status'],'pending');self.assertIsNotNone(running['snapshot_hash'])
            self.assertEqual(kwargs['model'],'gpt-6.2-sol')
            self.assertEqual(running['requested_model'],kwargs['model'])
            self.assertEqual(kwargs['reasoning'],{'effort':'medium'});self.assertFalse(kwargs['store'])
            self.assertTrue(kwargs['text']['format']['strict'])
            return self.fake_ai(**kwargs)
        self.ai.side_effect=checked
        review=self.review(record);snap=review['snapshot']
        self.assertIn('independent_review', self.ai.call_args.kwargs['text']['format']['schema']['required'])
        self.assertIn('overall_assessment', self.ai.call_args.kwargs['text']['format']['schema']['required'])
        self.assertEqual(review['result']['independent_review'], sample_independent_review(snap['catalog']))
        self.assertEqual(review['result']['assessment'], snap['catalog']['readout']['strategy_alignment'])
        stored = self.client.get(self.url(record) + '/' + review['id']).json()
        self.assertEqual(stored['result'], review['result'])
        current=td.fetch_trade(record['id'])
        for key in ('entry','context','evidence_hash','review'):self.assertEqual(current[key],original[key])
        self.assertEqual(snap['rule_set']['id'],'four_factor_v8')
        self.assertEqual(snap['rule_set'],current['strategy_analyses'][0]['analysis']['rule_set'])
        self.assertEqual(len(snap['calculation_version']),64)
        self.assertEqual(snap['entry_score']['candle'],current['strategy_analyses'][0]['analysis']['reconstructed_snapshot']['rule_evaluation']['candles'][-1])
        self.assertEqual(snap['full_trade']['summary']['candle_count'],6)
        self.assertEqual(snap['latest'],snap['full_trade']['candles'][-1])
        self.assertEqual(snap['data_through'],at('2026-11-10T09:00:00-05:00').isoformat())
        self.assertEqual(snap['reference_price']['basis'],'quote_midpoint')
        payload=json.loads(self.ai.call_args.kwargs['input'])
        self.assertEqual(payload['market_context'], snap['market_context'])
        self.assertEqual(payload['evidence_classification'], snap['evidence_classification'])
        self.assertEqual(payload['weighting'], snap['weighting'])
        self.assertEqual([c['candle_count'] for c in snap['weighting']['components'][:2]], [1, 5])
        self.assertEqual(review['result']['overall_assessment']['verdict'], snap['weighting']['overrides']['final_verdict'])
        self.assertIn('second_opinion', review['result']['overall_assessment'])
        groups = snap['evidence_classification']['groups']
        self.assertEqual(groups['score_history']['category'], 'primary_signal')
        self.assertEqual(groups['score_history']['use'], 'context')
        self.assertEqual(groups['momentum']['category'], 'supporting_evidence')
        self.assertEqual(groups['entry']['use'], 'context')
        self.assertEqual(groups['premise']['category'], 'premise_evaluation')
        self.assertCountEqual([i for g in groups.values() for i in g.get('fact_ids', [])],
                              [f['id'] for f in payload['facts']])
        self.assertEqual(payload['market_context']['version'], 'review_context_v2')
        self.assertIn('range_check', payload['market_context']['structure'])
        self.assertEqual(payload['overall_basis']['context_roles']['structure_detail'], 'context')
        self.assertEqual(payload['market_context']['through'], snap['data_through'])
        self.assertIsNotNone(payload['market_context']['volatility'])
        self.assertNotIn('source_candles',payload);self.assertNotIn('exit',payload);self.assertNotIn('review',payload)
        self.assertTrue(all(at(c['close_time'])<=NOW for c in snap['source_candles']))
        self.assertTrue(all(at(ENTERED)<at(c['close_time'])<=NOW for c in snap['full_trade']['candles']))
        self.assertTrue(any('external news' in text for text in snap['catalog']['limitations']))

    def test_coach_cannot_change_frozen_overall_verdict_or_latest_alignment(self):
        snap = self.review(self.create())['snapshot']
        original = deepcopy(snap['catalog']['readout'])
        fact = next(f for f in snap['catalog']['facts'] if f['role'] in ('supports', 'conflicts'))
        # Give the weekly closes the opposite role to the cited H4 signal.
        bullish = (fact['role'] == 'supports') == (snap['trade']['direction'] == 'long')
        snap['market_context']['weekly']['direction'] = 'falling' if bullish else 'rising'
        answer = assessment(ai.ai_input(snap))
        answer['overall_assessment'] = {
            'second_opinion': answer['overall_assessment']['second_opinion'],
            'verdict': 'mixed', 'explanation': 'The latest signal and weekly closes disagree.',
            'fact_ids': [fact['id']], 'context_ids': ['weekly'],
        }
        with self.assertRaises(InvalidJournalEvidence):
            ai.parse(json.dumps(answer), snap)
        answer['overall_assessment'].pop('verdict')
        parsed = ai.parse(json.dumps(answer), snap)
        self.assertEqual(parsed['overall_assessment']['verdict'], snap['weighting']['overrides']['final_verdict'])
        self.assertEqual(parsed['assessment'], original['strategy_alignment'])
        self.assertNotEqual(parsed['assessment'], 'mixed')
        self.assertEqual(snap['catalog']['readout'], original)

    def test_premise_is_anchored_to_entry_words_and_dated_market_facts(self):
        record = self.create(entry_reason='I expected momentum to rise after entry.',
                             entry_observations='I was watching a speech.')
        review = self.review(record, {'request_id':str(uuid4()), 'observations':'New review-only note.'})
        snap = review['snapshot']
        self.assertEqual(review['prompt_version'], 'trade_coach_v19_overrides')
        self.assertEqual(review['result']['premise_checks'][0]['excerpt'], record['entry']['entry_reason'])
        facts = snap['premise_evidence']
        for f in facts:
            if f['window'] == 'at_entry':
                self.assertLessEqual(at(f['through']), at(ENTERED))
            else:
                self.assertLess(at(ENTERED), at(f['through']))
                self.assertLessEqual(at(f['through']), NOW)
        later = next(f for f in facts if f['window']=='since_entry' and 'momentum' in f['text'].lower())
        entry = next(f for f in facts if f['window']=='at_entry')
        good = assessment(ai.ai_input(snap))
        item = dict(good['premise_checks'][0], window='since_entry', status='supported',
                    evidence_ids=[later['id']], explanation='The completed momentum reading supports the stated expectation.')
        missing = dict(source='entry_observations', excerpt='watching a speech', window='since_entry',
                       status='unverifiable', explanation='External news is outside the captured evidence.', evidence_ids=[])
        valid = {**good,'premise_checks':[item,missing]}
        self.assertEqual(ai.parse(json.dumps(valid), snap)['premise_checks'], [item,missing])
        for patch in ({'excerpt':'New review-only note.'}, {'excerpt':'invented text'}, {'source':'entry_observations'},
                      {'evidence_ids':[]}, {'evidence_ids':['FAKE']}, {'evidence_ids':[later['id'],later['id']]},
                      {'evidence_ids':[entry['id']]}, {'window':'at_entry'}, {'explanation':'The profit was 999 pips.'},
                      {'explanation':'Buy now.'}):
            with self.subTest(patch=patch), self.assertRaises(InvalidJournalEvidence):
                ai.parse(json.dumps({**good,'premise_checks':[{**item, **patch}]}), snap)
        for checks in ([], [missing], [item,item]):
            with self.assertRaises(InvalidJournalEvidence):
                ai.parse(json.dumps({**good,'premise_checks':checks}), snap)

    def test_saved_review_reopens_with_separate_findings_for_a_compound_premise(self):
        record = self.create(entry_reason='I expected a close above Floor and momentum to turn bullish.',
                             entry_zones=[{'label':'Floor','kind':'support','lower':'0.9','upper':'0.91'}],
                             entry_observations='News may affect this trade.')
        def review_premise(**kwargs):
            payload = json.loads(kwargs['input'])
            result = assessment(payload)
            later = [f for f in payload['premise_evidence'] if f['window']=='since_entry']
            floor = next(f for f in later if 'above Floor' in f['text'])
            momentum = next(f for f in later if 'momentum' in f['text'].lower())
            state = 'supported' if ': bullish.' in momentum['text'] else 'challenged' if ': bearish.' in momentum['text'] else 'awaiting_confirmation'
            def check(excerpt,status,reason,ids,source='entry_reason'):
                return dict(source=source, excerpt=excerpt, window='since_entry', status=status, explanation=reason, evidence_ids=ids)
            result['premise_checks'] = [
                check('a close above Floor','supported','Price closed above the recorded floor.',[floor['id']]),
                check('momentum to turn bullish',state,'The latest momentum reading is shown in the cited evidence.',[momentum['id']]),
                check('News may affect this trade.','unverifiable','News coverage is outside this review.',[],'entry_observations')]
            return SimpleNamespace(status='completed',output_text=json.dumps(result),model='test',id='reply')
        self.ai.side_effect = review_premise
        review = self.review(record)
        saved = self.client.get(self.url(record)+'/'+review['id']).json()
        self.assertEqual(saved['result']['premise_checks'],review['result']['premise_checks'])
        self.assertEqual(len(saved['result']['premise_checks']),3)
        self.ai.assert_called_once()

    def test_open_premise_uses_saved_entry_zones_even_when_review_zones_are_replaced(self):
        zone = {'label':'My floor','kind':'support','lower':'1.105','upper':'1.106','origin_at':ENTERED}
        record = self.create(entry_zones=[zone], entry_reason='I expected My floor to hold.')
        original = self.review(record)['snapshot']
        other = self.review(record, {'request_id':str(uuid4()),'zones':[
            {**zone,'label':'Later ceiling','kind':'resistance'}]})['snapshot']
        self.assertEqual(original['premise_evidence'], other['premise_evidence'])
        fills = [f for f in other['premise_evidence'] if f.get('kind') == 'entry_zone_proximity']
        self.assertEqual(len(fills), 1)
        self.assertIn('My floor', fills[0]['text'])
        self.assertNotIn('preceding H4 close', fills[0]['text'])
        self.assertIn(fills[0], json.loads(self.ai.call_args.kwargs['input'])['premise_evidence'])
        self.assertEqual(other['zones'][0]['label'], 'Later ceiling')
        texts = [f['text'] for f in other['premise_evidence'] if f['window']=='since_entry']
        self.assertTrue(any('My floor' in line and 'in-trade H4 closes covered' in line for line in texts))
        self.assertFalse(any('Later ceiling' in line for line in texts))
        self.assertEqual(other['catalog']['readout']['strategy_alignment'],
                         original['catalog']['readout']['strategy_alignment'])

    def test_pending_premise_before_first_close_and_missing_zone_origin(self):
        record = self.create(entry_at='2026-11-10T10:00:00-05:00',
                             entry_zones=[{'label':'Floor','kind':'support','lower':'1.1','upper':'1.11'}])
        snap = self.review(record)['snapshot']
        self.assertEqual({f['window'] for f in snap['premise_evidence']}, {'at_entry'})
        self.assertTrue(any('No zone origin' in f['text'] for f in snap['premise_evidence']))
        good = assessment(ai.ai_input(snap))
        good['premise_checks'][0].update(window='since_entry',status='awaiting_confirmation')
        self.assertEqual(ai.parse(json.dumps(good),snap)['assessment'], 'no_new_close')
        self.assertEqual(snap['weighting']['verdict'], 'insufficient_evidence')
        self.assertIsNone(snap['weighting']['score'])
        premature = deepcopy(good)
        premature['overall_assessment']['verdict'] = 'supported'
        with self.assertRaises(InvalidJournalEvidence): ai.parse(json.dumps(premature), snap)
        good['premise_checks'][0].update(status='supported',evidence_ids=[snap['premise_evidence'][0]['id']])
        with self.assertRaises(InvalidJournalEvidence): ai.parse(json.dumps(good),snap)

    def test_same_uuid_replays_without_network_and_mismatched_inputs_conflict(self):
        record=self.create();body={'request_id':str(uuid4()),'observations':'Current note'}
        first=self.review(record,body);calls=self.market.call_count
        self.assertEqual(self.review(record,body),first)
        self.assertEqual(self.market.call_count,calls);self.ai.assert_called_once()
        self.assertEqual(self.client.post(self.url(record),json={**body,'observations':'Changed'}).status_code,409)
        other=self.create()
        self.assertEqual(self.client.post(self.url(other),json=body).status_code,409)

    def test_read_only_history_is_paginated_and_survives_restart(self):
        record=self.create();a=self.review(record);Clock.value+=timedelta(seconds=1);b=self.review(record)
        self.market.reset_mock();self.ai.reset_mock();self.quote.reset_mock()
        td.init_trade_db()
        listing=self.client.get(self.url(record)+'?limit=1').json()
        self.assertEqual(listing['total'],2);self.assertEqual(listing['items'][0]['id'],b['id'])
        self.assertNotIn('snapshot',listing['items'][0])
        self.assertNotIn('hold_alignment',listing['items'][0])
        self.assertEqual(a['hold_alignment']['total'], len(a['snapshot']['full_trade']['candles']))
        self.assertNotIn('hold_alignment', a['snapshot'])
        self.assertEqual(self.client.get(self.url(record)+'?limit=1&offset=1').json()['items'][0]['id'],a['id'])
        self.assertEqual(self.client.get(self.url(record)+'/'+a['id']).json(),a)
        self.market.assert_not_called();self.ai.assert_not_called();self.quote.assert_not_called()
        other=self.create();self.assertEqual(self.client.get(self.url(other)+'/'+a['id']).status_code,404)

    def test_new_candles_change_review_not_prior_assessment(self):
        record=self.create();a=self.review(record)
        Clock.value=NOW+timedelta(hours=4);self.market.side_effect=provider(Clock.value)
        b=self.review(record)
        self.assertNotEqual(a['snapshot_hash'],b['snapshot_hash']);self.assertNotEqual(a['data_through'],b['data_through'])
        self.assertEqual(a['snapshot']['entry_score'],b['snapshot']['entry_score'])
        self.assertEqual(self.client.get(self.url(record)+'/'+a['id']).json(),a)

    def test_forming_prices_never_enter_factors_and_future_quotes_fall_back(self):
        record=self.create();a=self.review(record)
        fetch=provider(NOW)
        def forming(end,count=350,*,start=None):
            raw=fetch(end,count,start=start)
            for candle in raw['candles']:
                if at(candle['time'])+md.CANDLE_DURATION>NOW:candle['mid'].update(c='1.9',h='2')
            return raw
        self.market.side_effect=forming;self.quote.return_value=quote_at(NOW+timedelta(seconds=1))
        b=self.review(record)
        for key in ('entry_score','latest','full_trade','source_candles'):self.assertEqual(a['snapshot'][key],b['snapshot'][key])
        self.assertEqual(b['snapshot']['quote']['status'],'unavailable')
        self.assertEqual(b['snapshot']['reference_price']['basis'],'last_completed_close')
        self.assertEqual(b['snapshot']['reference_price']['time'],b['data_through'])
        self.assertIsNone(b['snapshot']['forming_candle'])

    def test_possible_support_break_reaches_overall_review_and_is_frozen_separately(self):
        record = self.create()
        baseline = self.review(record)['snapshot']
        bar = baseline['forming_candle']
        self.assertEqual(bar['open_time'], baseline['data_through'])
        self.assertNotIn('forming_candle', baseline['market_context'])
        level = min(bar['open'], baseline['source_candles'][-1]['close']) - 0.0002
        zone = dict(kind='support', label='Base', lower=f'{level:.5f}', upper=f'{level + .0001:.5f}')
        fetch = provider(NOW)
        def breakout(end, count=350, *, start=None):
            raw = fetch(end, count, start=start)
            for row in raw['candles']:
                if not row['complete']:
                    row['mid'].update(l=f'{level - .0006:.5f}', c=f'{level - .0004:.5f}')
            return raw
        def flagged(**kwargs):
            payload = json.loads(kwargs['input'])
            self.assertEqual(payload['forming_candle']['zone_reads'][0]['state'], 'possible_break')
            self.assertEqual(payload['overall_basis']['context_roles']['forming'], 'context')
            result = assessment(payload)
            result['overall_assessment']['context_ids'].append('forming')
            result['overall_assessment']['explanation'] = 'Support is under pressure but the move is unconfirmed until the candle closes.'
            return SimpleNamespace(status='completed', output_text=json.dumps(result), model='test', id='test')
        self.market.side_effect = breakout
        self.ai.side_effect = flagged
        review = self.review(record, {'request_id':str(uuid4()), 'zones':[zone]})
        saved = self.client.get(self.url(record) + '/' + review['id']).json()['snapshot']
        self.assertEqual(saved['forming_candle']['zone_reads'][0]['beyond_pips'], 4)
        self.assertEqual(saved['forming_candle'], review['snapshot']['forming_candle'])
        for key in ('entry_score', 'latest', 'full_trade', 'source_candles', 'market_context'):
            self.assertEqual(saved[key], baseline[key])

    def test_no_close_during_hold_does_not_claim_zero_average(self):
        record=self.create(entry_at='2026-11-10T10:00:00-05:00');result=self.review(record)
        self.assertTrue(result['snapshot']['forming_candle']['overlaps_entry'])
        self.assertEqual(result['result']['overall_assessment']['verdict'], 'insufficient_evidence')
        snap=result['snapshot'];self.assertEqual(snap['full_trade']['summary']['candle_count'],0)
        self.assertIsNone(snap['full_trade']['summary']['net_score']);self.assertEqual(snap['recent_candles'],[])
        self.assertIsNone(result['hold_alignment'])
        groups = snap['evidence_classification']['groups']
        self.assertNotIn('score_history', groups)
        self.assertNotIn('signal', [g['use'] for g in groups.values()])
        self.assertEqual(groups['forming']['scope'], 'overall')
        self.assertTrue(any('No H4 candle' in text for text in snap['catalog']['limitations']))

    def test_long_short_roles_reverse_without_changing_strategy(self):
        a=self.review(self.create())['snapshot']
        b=self.review(self.create(direction='short',initial_stop_loss=None,initial_take_profit=None))['snapshot']
        self.assertIn('plan', a['evidence_classification']['groups'])
        self.assertNotIn('plan', b['evidence_classification']['groups'])
        self.assertEqual(a['latest'],b['latest']);self.assertEqual(a['directional_net_change'],-b['directional_net_change'])
        left=[f for f in a['catalog']['facts'] if f['evidence'].get('scope')=='current_factor']
        right=[f for f in b['catalog']['facts'] if f['evidence'].get('scope')=='current_factor']
        for x,y in zip(left,right):self.assertEqual(y['role'],{'supports':'conflicts','conflicts':'supports'}.get(x['role'],x['role']))

    def test_coach_inherits_drawn_trade_zones_with_or_without_a_linked_setup(self):
        zone = {'label':'Logged floor','kind':'support','lower':'1.105','upper':'1.106','critical':True}
        saved = sd.store_snapshot(uuid4(),{},snapshot())
        for setup_id,source in ((None,'trade_entry_zones'),(saved['id'],'setup_and_trade_entry_zones')):
            record = self.create(entry_zones=[zone],setup_id=setup_id)
            inherited = self.review(record)['snapshot']
            self.assertEqual(inherited['zone_source'],source)
            expected = [z['label'] for z in saved['snapshot']['zones']] if setup_id else []
            self.assertEqual([z['label'] for z in inherited['zones']], [*expected,zone['label']])
            self.assertTrue(inherited['zones'][-1]['critical'])
            self.assertEqual(inherited['weighting']['overrides']['critical_zones'][0]['id'], inherited['zones'][-1]['id'])
            override = self.review(record,{'request_id':str(uuid4()),'zones':[]})['snapshot']
            self.assertEqual(override['zones'],[])
            self.assertEqual(override['weighting']['overrides']['critical_zones'],[])
            self.assertEqual(override['entry_score'],inherited['entry_score'])
            self.assertEqual(override['full_trade'],inherited['full_trade'])

    def test_manual_zones_are_review_only_and_inherited_zones_stay_fixed(self):
        saved=sd.store_snapshot(uuid4(),{},snapshot())
        record=self.create(setup_id=saved['id']);inherited=self.review(record)['snapshot']
        self.assertEqual(inherited['zone_source'],'saved_entry_setup');self.assertEqual(len(inherited['zones']),1)
        zone={'label':'Current ceiling','kind':'resistance','lower':'1.126','upper':'1.127','timeframe':'H4','origin_at':'2026-11-06T14:00:00Z'}
        edited=self.review(record,{'request_id':str(uuid4()),'zones':[zone],'observations':'Watch rejection'})['snapshot']
        self.assertEqual(edited['zone_source'],'review_annotations');self.assertEqual(edited['zones'][0]['label'],'Current ceiling')
        self.assertEqual(edited['zones'][0]['patterns']['version'],inherited['zones'][0]['patterns']['version'])
        self.assertEqual(td.fetch_trade(record['id'])['context'],record['context'])
        empty=self.review(record,{'request_id':str(uuid4()),'zones':[]})
        self.assertEqual(empty['snapshot']['zones'],[])

    def test_coach_sends_all_pattern_windows_and_freezes_older_zone_prices_separately(self):
        record = self.create()
        baseline = self.review(record)['snapshot']
        origin = provider(NOW)(NOW, count=317)['candles'][0]['time']
        level = dict(label='Floor', kind='support', lower='1.125', upper='1.126', origin_at=origin)
        other = dict(level, label='No origin', origin_at=None)
        review = self.review(record, {'request_id':str(uuid4()), 'zones':[level, other]})
        snapshot = review['snapshot']
        self.assertEqual(snapshot['version'], 'trade_coach_evidence_v8')
        self.assertEqual(snapshot['earlier_zone_candles'][0]['open_time'], origin)
        self.assertEqual(snapshot['zones'][0]['history']['coverage_start'], origin)
        for key in ('source_candles','entry_score','full_trade','latest','premise_evidence'):
            self.assertEqual(snapshot[key], baseline[key])
        sent = json.loads(self.ai.call_args.kwargs['input'])
        self.assertNotIn('source_candles', sent)
        self.assertNotIn('earlier_zone_candles', sent)
        self.assertEqual(sent['facts'], snapshot['catalog']['facts'])
        zones = [f['evidence']['zone'] for f in sent['facts'] if 'zone' in f['evidence']]
        self.assertEqual(len(zones), 2)
        self.assertEqual(zones[1]['history']['status'], 'not_requested')
        self.assertEqual(snapshot['zones'][0]['history']['testing']['version'], 'zone_testing_v1')
        self.assertNotIn('testing', zones[0]['history'])
        without_testing = deepcopy(snapshot)
        del without_testing['zones'][0]['history']['testing']
        self.assertEqual(ai.build_catalog(without_testing), snapshot['catalog'])
        self.assertEqual(zones[1]['role_history']['state'], 'unknown')
        roles = zones[0]['role_history']
        self.assertEqual(roles['original_role'], 'support')
        self.assertIn('at_boundary', roles)
        self.assertEqual(roles['recent_events'], snapshot['zones'][0]['role_history']['events'][-5:])
        self.assertNotIn('events', roles)
        self.assertIn('role_history', self.ai.call_args.kwargs['instructions'])
        legacy = deepcopy(snapshot)
        for zone in legacy['zones']:
            zone.pop('role_history')
        legacy['catalog'] = ai.build_catalog(legacy)
        self.assertEqual(review_inputs(legacy)['weighting'], sent['weighting'])
        windows = zones[0]['patterns']['windows']
        self.assertEqual(windows['since_entry']['eligible_closes'], 6)
        received = windows['through_entry']['events'] + windows['since_entry']['events']
        observed = snapshot['zones'][0]['patterns']['events']
        self.assertTrue(observed)
        self.assertEqual([e['id'] for e in received], [e['id'] for e in observed])
        self.assertEqual(self.client.get(self.url(record)+'/'+review['id']).json(), review)

    def test_long_trade_sends_bounded_scores_and_freezes_the_same_history_for_display(self):
        record = self.create(entry_at='2026-10-27T11:30:00-04:00')
        review = self.review(record)
        snapshot = review['snapshot']
        rows = snapshot['full_trade']['candles']
        self.assertGreater(len(rows), 30)
        sent = json.loads(self.ai.call_args.kwargs['input'])
        self.assertEqual(sent['readout'], snapshot['catalog']['readout'])
        self.assertEqual(sent['readout']['hold_alignment'], review['hold_alignment'])
        self.assertEqual(review['hold_alignment'], hold_alignment(snapshot))
        self.assertEqual(review['hold_alignment']['total'], len(rows))
        self.assertEqual(review['hold_alignment']['average_net'], snapshot['full_trade']['summary']['net_score'])
        self.assertEqual(sent['readout']['strategy_alignment'], review['result']['assessment'])
        self.assertNotIn('full_trade', sent)
        summary = next(f['evidence']['result'] for f in sent['facts'] if f['evidence'].get('scope') == 'full_trade')
        self.assertNotIn('candle_ids', summary)
        self.assertEqual(summary['candle_count'], len(rows))
        scores = [f['evidence']['result'] for f in sent['facts'] if f['evidence'].get('scope') == 'recent']
        self.assertEqual(scores, snapshot['recent_candles'])
        self.assertEqual([r['close_time'] for r in scores], [r['close_time'] for r in rows[-30:]])
        self.assertEqual(scores[-6:], rows[-6:])
        for score, row in zip(scores, rows[-30:]):
            self.assertTrue(at(snapshot['trade']['entry_at']) < at(score['close_time']) <= at(snapshot['cutoff_at']))
            self.assertEqual(score['net_score'], row['net_score'])
            self.assertEqual(len(score['factors']), 4)
            for f, original in zip(score['factors'], row['factors']):
                for key in ('factor_id', 'outcome', 'bullish_points', 'bearish_points'):
                    self.assertEqual(f[key], original[key])
        self.assertNotIn('evidence', scores[0]['factors'][0])
        blocks = sent['readout']['earlier_score_blocks']
        self.assertEqual(sum(b['count'] for b in blocks), len(rows) - 30)
        self.assertEqual(blocks[0]['first_close'], rows[0]['close_time'])
        self.assertEqual(blocks[-1]['last_close'], rows[-31]['close_time'])
        fetched = self.client.get(self.url(record)+'/'+review['id']).json()
        self.assertEqual(fetched, review)
        self.ai.assert_called_once()

    def test_original_visit_and_pattern_counts_remain_citable_when_review_levels_change(self):
        level = dict(label='Original support', kind='support', lower='1.12600', upper='1.12618',
                     origin_at='2026-10-21T17:00:00-04:00')
        record = self.create(entry_zones=[level])
        original = self.review(record)['snapshot']
        custom = self.review(record, {'request_id':str(uuid4()), 'zones':[]})['snapshot']
        self.assertEqual(original['premise_evidence'], custom['premise_evidence'])
        facts = json.loads(self.ai.call_args.kwargs['input'])['premise_evidence']
        visit = next(f for f in facts if f.get('kind') == 'last_entry_visit')
        self.assertEqual(visit['window'], 'at_entry')
        self.assertLessEqual(at(visit['through']), at(ENTERED))
        follow = visit['visit']['followup']['last_candle']
        if follow:
            self.assertLessEqual(at(follow['close_time']), at(ENTERED))
        counts = [f for f in facts if f.get('kind') == 'zone_pattern_counts']
        self.assertEqual({f['window'] for f in counts}, {'at_entry', 'since_entry'})
        self.assertEqual(sum(f['counts']['rejection'] for f in counts),
                         original['zones'][0]['patterns']['counts']['rejection'])

    def test_future_origin_fails_without_ai_and_client_cannot_supply_scores(self):
        record=self.create()
        body={'request_id':str(uuid4()),'zones':[{'label':'Future','kind':'support','lower':'1.1','upper':'1.2','origin_at':(NOW+timedelta(hours=1)).isoformat()}]}
        result=self.client.post(self.url(record),json=body).json()
        self.assertEqual(result['status'],'failed');self.ai.assert_not_called()
        for key,value in [('scores',{}),('cutoff_at',NOW.isoformat()),('assessment','supported')]:
            self.assertEqual(self.client.post(self.url(record),json={'request_id':str(uuid4()),key:value}).status_code,422)

    def test_missing_candle_stops_ai_instead_of_zero_filling(self):
        record=self.create();fetch=provider(NOW);missing=at('2026-11-09T13:00:00-05:00')
        def gap(end,count=350,*,start=None):
            raw=fetch(end,count,start=start);raw['candles']=[r for r in raw['candles'] if at(r['time'])!=missing];return raw
        self.market.side_effect=gap
        result=self.client.post(self.url(record),json={'request_id':str(uuid4())}).json()
        self.assertEqual(result['status'],'failed');self.assertIn('missing',result['error_message']);self.ai.assert_not_called()

    def test_failed_ai_retains_snapshot_and_retry_does_not_repeat_paid_call(self):
        record=self.create();body={'request_id':str(uuid4())}
        self.ai.side_effect=lambda **kwargs:SimpleNamespace(status='completed',output_text='{"assessment":"guaranteed"}')
        failed=self.client.post(self.url(record),json=body).json()
        self.assertEqual(failed['status'],'failed');self.assertIsNotNone(failed['snapshot']);self.assertIsNone(failed['result'])
        self.assertEqual(self.client.post(self.url(record),json=body).json(),failed);self.ai.assert_called_once()
        path = self.url(record) + '/' + failed['id'] + '/inputs'
        self.assertEqual(self.client.get(path).json(), {'request': self.ai.call_args.kwargs})
        self.ai.side_effect=self.fake_ai;self.review(record)
        self.assertEqual(cd.listing(record['id'])['total'],2)

    def test_pending_request_replay_other_requests_block_and_expiry_cannot_be_overwritten(self):
        record=self.create();request=CoachRequest(request_id=uuid4())
        reserved,_=cd.reserve(record['id'],request,'test','test')
        snap=cm.build_snapshot(record['id'],request);snap['catalog']=ai.build_catalog(snap)
        cd.freeze(reserved['id'],snap)
        self.assertEqual(self.client.post(self.url(record),json=request.model_dump(mode='json')).json()['status'],'pending')
        self.assertEqual(self.client.post(self.url(record),json={'request_id':str(uuid4())}).status_code,409);self.ai.assert_not_called()
        Clock.value=NOW+timedelta(minutes=6)
        self.review(record)
        late=cd.finish(reserved['id'],result=assessment(ai.ai_input(snap)))
        self.assertEqual(late['status'],'failed');self.assertIn('expired',late['error_message'])
        self.assertEqual(self.client.get(self.url(record) + '/' + late['id'] + '/inputs').json(), {'request': None})

    def test_closed_trade_retains_history_and_rejects_new_reviews(self):
        record=self.create();body={'request_id':str(uuid4())};review=self.review(record,body)
        self.client.post('/trades/'+record['id']+'/close',json=full_exit(exit_at=NOW.isoformat()))
        self.assertEqual(self.client.post(self.url(record),json={'request_id':str(uuid4())}).status_code,409)
        self.assertEqual(self.client.post(self.url(record),json=body).json(),review)
        self.assertEqual(self.client.get(self.url(record)+'/'+review['id']).json(),review)

    def test_trade_closing_during_ai_retains_evidence_but_not_active_opinion(self):
        record=self.create()
        def close(**kwargs):
            self.client.post('/trades/'+record['id']+'/close',json=full_exit(exit_at=NOW.isoformat()))
            return self.fake_ai(**kwargs)
        self.ai.side_effect=close
        result=self.client.post(self.url(record),json={'request_id':str(uuid4())}).json()
        self.assertEqual(result['status'],'failed');self.assertIsNotNone(result['snapshot']);self.assertIsNone(result['result'])
        self.assertIn('closed',result['error_message'])

    def test_close_during_capture_never_calls_ai(self):
        record=self.create();build=cm.build_snapshot
        def close(identifier,request):
            snap=build(identifier,request)
            self.client.post('/trades/'+record['id']+'/close',json=full_exit(exit_at=NOW.isoformat()))
            return snap
        with patch('trades.coach.api.build_snapshot',side_effect=close):
            result=self.client.post(self.url(record),json={'request_id':str(uuid4())}).json()
        self.assertEqual(result['status'],'failed');self.ai.assert_not_called()

    def test_unavailable_quote_does_not_prevent_completed_candle_review(self):
        record=self.create();self.quote.side_effect=md.MarketDataError('No fresh quote',503)
        result=self.review(record)
        self.assertEqual(result['snapshot']['reference_price']['basis'],'last_completed_close')
        self.assertIsNotNone(result['snapshot']['unrealized']['pips'])
        self.assertTrue(any('Fresh quote unavailable' in text for text in result['snapshot']['catalog']['limitations']))

    def test_pre_entry_close_is_context_only_in_saved_review_and_model_input(self):
        record = self.create(entry_at='2026-11-10T10:30:00-05:00', entry_price='1.12400',
                             initial_take_profit=None)
        self.quote.side_effect = md.MarketDataError('No fresh quote', 503)
        review = self.review(record)
        snap = review['snapshot']
        self.assertLess(at(snap['reference_price']['time']), at(snap['trade']['entry_at']))
        self.assertEqual(snap['unrealized'], {
            'basis': 'last_completed_close', 'pips': None, 'outcome': None,
            'unavailable_reason': 'reference_before_entry',
        })
        self.assertEqual(review['result']['assessment'], 'no_new_close')
        self.assertIsNone(snap['weighting']['score'])
        sent = json.loads(self.ai.call_args.kwargs['input'])
        fact = next(f for f in sent['facts'] if 'unrealized' in f['evidence'])
        self.assertEqual(fact['evidence']['unrealized'], snap['unrealized'])
        self.assertIn('before entry', fact['text'])
        self.assertNotIn('midpoint price result', fact['text'])
        self.assertTrue(any('before entry' in text for text in sent['limitations']))
        self.assertEqual(self.client.get(self.url(record) + '/' + review['id']).json()['snapshot'], snap)

    def test_fresh_quote_before_entry_cannot_supply_a_trade_estimate(self):
        record = self.create(entry_at=(NOW - timedelta(seconds=5)).isoformat(), entry_price='1.12400',
                             initial_take_profit=None)
        self.quote.return_value = quote_at(NOW - timedelta(seconds=10))
        snap = self.review(record)['snapshot']
        self.assertEqual(snap['quote']['status'], 'unavailable')
        self.assertEqual(snap['unrealized']['unavailable_reason'], 'reference_before_entry')
        self.assertIsNone(snap['unrealized']['pips'])
        self.assertIsNone(snap['unrealized']['outcome'])

    def test_valid_close_can_replace_a_pre_entry_quote_across_h4_boundary(self):
        Clock.value = at('2026-11-10T09:00:20-05:00')
        self.market.side_effect = provider(Clock.value)
        record = self.create(entry_at='2026-11-10T08:59:50-05:00')
        self.quote.return_value = quote_at(at('2026-11-10T08:59:45-05:00'))
        snap = self.review(record)['snapshot']
        self.assertEqual(snap['reference_price']['basis'], 'last_completed_close')
        self.assertEqual(at(snap['reference_price']['time']), at('2026-11-10T09:00:00-05:00'))
        self.assertIsNotNone(snap['unrealized']['pips'])

    def test_equal_or_later_quote_can_estimate_pips_before_first_h4_close(self):
        entered = at('2026-11-10T10:59:55-05:00')
        for seconds, price, pips, outcome in [(0, '1.12700', '0.0', 'flat'), (1, '1.12400', '-30.0', 'negative')]:
            with self.subTest(seconds=seconds):
                record = self.create(entry_at=entered.isoformat(), entry_price=price, direction='short',
                                     initial_stop_loss=None, initial_take_profit=None)
                self.quote.return_value = quote_at(entered + timedelta(seconds=seconds))
                snap = self.review(record)['snapshot']
                self.assertEqual(snap['unrealized'], {'basis': 'quote_midpoint', 'pips': pips, 'outcome': outcome})
                self.assertEqual(snap['full_trade']['candles'], [])
                self.assertIsNone(snap['weighting']['score'])

    def test_delete_cascades_reviews_and_late_response_cannot_resurrect(self):
        record=self.create();self.review(record)
        def delete(**kwargs):
            self.assertEqual(self.client.delete('/trades/'+record['id']).status_code,204)
            return self.fake_ai(**kwargs)
        self.ai.side_effect=delete
        self.assertEqual(self.client.post(self.url(record),json={'request_id':str(uuid4())}).status_code,404)
        with db.get_connection() as con:self.assertEqual(con.execute('SELECT count(*) FROM trade_coach_reviews').fetchone()[0],0)
        self.assertEqual(self.client.get(self.url(record)).status_code,404)

    def test_frozen_evidence_result_and_direct_deletion_are_protected(self):
        record=self.create();result=self.review(record)
        for sql in ("UPDATE trade_coach_reviews SET snapshot_json='{}'","UPDATE trade_coach_reviews SET result_json='{}'",
                    "DELETE FROM trade_coach_reviews", "UPDATE trade_assessment_inputs SET payload=x'00'",
                    "DELETE FROM trade_assessment_inputs"):
            with self.subTest(sql=sql),self.assertRaises(sqlite3.IntegrityError),db.get_connection(write=True) as con:con.execute(sql)
        with db.get_connection(write=True) as con:
            con.execute('DROP TRIGGER trade_coach_fixed');con.execute("UPDATE trade_coach_reviews SET result_json='{}'")
        self.assertEqual(self.client.get(self.url(record)+'/'+result['id']).status_code,409)

    def test_corrupted_archive_never_substitutes_current_inputs(self):
        record = self.create()
        path = self.url(record) + '/' + self.review(record)['id'] + '/inputs'
        with db.get_connection(write=True) as con:
            con.execute('DROP TRIGGER trade_assessment_inputs_fixed')
            con.execute("UPDATE trade_assessment_inputs SET digest='invalid'")
        self.assertEqual(self.client.get(path).status_code, 409)
        with db.get_connection(write=True) as con:
            con.execute("UPDATE trade_assessment_inputs SET payload=x'00'")
        self.assertEqual(self.client.get(path).status_code, 409)
        self.ai.assert_called_once()

    def test_ai_rejects_invented_numbers_ids_roles_omissions_and_unavailable_verdict(self):
        snap=self.review(self.create())['snapshot'];good=assessment(ai.ai_input(snap))
        bad = deepcopy(good)
        bad['independent_review']['perspective']['fact_ids'] = [snap['premise_evidence'][0]['id']]
        with self.assertRaises(InvalidJournalEvidence):
            ai.parse(json.dumps(bad), snap)
        mutations=[{'summary':'The net score is 99.'},{'summary':'A confirmed breakout guarantees profit.'},{'supporting_facts':['FAKE']},{'context_facts':[]},{'watch_conditions':['BAD']},{'main_concern':'Buy now.'}]
        for changes in mutations:
            with self.subTest(changes=changes),self.assertRaises(InvalidJournalEvidence):ai.parse(json.dumps({**good,**changes}),snap)
        directional=next(f for f in snap['catalog']['facts'] if f['role'] in ('supports','conflicts'))
        with self.assertRaises(InvalidJournalEvidence):ai.parse(json.dumps({**good,'context_facts':good['context_facts']+[directional['id']]}),snap)
        snap['catalog']['readout']['strategy_alignment']='insufficient_evidence'
        snap.update(ai.overall.review_inputs(snap))
        with self.assertRaises(InvalidJournalEvidence):ai.parse(json.dumps({**good,'assessment':'supported'}),snap)
        self.assertEqual(ai.parse(json.dumps(good),snap)['assessment'],'insufficient_evidence')
