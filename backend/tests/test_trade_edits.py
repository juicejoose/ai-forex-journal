"""Trade corrections and the evidence that belongs to each version."""
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4
from types import SimpleNamespace

from fastapi.testclient import TestClient
import database as db
from market import data as md
from setups import storage as setup_database
from trades.coach import storage as trade_coach_database
from trades.coach import evidence as trade_coach_market
from trades import storage as trade_database
from trades import scores as trade_scores
from trades.coach.models import CoachRequest
from tests.test_setup_evaluator import ENVIRONMENT, main, snapshot
from tests.test_trade_log import trade, full_exit
from tests.test_trade_timeline import ENTERED, NOW, provider
from tests.test_trade_coach import Clock, assessment


class TradeEditTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(db,'DB_PATH',root/'journal.db'))
        self.enterContext(patch.dict(os.environ,ENVIRONMENT,clear=True))
        self.client = self.enterContext(TestClient(main.app))
        Clock.value = NOW
        self.enterContext(patch.object(trade_scores, 'datetime', Clock))
        self.enterContext(patch.object(trade_coach_market, 'datetime', Clock))
        self.enterContext(patch('trades.coach.evidence.refresh_calendar'))
        self.market = self.enterContext(patch.object(md, '_fetch_candles', side_effect=provider(NOW)))
        self.enterContext(patch('setups.evidence.fetch_quote', side_effect=md.MarketDataError('Offline')))
        self.ai = self.enterContext(patch.object(main.client.responses, 'create', side_effect=lambda **args:
            SimpleNamespace(status='completed', output_text=json.dumps(assessment(json.loads(args['input']))),
                            model='fixture',id='response')))

    def create(self, **details):
        response = self.client.post('/trades', json=trade(**{'entry_at':ENTERED, **details}))
        self.assertEqual(response.status_code,201,response.text)
        return response.json()

    def path(self, record, suffix=''):
        return '/trades/' + record['id'] + suffix

    def body(self, record, entry=None, exit=None):
        values = {k:v for k,v in record['entry'].items() if k!='setup_id'}
        return {'request_id':str(uuid4()), 'expected_revision':record['revision'], 'entry':{**values,**(entry or {})},
                'exit':{**record['exit'],**(exit or {})} if record['exit'] else None}

    def post(self, record, suffix, body, expected=200):
        result = self.client.post(self.path(record,suffix),json=body)
        self.assertEqual(result.status_code,expected,result.text[:800])
        return result.json()

    def close(self, record):
        return self.post(record,'/close',full_exit(exit_at=NOW.isoformat()))

    def test_trade_correction_preserves_drawn_zones_and_checks_original_zone_timing(self):
        zone = {'label':'Ceiling','kind':'resistance','lower':'1.15','upper':'1.16','origin_at':ENTERED}
        record = self.create(entry_zones=[zone])
        updated = self.post(record,'/edits',self.body(record,{'title':'Corrected'}))
        self.assertEqual(updated['context']['entry_zones'],record['context']['entry_zones'])
        before_origin = (datetime.fromisoformat(ENTERED) - timedelta(hours=1)).isoformat()
        self.post(updated,'/edits',self.body(updated,{'entry_at':before_origin}),422)

    def test_zone_sources_use_current_levels_only_from_their_own_edit_time(self):
        floor = {'label':'Floor', 'kind':'support', 'lower':'1.09', 'upper':'1.10'}
        levels = [floor, {**floor,'label':'Remove'}, {**floor,'label':'Keep'}]
        record = self.create(entry_zones=levels)
        first = self.post(record, '/edits', {**self.body(record),
            'entry_zone_corrections':[{**floor,'label':'Corrected'}, None, levels[2]],
            'review_zones':[{**floor,'label':'Review'}]})
        second = self.post(first, '/edits', {**self.body(first, {'title':'Changed'}),
            'review_zones':[*first['context']['review_zones'], {**floor,'label':'Latest'}]})

        def sources(at):
            result = self.client.get('/trade-zone-sources', params={'cutoff_at':at})
            self.assertEqual(result.status_code, 200, result.text)
            return result.json()['items']

        def levels_at(at):
            return {zone['label']:zone.get('available_at') for zone in sources(at)[0]['zones']}

        old = {'Keep':None}
        self.assertEqual(levels_at(ENTERED), old)
        known = {**old, 'Corrected':first['edited_at'], 'Review':first['edited_at']}
        self.assertEqual(levels_at(first['edited_at']), known)
        self.assertEqual(levels_at(second['edited_at']), {**known, 'Latest':second['edited_at']})
        later = (datetime.fromisoformat(ENTERED)+timedelta(minutes=1)).isoformat()
        self.post(second, '/edits', self.body(second, {'entry_at':later}))
        self.assertEqual(sources(ENTERED), [])
        self.assertEqual(levels_at(later), old)

    def test_saved_review_zones_survive_other_edits_and_never_become_entry_evidence(self):
        floor = {'label':'Entry floor','kind':'support','lower':'1.09','upper':'1.10'}
        ceiling = {'label':'Later ceiling','kind':'resistance','lower':'1.12','upper':'1.13'}
        trade = self.create(entry_zones=[floor])
        earlier = self.post(trade, '/coach-reviews', {'request_id':str(uuid4())})
        body = {**self.body(trade), 'review_zones':[ceiling]}
        updated = self.post(trade, '/edits', body)
        self.assertEqual(self.post(trade, '/edits', body), updated)
        self.assertEqual(updated['context']['entry_zones'], trade['context']['entry_zones'])
        self.assertEqual(updated['original_evidence_hash'], trade['evidence_hash'])
        self.assertEqual(updated['edits'][0]['changes']['review_zones']['before'], [])
        self.post(trade, '/edits', {**body, 'request_id':str(uuid4())}, 409)
        kept = self.post(updated, '/edits', self.body(updated, {'title':'Keep zones'}))
        self.assertEqual(kept['context']['review_zones'], updated['context']['review_zones'])
        review = self.post(kept, '/coach-reviews', {'request_id':str(uuid4())})['snapshot']
        self.assertEqual([(z['label'],z['provenance']) for z in review['zones']],
                         [('Entry floor','entry_record'), ('Later ceiling','trade_edit')])
        self.assertFalse(any('Later ceiling' in f['text'] for f in review['premise_evidence'] if f['window']=='at_entry'))
        self.assertEqual(self.client.get(self.path(kept,'/coach-reviews/'+earlier['id'])).json(), earlier)
        for invalid in ([floor], [ceiling]*8, [{**ceiling, 'origin_at':'2099-01-01T12:00:00Z'}]):
            self.post(kept, '/edits', {**self.body(kept), 'review_zones':invalid}, 422)
        cleared = self.post(kept, '/edits', {**self.body(kept), 'review_zones':[]})
        self.assertFalse(cleared['context'].get('review_zones'))
        self.assertEqual(cleared['context']['entry_zones'], trade['context']['entry_zones'])
        self.assertEqual(self.client.get(self.path(cleared)).json(), cleared)

    def test_entry_corrections_change_current_chart_and_coach_without_rewriting_the_premise(self):
        floor = {'label':'Original floor', 'kind':'support', 'lower':'1.0998', 'upper':'1.1002',
                 'origin_at':'2026-11-09T04:00:00Z', 'observed_at':ENTERED}
        ceiling = {'label':'Old ceiling', 'kind':'resistance', 'lower':'1.1300', 'upper':'1.1305'}
        trade = self.create(entry_zones=[floor, ceiling])
        original = trade['context']['entry_zones']
        earlier = self.post(trade, '/coach-reviews', {'request_id':str(uuid4())})
        revised = {**ceiling, 'label':'Revised level', 'lower':'1.1200', 'upper':'1.1205',
                   'timeframe':'D1', 'origin_at':'2026-11-08T19:00:00Z'}
        later = {**floor, 'label':'After entry', 'observed_at':NOW.isoformat()}
        body = {**self.body(trade), 'entry_zone_corrections':[None, revised], 'review_zones':[later]}
        updated = self.post(trade, '/edits', body)
        self.assertEqual(self.post(trade, '/edits', body), updated)
        self.post(trade, '/edits', {**body, 'request_id':str(uuid4())}, 409)
        self.assertEqual(updated['context']['entry_zones'], original)
        self.assertEqual(updated['original_evidence_hash'], trade['evidence_hash'])
        self.assertNotEqual(updated['evidence_hash'], trade['evidence_hash'])
        levels = updated['context']['entry_zone_corrections']
        self.assertEqual(updated['edits'][0]['changes']['entry_zone_corrections'], {'before':original,'after':levels})
        self.assertIsNone(levels[0])
        self.assertEqual(levels[1]['timeframe'], 'D1')
        other = self.post(updated, '/edits', self.body(updated, {'title':'Retain corrections'}))
        self.assertEqual(other['context']['entry_zone_corrections'], levels)
        self.assertEqual(self.client.get(self.path(other)).json(), other)
        self.assertEqual(self.client.get(self.path(other,'/coach-reviews/'+earlier['id'])).json(), earlier)
        review = self.post(other, '/coach-reviews', {'request_id':str(uuid4())})
        self.assertEqual(review['status'], 'completed', review.get('error_message'))
        snap = review['snapshot']
        self.assertTrue(json.loads(self.ai.call_args.kwargs['input'])['entry_zones_corrected'])
        self.assertEqual([(z['label'],z['provenance']) for z in snap['zones']],
                         [('Revised level','entry_correction'), ('After entry','trade_edit')])
        def entry_facts(snapshot):
            # IDs are local to each review and can shift with the number of since-entry facts.
            return [{k:v for k,v in f.items() if k != 'id'} for f in snapshot['premise_evidence'] if f['window']=='at_entry']
        self.assertEqual(entry_facts(snap), entry_facts(earlier['snapshot']))
        self.assertEqual(snap['entry_score']['candle'], earlier['snapshot']['entry_score']['candle'])
        self.assertTrue(any('Revised level' in f['text'] for f in snap['premise_evidence'] if f['window']=='since_entry'))
        custom = self.post(other, '/coach-reviews', {'request_id':str(uuid4()), 'zones':[]})['snapshot']
        self.assertEqual(custom['zones'], [])
        self.assertEqual(custom['premise_evidence'], snap['premise_evidence'])
        restored = self.post(other, '/edits', {**self.body(other), 'entry_zone_corrections':original})
        self.assertNotIn('entry_zone_corrections', restored['context'])
        self.assertEqual(restored['edits'][0]['changes']['entry_zone_corrections'], {'before':levels,'after':original})
        self.assertEqual(restored['context']['review_zones'], updated['context']['review_zones'])
        with db.get_connection() as con:
            stored = con.execute('SELECT context_json FROM trades WHERE id=?', (trade['id'],)).fetchone()
            self.assertEqual(json.loads(stored[0]), trade['context'])

    def test_entry_corrections_cannot_backdate_new_zones_or_change_the_linked_setup(self):
        level = {'label':'My floor','kind':'support','lower':'1.10','upper':'1.11'}
        source = setup_database.store_snapshot(uuid4(),{},snapshot())
        cutoff = source['snapshot']['cutoff_at']
        record = self.create(entry_at=cutoff, setup_id=source['id'], entry_zones=[level])
        linked = record['context']['setup']['snapshot']['zones'][0]
        review = {**level, 'label':'Later'}
        record = self.post(record, '/edits', {**self.body(record), 'review_zones':[review]})
        for invalid in ([], [level, level], [{**level, 'label':linked['label']}], [review],
                        [{**level, 'observed_at':cutoff}], [{**level, 'origin_at':'2099-01-01T00:00:00Z'}],
                        [{**level, 'lower':'1.12'}]):
            self.post(record, '/edits', {**self.body(record), 'entry_zone_corrections':invalid}, 422)
        changed = self.post(record, '/edits', {**self.body(record), 'entry_zone_corrections':[review], 'review_zones':[level]})
        self.assertEqual(changed['context']['setup'], record['context']['setup'])
        self.assertEqual(changed['context']['entry_zone_corrections'][0]['label'], 'Later')
        self.assertEqual(changed['context']['review_zones'][0]['label'], 'My floor')

    def test_zone_migration_preserves_old_edits_and_closed_scores(self):
        floor = {'label':'Floor','kind':'support','lower':'1.09','upper':'1.10'}
        trade = self.close(self.create(entry_zones=[floor]))
        body = self.body(trade, {'title':'Earlier revision'})
        old = self.post(trade, '/edits', body)
        scores = self.post(old, '/scores', {})
        with db.get_connection(write=True) as con:
            con.execute('ALTER TABLE trade_edits DROP COLUMN entry_zone_corrections_json')
            con.execute('DELETE FROM trade_schema_migrations WHERE version=8')
        trade_database.init_trade_db()
        trade_database.init_trade_db()
        self.assertEqual(self.post(old, '/edits', body)['evidence_hash'], old['evidence_hash'])
        self.market.reset_mock()
        corrected = self.post(old, '/edits', {**self.body(old), 'entry_zone_corrections':[None]})
        self.assertEqual(self.client.get(self.path(corrected)).json()['context']['entry_zone_corrections'], [None])
        self.assertEqual(self.post(corrected, '/scores', {})['full_trade'], scores['full_trade'])
        self.market.assert_not_called()

    def test_edit_open_replay_conflict_list_order_and_close(self):
        first = self.create()
        second = self.create(entry_at='2026-11-09T18:00:00Z')
        change = self.body(first, {'title':'Corrected fill','entry_price':'1.10100','entry_at':'2026-11-10T09:00:00Z'})
        corrected = self.post(first,'/edits',change)
        self.assertEqual(corrected['revision'],1)
        self.assertEqual(corrected['edits'][0]['changes']['entry_price'],{'before':'1.10000','after':'1.10100'})
        self.assertEqual(self.post(first,'/edits',change),corrected)
        self.post(first,'/edits',self.body(first,{'title':'stale'}),409)
        self.post(second,'/edits',change,409)
        self.post(corrected,'/edits',self.body(corrected),422)
        self.post(corrected,'/close',full_exit(exit_at=NOW.isoformat(),expected_revision=0),409)
        listing = self.client.get('/trades').json()
        self.assertEqual([row['id'] for row in listing['items']],[first['id'],second['id']])
        self.assertEqual(self.close(corrected)['result']['pips'],'+30.0')
        self.market.assert_not_called()
        self.ai.assert_not_called()

    def test_closed_correction_reuses_frozen_period_and_adjusts_direction_offline(self):
        record = self.close(self.create())
        scores = self.post(record,'/scores',{})
        self.assertTrue(scores['saved_at'])
        self.market.reset_mock()
        self.market.side_effect = AssertionError('A correction with the same cutoff must reuse its candles')
        record = self.post(record,'/edits',self.body(record,{'direction':'short','initial_stop_loss':'1.10300',
                                          'initial_take_profit':'1.09400'}, {'exit_price':'1.09700'}))
        self.assertEqual(record['result']['pips'],'+30.0')
        self.assertEqual(record['result']['r_display'],'+1.00')
        corrected = self.post(record,'/scores',{})
        self.assertEqual(corrected['trade_revision'],1)
        self.assertEqual(corrected['full_trade']['source_candles'],scores['full_trade']['source_candles'])
        self.assertEqual(corrected['full_trade']['summary']['supporting_points'],scores['full_trade']['summary']['conflicting_points'])
        self.assertNotEqual(corrected['entry_analysis_id'],scores['entry_analysis_id'])
        self.assertEqual(corrected['entry_score']['candle'],scores['entry_score']['candle'])
        trade_database.init_trade_db()
        self.assertEqual(self.client.get(self.path(record)).json(),record)
        with db.get_connection(write=True) as con:
            with self.assertRaises(sqlite3.IntegrityError):
                con.execute('UPDATE trade_edits SET timing=timing')
        self.assertEqual(self.client.delete(self.path(record)).status_code,204)
        with db.get_connection() as con:
            for table in ('trade_edits','edited_trade_analyses','edited_trade_scores','trade_score_snapshots'):
                self.assertEqual(con.execute('SELECT count(*) FROM '+table).fetchone()[0],0)
        self.market.assert_not_called()

    def test_changed_cutoffs_reconstruct_at_correct_times(self):
        record = self.close(self.create())
        previous = self.post(record,'/scores',{})
        body = self.body(record,{'entry_at':'2026-11-09T19:00:00Z'},{'exit_at':'2026-11-10T10:00:00Z'})
        corrected = self.post(record,'/edits',body)
        self.assertEqual(corrected['strategy_analyses'],[])
        scores = self.post(corrected,'/scores',{})
        self.assertNotEqual(previous['entry_analysis_hash'],scores['entry_analysis_hash'])
        self.assertEqual(scores['entry_score']['cutoff_at'],corrected['entry']['entry_at'])
        self.assertEqual(scores['full_trade']['cutoff_at'],corrected['exit']['exit_at'])
        self.assertGreater(len(previous['full_trade']['candles']),len(scores['full_trade']['candles']))
        self.assertIsNone(trade_database.finish_scores(record['id'],record,previous['entry_analysis'],previous))

    def test_edit_validation_and_future_linked_evidence(self):
        source = setup_database.store_snapshot(uuid4(),{},snapshot())
        cutoff = datetime.fromisoformat(source['snapshot']['cutoff_at'])
        record = self.create(entry_at=cutoff.isoformat(),setup_id=source['id'])
        self.post(record,'/edits',self.body(record,{'entry_at':(cutoff-timedelta(seconds=1)).isoformat()}),422)
        self.post(record,'/edits',self.body(record,{'entry_at':(datetime.now(timezone.utc)+timedelta(days=1)).isoformat()}),422)
        self.post(record,'/edits',self.body(record,{'initial_stop_loss':'1.30000'}),422)
        corrected = self.post(record,'/edits',self.body(record,{'entry_reason':'Corrected note'}))
        self.assertEqual(record['context']['setup'],corrected['context']['setup'])
        self.assertEqual(record['strategy_analyses'][0]['analysis']['rule_set'],corrected['strategy_analyses'][0]['analysis']['rule_set'])
        closed = self.close(corrected)
        self.post(closed,'/edits',{**self.body(closed),'exit':None},409)
        self.post(closed,'/edits',self.body(closed,exit={'exit_at':(cutoff-timedelta(hours=1)).isoformat()}),422)

    def test_prior_coach_evidence_kept_and_pending_review_cancelled(self):
        record = self.create()
        review = self.post(record,'/coach-reviews',{'request_id':str(uuid4())})
        self.assertEqual(review['status'],'completed',review.get('error_message'))
        pending, _ = trade_coach_database.reserve(record['id'],CoachRequest(request_id=uuid4()),'demo','1')
        body = self.body(record,{'direction':'short','initial_stop_loss':None,'initial_take_profit':None})
        corrected = self.post(record,'/edits',body)
        old_review = self.client.get(self.path(record,'/coach-reviews/'+review['id'])).json()
        self.assertEqual(old_review,review)
        self.assertEqual(old_review['direction'],'long')
        self.assertEqual(trade_coach_database.finish(pending['id'],error='Late worker')['status'],'failed')
        new_review = self.post(corrected,'/coach-reviews',{'request_id':str(uuid4())})
        self.assertEqual(new_review['status'],'completed',new_review['error_message'])
        self.assertEqual(new_review['snapshot']['trade_revision'],1)
        self.assertEqual(new_review['direction'],'short')
