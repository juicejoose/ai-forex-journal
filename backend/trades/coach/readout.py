"""Summarize already-scored, completed H4 candles for an open-trade review."""

from market.score_history import alignment_history, earlier_score_blocks, factor_history

DIRECTIONAL_EVENTS = {'rejection', 'breakout', 'retest_held'}


def hold_alignment(snapshot):
    """Describe the hold using only the scores frozen in this review."""
    hold = snapshot.get('full_trade') or {}
    rows = hold.get('candles')
    direction = snapshot.get('trade', {}).get('direction')
    return alignment_history(rows, direction, (hold.get('summary') or {}).get('net_score'))


def current_zone_events(zone, through):
    return [event for event in zone['patterns']['events']
            if event['close_time'] == through and event['kind'] in DIRECTIONAL_EVENTS]


def _price_action(snapshot, count):
    zones = snapshot['zones']
    matches = []
    desired = 'bullish' if snapshot['trade']['direction'] == 'long' else 'bearish'
    for zone in zones:
        for event in current_zone_events(zone, snapshot['data_through']):
            matches.append({'zone_id': zone['id'], 'zone_label': zone['label'], 'event_id': event['id'],
                            'kind': event['kind'], 'direction': event['direction']})
    directions = {event['direction'] for event in matches}
    partial = any(zone['patterns']['status'] != 'covered' for zone in zones)
    if not count:
        status = 'awaiting_close'
    elif not zones:
        status = 'no_zones'
    elif not snapshot['covers_latest_close']:
        status = 'unavailable'
    elif len(directions) > 1:
        status = 'mixed'
    elif directions:
        status = 'supports' if desired in directions else 'opposes'
    else:
        status = 'limited_history' if partial else 'no_match'
    return {'status': status, 'partial_coverage': partial,
            'matches': matches if count and snapshot['covers_latest_close'] else []}


def build_readout(snapshot):
    rows = snapshot['full_trade']['candles']
    latest = snapshot['latest_summary']
    count = len(rows)
    available = snapshot['covers_latest_close'] and latest['net_score'] is not None
    alignment = 'insufficient_evidence'
    if available:
        relative_net = latest['net_score'] * (1 if snapshot['trade']['direction'] == 'long' else -1)
        alignment = 'supported' if relative_net > 0 else 'contradicted' if relative_net < 0 else 'balanced'
    return {'strategy_alignment': alignment, 'market_net_score': latest['net_score'] if available else None,
            'hold_closes': count, 'price_action': _price_action(snapshot, count),
            'hold_alignment': hold_alignment(snapshot),
            'earlier_score_blocks': earlier_score_blocks(rows, snapshot['trade']['direction']),
            'factor_history': factor_history(snapshot['entry_score']['candle'], rows, baseline_key='entry')}
