"""Offline provisional H4 coverage for live setup and trade reviews."""
from copy import deepcopy
from datetime import timedelta
import json
import unittest
from unittest.mock import patch
from uuid import uuid4

from journals.grounding import InvalidJournalEvidence
from market import data as md, forming
from setups import ai, evidence
from setups.models import SetupEditInput, SetupInput
from tests.test_custom_range import range_payload
from tests.test_setup_evaluator import inputs, quote_at, valid_assessment
from tests.test_today import Clock, NOW, instant


def live_snapshot(last="1.12560", *, raw=None, quote=None, **kwargs):
    if raw is None:
        raw = range_payload()
        raw['candles'][-3].update(complete=False, mid=dict(o='1.12680', h='1.12690', l='1.12520', c=last))
    entry = SetupInput(**inputs(mode='live', as_of=None, include_quote=True, **kwargs))
    with patch.object(md, '_fetch_candles', return_value=raw), patch.object(evidence, 'datetime', Clock), \
            patch('market.today.datetime', Clock), patch.object(evidence, 'fetch_quote', return_value=quote or quote_at()):
        result = evidence.build_setup_snapshot(entry, include_full_score=True)
    result['catalog'] = ai.build_catalog(result)
    return result


class FormingReviewTests(unittest.TestCase):
    def test_live_setup_separates_break_and_wick_from_all_official_inputs(self):
        broken, wick = live_snapshot(), live_snapshot('1.12640')
        for key in ('zones', 'source_candles', 'market_data', 'rule_evaluation', 'full_setup_score', 'catalog'):
            self.assertEqual(broken[key], wick[key], key)
        bar = broken['forming_candle']
        self.assertEqual(bar['as_of'], broken['cutoff_at'])
        self.assertEqual(bar['open_time'], broken['data_through'])
        self.assertFalse(bar['complete'])
        self.assertEqual((bar['body_pips'], bar['lower_wick_pips'], bar['upper_wick_pips']), (12, 4, 1))
        self.assertEqual(bar['zone_reads'][0]['state'], 'possible_break')
        self.assertEqual(bar['zone_reads'][0]['beyond_pips'], 4)
        self.assertEqual(wick['forming_candle']['zone_reads'][0]['state'], 'wick_back')
        self.assertNotEqual(bar['indicators'], wick['forming_candle']['indicators'])
        self.assertNotEqual(bar['momentum'], wick['forming_candle']['momentum'])
        self.assertEqual(len(bar['if_closed_now']['factors']), 4)
        self.assertEqual(ai.ai_input(broken)['forming_candle'], bar)
        self.assertEqual(ai.ai_input(broken)['overall_basis']['context_roles']['forming'], 'context')

    def test_boundaries_both_sides_and_no_repeat_breaks(self):
        bar = {'open': 1.1265, 'low': 1.126, 'high': 1.127, 'last': 1.126}
        def state(kind='support', previous='inside', pending=False, **changes):
            zone = dict(id='Z1', label='Level', kind=kind, lower='1.126', upper='1.127',
                        last_close_position=previous, patterns={'breakouts': [{'status':'pending'}] if pending else []})
            return forming.zone_reads({**bar, **changes}, [zone])[0]['state']
        self.assertEqual(state(), 'testing')
        self.assertEqual(state('resistance', last=1.127), 'testing')
        self.assertEqual(state('resistance', high=1.128, last=1.1275), 'possible_break')
        self.assertEqual(state('resistance', high=1.128, last=1.127), 'wick_back')
        self.assertEqual(state('resistance','above', high=1.128, last=1.1275), 'already_beyond')
        self.assertEqual(state('support','below', low=1.124, last=1.125), 'already_beyond')
        self.assertEqual(state(pending=True, low=1.124, last=1.125), 'already_beyond')
        self.assertEqual(state(open=1.125, low=1.124, last=1.125), 'opened_beyond')
        self.assertEqual(state(open=1.128, low=1.128, high=1.129, last=1.128), 'no_test')

    def test_forming_is_context_and_a_possible_break_must_be_cited(self):
        snap = live_snapshot()
        answer = valid_assessment(snap)
        def parse():
            return ai.parse_assessment(json.dumps(answer), snap)
        with self.assertRaises(InvalidJournalEvidence):
            parse()
        overall = answer['overall_assessment']
        overall.update(context_ids=['forming', 'blind_spots'],
                       explanation='The dip below support is unconfirmed until the candle closes.')
        self.assertEqual(parse(), answer)
        overall.update(verdict='mixed', fact_ids=overall['fact_ids'][:1])
        with self.assertRaises(InvalidJournalEvidence):
            parse()
        overall['verdict'] = 'insufficient_evidence'
        snap.pop('forming_candle')
        with self.assertRaises(InvalidJournalEvidence):
            parse()

    def test_preview_and_edits_only_recheck_annotations_against_frozen_prices(self):
        original = live_snapshot(zones=[])
        initial = deepcopy(original)
        preview = {'id':str(uuid4()), 'selection':{'mode':'live','as_of':None,'include_quote':True},
                   'snapshot': original}
        with patch.object(md, '_fetch_candles', side_effect=AssertionError('No later data')):
            captured = evidence.capture_preview(SetupInput(**inputs(mode='live', as_of=None, include_quote=True)), preview)
            edited = evidence.revise_snapshot(captured, SetupEditInput(request_id=uuid4(), direction='short',
                zones=[dict(kind='resistance', label='Ceiling', lower='1.127', upper='1.128')]))
        self.assertEqual(original, initial)
        self.assertEqual(captured['forming_candle']['zone_reads'][0]['state'], 'possible_break')
        self.assertEqual(edited['forming_candle']['zone_reads'][0]['state'], 'no_test')
        for key in ('indicators','open','last','high','low','as_of','if_closed_now'):
            self.assertEqual(edited['forming_candle'][key], initial['forming_candle'][key])

    def test_missing_invalid_future_and_closed_bars_are_omitted(self):
        for change in ({'complete':True}, {'time': (NOW + timedelta(hours=3)).isoformat()},
                       {'volume':0}, {'mid':{}}, {'time': (NOW - timedelta(hours=5)).isoformat()}):
            raw = range_payload()
            raw['candles'][-3].update({'complete':False, **change})
            with self.subTest(change=change), patch.object(md, '_fetch_candles', return_value=raw):
                self.assertIsNone(forming.fetch(NOW))
        self.assertIsNone(live_snapshot(quote=quote_at(NOW-timedelta(minutes=3)))['forming_candle'])
        with patch.object(md, '_fetch_candles', side_effect=md.MarketDataError('offline')):
            self.assertIsNone(forming.fetch(NOW))
        with patch.object(md, '_fetch_candles', side_effect=AssertionError('Weekend')):
            self.assertIsNone(forming.fetch(instant('2026-10-24T07:00:00')))

    def test_historical_and_disabled_requests_never_capture_a_partial_bar(self):
        with patch.object(md, '_fetch_candles', return_value=range_payload()), patch.object(evidence, 'datetime', Clock), \
                patch.object(forming, 'fetch', side_effect=AssertionError('No live request')):
            for opts in ({}, {'mode':'live','as_of':None}):
                captured = evidence.build_setup_snapshot(SetupInput(**inputs(**opts)))
                self.assertNotIn('forming_candle', captured)
