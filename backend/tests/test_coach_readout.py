"""Replay completed H4 evidence without sending trades to an external provider."""
import unittest

from market.score_history import earlier_score_blocks, recent_scores
from trades.coach.readout import build_readout


def factor(name, score):
    return {'name': name, 'factor_id': name, 'outcome': 'bullish' if score>0 else 'bearish' if score<0 else 'neutral',
            'bullish_points': max(0,score), 'bearish_points': max(0,-score)}


def candle(hour, scores):
    return {'close_time': f'2026-10-21T{hour:02}:00:00+00:00',
            'factors': [factor(name,score) for name,score in zip(('Closes','EMA/SMA','RSI','Momentum'),scores)]}


def replay(direction='long', rows=None, zones=(), fresh=True):
    entry = candle(1, (0,2,0,1))
    if rows is None:
        rows = [candle(5, (0,2,0,-0.5))]
    latest = rows[-1] if rows else entry
    net = sum(f['bullish_points']-f['bearish_points'] for f in latest['factors'])
    return build_readout({'entry_score':{'candle':entry},'full_trade':{'candles':rows},
                         'covers_latest_close':fresh,'latest_summary':{'net_score':net},
                         'trade':{'direction':direction},'data_through':latest['close_time'],'zones':zones})


def zone(name, events, status='covered'):
    return {'id':name,'label':name,'patterns':{'events':[
        {'kind':kind,'direction':direction,'id':f'{name}-{i}', 'close_time':candle(hour,())['close_time']}
        for i,(hour,kind,direction) in enumerate(events)],'status':status}}


class CoachReadoutTests(unittest.TestCase):
    def test_weighted_direction_and_price_action_can_disagree(self):
        resistance = zone('ceiling',[(5,'rejection','bearish')])
        long = replay(zones=[resistance])
        short = replay('short',zones=[resistance])
        self.assertEqual(long['strategy_alignment'],'supported')
        self.assertEqual(long['price_action']['status'],'opposes')
        self.assertEqual(short['strategy_alignment'],'contradicted')
        self.assertEqual(short['price_action']['status'],'supports')
        self.assertEqual(long['market_net_score'],1.5)
        self.assertEqual(short['market_net_score'],1.5)
        self.assertEqual(short['price_action']['matches'][0]['zone_label'],'ceiling')

    def test_ties_missing_and_stale(self):
        for scores in ((0,0,0,0),(-1,2,-1,0)):
            self.assertEqual(replay(rows=[candle(5,scores)])['strategy_alignment'],'balanced')
        snap = replay(fresh=False,zones=[zone('floor',[(5,'rejection','bullish')])])
        self.assertEqual(snap['strategy_alignment'],'insufficient_evidence')
        self.assertIsNone(snap['market_net_score'])
        self.assertEqual(snap['price_action']['status'],'unavailable')
        self.assertEqual(snap['price_action']['matches'],[])

    def test_prior_or_invalidated_zone_events_do_not_vote(self):
        self.assertEqual(replay()['price_action']['status'],'no_zones')
        untested = zone('ceiling',[],'not_requested')
        self.assertEqual(replay(zones=[untested])['price_action']['status'],'limited_history')
        earlier = zone('floor',[(1,'rejection','bullish'),(5,'retest_invalidated','bullish')])
        self.assertEqual(replay(zones=[earlier])['price_action']['status'],'no_match')
        both = replay(zones=[zone('floor',[(5,'retest_held','bullish')]),zone('ceiling',[(5,'rejection','bearish')]),untested])
        self.assertEqual(both['price_action']['status'],'mixed')
        self.assertTrue(both['price_action']['partial_coverage'])

    def test_factor_return_to_entry_weight_change_and_persistence(self):
        rows=[candle(5,(0,2,0,-1)),candle(9,(0,1,0,1)),candle(13,(0,1,0,1))]
        # A replay at an earlier cutoff only sees its prefix.
        early=replay(rows=rows[:1]);late=replay(rows=rows)
        self.assertEqual(early['factor_history'][3]['latest']['outcome'],'bearish')
        momentum=late['factor_history'][3]
        self.assertEqual(momentum['entry'],momentum['latest'])
        self.assertEqual(momentum['previous']['outcome'],'bearish')
        self.assertEqual(momentum['change_count'], 2)
        self.assertEqual(momentum['changed_at'],rows[1]['close_time'])
        self.assertEqual(momentum['consecutive_closes'],2)
        ema=late['factor_history'][1]
        self.assertEqual(ema['change_count'], 1)
        self.assertEqual((ema['previous']['bullish_points'],ema['latest']['bullish_points']),(2,1))
        self.assertEqual(late['factor_history'][2]['consecutive_closes'],3)
        self.assertIsNone(late['factor_history'][2]['changed_at'])
        self.assertEqual(late['factor_history'][2]['change_count'], 0)

    def test_before_first_close_has_no_new_match_or_persistence(self):
        before=replay(rows=[],zones=[zone('floor',[(1,'rejection','bullish')])])
        self.assertEqual(before['hold_closes'],0)
        self.assertEqual(before['price_action'],{'status':'awaiting_close','matches':[],'partial_coverage':False})
        self.assertTrue(all(item['consecutive_closes']==0 for item in before['factor_history']))
        self.assertIsNone(before['hold_alignment'])
        self.assertEqual(before['earlier_score_blocks'], [])


class ScoreHistoryTests(unittest.TestCase):
    @staticmethod
    def rows(n):
        return [dict(candle_id=str(i), open_time=i, close_time=i + 1, direction='bullish', net_score=1,
                     bullish_points=2, bearish_points=1, factors=[factor('RSI', 1)]) for i in range(n)]

    def test_two_windows_cover_exactly_the_scored_closes_even_at_the_limit(self):
        for n in (0, 1, 6, 7, 29, 30, 31, 37, 60, 103, 10000):
            with self.subTest(n=n):
                rows = self.rows(n)
                recent = recent_scores(rows)
                blocks = earlier_score_blocks(rows, 'long')
                self.assertEqual(len(recent), min(n, 30))
                self.assertLessEqual(len(blocks), 5)
                closes = []
                for block in blocks:
                    self.assertEqual(block['last_close'] - block['first_close'] + 1, block['count'])
                    self.assertEqual(block['counts']['supportive'], block['count'])
                    closes.extend(range(block['first_close'], block['last_close'] + 1))
                closes.extend(row['close_time'] for row in recent)
                self.assertEqual(closes, list(range(1, n+1)))

    def test_short_reverses_alignment_but_not_the_market_path(self):
        rows = self.rows(34)
        for row, net in zip(rows, (-2, 0, -1, 1)):
            row['net_score'] = net
            row['direction'] = 'bullish' if net > 0 else 'bearish' if net < 0 else 'mixed'
        block = earlier_score_blocks(rows, 'short')[0]
        self.assertEqual((block['first_net'], block['average_net'], block['last_net']), (-2, -.5, 1))
        self.assertEqual(block['counts'], dict(supportive=2, opposing=1, balanced=1, unavailable=0))
        self.assertEqual(earlier_score_blocks(rows, 'long')[0]['counts']['supportive'], 1)

    def test_missing_values_never_become_zero_or_a_partial_net(self):
        rows = self.rows(34)
        for i in (0, 4, -1):
            rows[i]['direction'] = 'insufficient_data'
        block = earlier_score_blocks(rows, 'long')[0]
        self.assertIsNone(block['average_net'])
        self.assertIsNone(block['first_net'])
        self.assertEqual(block['counts']['unavailable'], 1)
        recent = recent_scores(rows)
        for row in (recent[0], recent[-1]):
            self.assertIsNone(row['net_score'])
            self.assertIsNone(row['bullish_points'])
        self.assertEqual(rows[-1]['net_score'], 1)
