"""Assessment score windows are frozen on reservation and independent of later selections."""
from datetime import datetime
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

import database
from market import data as md
from setups import ai, scores, storage
from tests.test_setup_evaluator import ENVIRONMENT, inputs, main, range_payload, snapshot, valid_assessment


class AssessmentScoreTests(unittest.TestCase):
    def setUp(self):
        directory = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(database, 'DB_PATH', Path(directory) / 'test.db'))
        self.enterContext(patch.dict(os.environ, ENVIRONMENT, clear=True))
        self.client = self.enterContext(TestClient(main.app))
        self.provider = self.enterContext(patch.object(main.client.responses, 'create', side_effect=self.respond))
        with patch.object(md, '_fetch_candles', return_value=range_payload()):
            response = self.client.post('/setup-snapshots', json=inputs(direction='short'))
        self.assertEqual(response.status_code, 201)
        self.record = response.json()
        self.snap = self.record['snapshot']
        self.rows = self.snap['full_setup_score']['candles']
        self.url = '/setup-snapshots/' + self.record['id']
        self.market = self.enterContext(patch.object(md, '_fetch_candles', side_effect=AssertionError('Unexpected refresh')))

    def respond(self, **kwargs):
        payload = json.loads(kwargs['input'])
        answer = valid_assessment(self.snap, weighted=bool(payload.get('weighting')))
        for fact in payload['facts']:
            if 'score_window' in fact['evidence']:
                key = 'supporting_facts' if fact['role'] == 'supports' else 'conflicting_facts'
                answer[key].append(fact['id'])
        return SimpleNamespace(status='completed', model='offline', id='offline', output_text=json.dumps(answer))

    def evaluate(self, body):
        return self.client.post(self.url + '/evaluate', json=body)

    def test_archived_inputs_preserve_each_request_and_are_scoped_to_its_setup(self):
        body = {'request_id': str(uuid4()), 'range_start': self.rows[-17]['open_time']}
        first = self.evaluate(body).json()
        self.assertEqual(first['status'], 'completed')
        sent = self.provider.call_args.kwargs
        second = self.evaluate({'request_id': str(uuid4())}).json()
        self.assertNotEqual(sent['input'], self.provider.call_args.kwargs['input'])
        suffix = '/evaluations/' + first['id'] + '/inputs'
        with patch.object(ai, 'INSTRUCTIONS', 'Newer instructions'):
            self.assertEqual(self.evaluate(body).json(), first)
            response = self.client.get(self.url + suffix)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['cache-control'], 'no-store')
        self.assertEqual(response.json(), {'request': sent})
        other = storage.store_snapshot(uuid4(), {}, self.snap)
        self.assertEqual(self.client.get('/setup-snapshots/' + other['id'] + suffix).status_code, 404)
        self.assertNotIn('request', second)
        for sql in ("UPDATE setup_assessment_inputs SET payload=x'00'", "DELETE FROM setup_assessment_inputs"):
            with self.subTest(sql=sql), self.assertRaises(sqlite3.IntegrityError), database.get_connection(write=True) as con:
                con.execute(sql)
        self.assertEqual(self.client.delete(self.url).status_code, 204)
        self.assertEqual(self.client.get(self.url + suffix).status_code, 404)
        with database.get_connection() as con:
            self.assertEqual(con.execute('SELECT count(*) FROM setup_assessment_inputs').fetchone()[0], 0)
        self.assertEqual(self.provider.call_count, 2)
        self.market.assert_not_called()

    def test_frozen_live_preview_reaches_ai_after_zone_selection_with_no_refresh(self):
        from tests.test_forming_review import live_snapshot
        selection = {'mode': 'live', 'include_quote': True, 'as_of': None}
        preview = storage.store_preview(uuid4(), selection, live_snapshot(zones=[]))
        response = self.client.post('/setup-snapshots', json=inputs(preview_id=preview['id'], **selection))
        self.assertEqual(response.status_code, 201, response.text[:200])
        self.snap = response.json()['snapshot']
        self.url = '/setup-snapshots/' + response.json()['id']
        def answer(**kwargs):
            reply = self.respond(**kwargs)
            result = json.loads(reply.output_text)
            result['overall_assessment']['context_ids'].append('forming')
            result['overall_assessment']['explanation'] = 'The dip below support remains unconfirmed until the candle closes.'
            reply.output_text = json.dumps(result)
            return reply
        self.provider.side_effect = answer
        result = self.evaluate({'request_id': str(uuid4())}).json()
        self.assertEqual(result['status'], 'completed', result.get('error_message'))
        payload = json.loads(self.provider.call_args.kwargs['input'])
        self.assertEqual(payload['forming_candle']['zone_reads'][0]['state'], 'possible_break')
        self.assertEqual(payload['forming_candle'], self.snap['forming_candle'])
        self.assertEqual(payload['score_windows']['latest']['end'], self.snap['data_through'])
        history = payload['score_windows']['history']
        self.assertEqual(history['recent_candles'][-1]['close_time'], self.snap['data_through'])
        self.assertNotIn(self.snap['forming_candle']['open_time'],
                         [row['open_time'] for row in history['recent_candles']])
        reopened = self.client.get(self.url).json()
        self.assertEqual(reopened['snapshot']['forming_candle'], payload['forming_candle'])
        self.assertEqual(reopened['evaluations'][0]['result'], result['result'])
        self.market.assert_not_called()
        self.provider.assert_called_once()

    def test_assessment_uses_server_scores_and_persists_each_selection(self):
        start = self.rows[-17]['open_time']
        request = {'request_id': str(uuid4()), 'range_start': start}
        first = self.evaluate(request).json()
        self.assertEqual(first['status'], 'completed', first)
        window = first['score_context']
        model = json.loads(self.provider.call_args.kwargs['input'])
        self.assertEqual(model['score_windows'], {k: v for k, v in window.items()
                                                  if k not in ('facts', 'market_context', 'evidence_classification', 'weighting')})
        self.assertEqual(model['weighting'], window['weighting'])
        self.assertEqual([p['candle_count'] for p in model['weighting']['components'][:3]],
                         [1, 16, len(self.rows) - 17])
        self.assertEqual(first['result']['overall_assessment']['verdict'], model['weighting']['overrides']['final_verdict'])
        self.assertIn('second_opinion', first['result']['overall_assessment'])
        self.assertEqual(model['evidence_classification'], window['evidence_classification'])
        groups = model['evidence_classification']['groups']
        self.assertIn('score_custom', groups['strategy']['fact_ids'])
        self.assertEqual(groups['score_history']['use'], 'context')
        self.assertNotIn('plan', groups)
        self.assertEqual(model['market_context'], window['market_context'])
        self.assertEqual(model['market_context']['version'], 'review_context_v2')
        self.assertIn('breaks', model['market_context']['structure'])
        self.assertEqual(model['overall_basis']['context_roles']['structure_detail'], 'context')
        self.assertEqual(model['market_context']['through'], self.snap['data_through'])
        self.assertEqual(model['facts'], self.snap['catalog']['facts'] + window['facts'])
        self.assertEqual(model['conditions'], self.snap['catalog']['conditions'])
        self.assertEqual(model['observations'], self.snap['entry']['observations'])
        for name in ('source_candles', 'range_scores', 'full_setup_score', 'market_data'):
            self.assertNotIn(name, model)
        self.assertEqual(window['custom']['start'], start)
        for scope, index in [('full', 0), ('custom', -17), ('session', 160), ('latest', -1)]:
            actual = window[scope]
            self.assertEqual(actual['end'], self.snap['data_through'])
            expected = self.record['range_scores'][self.rows[index]['open_time']]
            self.assertEqual({k: actual[k] for k in expected}, expected)
            self.assertEqual(actual['relation'], 'conflicts')  # Short proposal, bullish scores.
        self.assertIn('score_full', first['result']['conflicting_facts'])
        self.assertIn('score_custom', first['result']['conflicting_facts'])
        self.assertEqual(self.evaluate(request).json(), first)
        self.assertEqual(self.evaluate({**request, 'range_start': self.rows[-1]['open_time']}).status_code, 409)
        self.provider.assert_called_once()
        second = self.evaluate({'request_id': str(uuid4()), 'range_start': self.rows[-1]['open_time']}).json()
        self.assertEqual(second['status'], 'completed')
        self.assertEqual(second['score_context']['custom'], second['score_context']['latest'])
        self.assertEqual(second['score_context']['weighting']['components'][1]['weight'], 0)
        self.assertNotIn('score_custom', second['score_context']['evidence_classification']['groups']['strategy']['fact_ids'])
        self.assertEqual([f['id'] for f in second['score_context']['facts']], ['score_full'])
        storage.init_setup_db()
        reopened = self.client.get(self.url).json()
        self.assertEqual(reopened['evaluations'], [second, first])
        self.assertEqual(reopened['snapshot'], self.snap)
        self.market.assert_not_called()

    def test_history_sends_each_scored_close_once_and_keeps_the_range_separate(self):
        request = {'request_id': str(uuid4()), 'range_start': self.rows[-17]['open_time']}
        result = self.evaluate(request).json()
        self.assertEqual(result['status'], 'completed')
        history = result['score_context']['history']
        payload = json.loads(self.provider.call_args.kwargs['input'])
        self.assertEqual(payload['score_windows']['history'], history)
        self.assertEqual(history['custom_alignment']['total'], 17)
        self.assertEqual(history['alignment']['total'], len(self.rows))
        self.assertEqual(history['alignment']['average_net'], self.snap['full_setup_score']['summary']['net_score'])
        self.assertEqual(history['alignment']['counts']['opposing'], sum(r['net_score'] > 0 for r in self.rows))
        self.assertEqual(len(history['earlier_score_blocks']), 5)
        offset = 0
        for group in history['earlier_score_blocks']:
            segment = self.rows[offset:offset + group['count']]
            self.assertEqual(group['first_close'], segment[0]['close_time'])
            self.assertEqual(group['last_close'], segment[-1]['close_time'])
            self.assertEqual(group['average_net'], sum(r['net_score'] for r in segment) / len(segment))
            self.assertEqual(sum(group['counts'].values()), len(segment))
            offset += len(segment)
        recent = history['recent_candles']
        self.assertEqual(len(recent), 30)
        self.assertEqual([r['close_time'] for r in recent], [r['close_time'] for r in self.rows[offset:]])
        for row, original in zip(recent, self.rows[offset:], strict=True):
            self.assertEqual(row['net_score'], original['net_score'])
            self.assertEqual(len(row['factors']), 4)
        self.assertNotIn('evidence', recent[0]['factors'][0])
        for row in recent[-6:]:
            for factor in row['factors']:
                if row['candle_id'].startswith('H'):
                    self.assertEqual(factor['evidence'][-1]['candle_id'], row['candle_id'])
                    self.assertTrue(all(item['close_time'] <= row['close_time'] for item in factor['evidence']))
                else:
                    self.assertTrue(any(f['evidence'].get('candle_id') == row['candle_id'] and
                                        f['evidence'].get('factor_id') == factor['factor_id'] for f in payload['facts']))
        for f in history['factor_history']:
            self.assertNotIn('entry', f)
            self.assertIn('first', f)
            self.assertGreaterEqual(f['change_count'], 0)
            self.assertTrue(1 <= f['consecutive_closes'] <= len(self.rows))
        self.assertEqual(self.evaluate(request).json(), result)
        self.market.assert_not_called()
        self.provider.assert_called_once()

    def test_history_uses_proposed_direction_without_changing_the_market_scores(self):
        short = scores.assessment_context(self.snap, None)['history']
        long = scores.assessment_context({**self.snap, 'entry': {'direction': 'long'}}, None)['history']
        self.assertEqual(long['recent_candles'], short['recent_candles'])
        self.assertEqual(long['alignment']['counts']['supportive'], short['alignment']['counts']['opposing'])
        self.assertEqual(long['custom_alignment']['total'], 1)
        self.assertEqual(long['alignment']['average_net'], short['alignment']['average_net'])

    def test_session_only_and_mismatched_history_do_not_import_newer_candles(self):
        old = {k: v for k, v in self.snap.items() if k not in ('full_setup_score', 'score_warmup')}
        result = scores.assessment_context(old, None)
        self.assertEqual(result['source'], 'session_only')
        self.assertEqual(result['history']['earlier_score_blocks'], [])
        self.assertEqual(result['history']['alignment']['total'], len(self.snap['rule_evaluation']['candles']))
        with self.assertRaises(md.MarketDataError):
            scores.assessment_context({**self.snap, 'score_warmup': []}, None)
        self.rows[0]['net_score'] += 1
        with self.assertRaises(md.MarketDataError):
            scores.assessment_context(self.snap, None)
        self.market.assert_not_called()

    def test_invalid_selection_and_browser_supplied_scores_never_reach_ai(self):
        for entry in [{'range_start': self.snap['data_through']}, {'range_start': '2026-10-23T08:30:00Z'},
                      {'range_start': '2026-10-23T05:00:00'}, {'range_start': self.snap['score_warmup'][0]['open_time']},
                      {'range_start': '2099-02-01T01:00:00Z'}, {'score_context': {}}, {'net_score': 5}]:
            with self.subTest(entry=entry):
                response = self.evaluate({'request_id':str(uuid4()), **entry})
                self.assertEqual(response.status_code, 422, response.text)
        self.provider.assert_not_called()
        self.assertEqual(storage.list_evaluations(self.record['id']), [])

    def test_duplicate_windows_share_facts_and_bad_comparisons_are_rejected(self):
        first = self.rows[0]['open_time']
        context = scores.assessment_context(self.snap, datetime.fromisoformat(first))
        context['facts'] = ai.score_facts(context)
        self.assertEqual(context['full'], context['custom'])
        self.assertEqual(len(context['facts']), 1)
        merged = ai.assessment_snapshot(self.snap, context)
        output = json.loads(self.respond(input=json.dumps(ai.ai_input(merged))).output_text)
        self.assertEqual(ai.parse_assessment(json.dumps(output), merged), output)
        for change in ({'score_comparison': 'Net rose to +4.'}, {'score_comparison': 'Buy now.'},
                       {'conflicting_facts': valid_assessment(self.snap)['conflicting_facts']},
                       {'supporting_facts': ['score_full']}, {'score_comparison': ''}):
            with self.subTest(change=change), self.assertRaises(ai.InvalidJournalEvidence):
                ai.parse_assessment(json.dumps({**output, **change}), merged)

    def test_attempt_freezes_range_before_provider_failure(self):
        start = self.rows[15]['open_time']
        def inspect(**kwargs):
            pending = storage.list_evaluations(self.record['id'])[0]
            self.assertEqual(pending['status'], 'pending')
            self.assertEqual(pending['score_context']['custom']['start'], start)
            path = self.url + '/evaluations/' + pending['id'] + '/inputs'
            self.assertEqual(self.client.get(path).json(), {'request': kwargs})
            with self.assertRaises(sqlite3.IntegrityError), database.get_connection(write=True) as con:
                con.execute("UPDATE setup_evaluations SET score_context_json='{}'")
            return SimpleNamespace(status='incomplete')
        self.provider.side_effect = inspect
        attempt = self.evaluate({'request_id': str(uuid4()), 'range_start': start}).json()
        self.assertEqual(attempt['status'], 'failed')
        self.assertIn('evidence checks', attempt['error_message'])
        self.assertEqual(attempt['score_context']['custom']['start'], start)
        path = self.url + '/evaluations/' + attempt['id'] + '/inputs'
        self.assertEqual(self.client.get(path).json(), {'request': self.provider.call_args.kwargs})

    def test_legacy_reconstruction_is_checked_and_retry_reuses_frozen_result(self):
        self.market.side_effect = None
        self.market.return_value = range_payload()
        self.snap = snapshot()
        original = storage.store_snapshot(uuid4(), {}, self.snap)
        self.url = '/setup-snapshots/' + original['id']
        history = self.client.get(self.url + '/full-score').json()
        body = {'request_id': str(uuid4()), 'range_start': history['candles'][7]['open_time'],
                'reconstruction_key': history['reconstruction_key']}
        self.assertEqual(self.evaluate({**body, 'reconstruction_key': '0'*64}).status_code, 409)
        self.provider.assert_not_called()
        attempt = self.evaluate(body).json()
        self.assertEqual(attempt['status'], 'completed', attempt)
        self.assertEqual(attempt['score_context']['source'], 'reconstructed')
        self.assertEqual(attempt['score_context']['history']['alignment']['total'], len(history['candles']))
        self.assertEqual(len(attempt['score_context']['history']['recent_candles']), 30)
        self.market.side_effect = AssertionError('Do not reconstruct a retry')
        self.assertEqual(self.evaluate(body).json(), attempt)
        self.assertEqual(self.evaluate({**body, 'reconstruction_key': '0'*64}).status_code, 409)
        self.provider.assert_called_once()
        self.assertEqual(storage.fetch_snapshot(original['id']), original)

    def test_migration_does_not_assign_today_selection_to_an_old_assessment(self):
        attempt, _ = storage.begin_evaluation(self.record['id'], uuid4(), 'offline', 'old')
        old = valid_assessment(self.snap)
        old.pop('score_comparison')
        old.pop('independent_review')
        old.pop('overall_assessment')
        storage.finish_evaluation(attempt['id'], result=old)
        with database.get_connection(write=True) as con:
            con.execute('DROP TRIGGER setup_evaluation_scores_fixed')
            con.execute('ALTER TABLE setup_evaluations DROP COLUMN score_context_json')
            con.execute('DELETE FROM setup_schema_migrations WHERE version=5')
        storage.init_setup_db()
        storage.init_setup_db()
        prior = self.client.get(self.url).json()['evaluations'][0]
        self.assertIsNone(prior['score_context'])
        self.assertEqual(prior['result'], old)
        path = self.url + '/evaluations/' + prior['id'] + '/inputs'
        self.assertEqual(self.client.get(path).json(), {'request': None})
        self.provider.assert_not_called()
