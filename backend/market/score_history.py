"""Bounded summaries of completed four-factor H4 scores for AI reviews."""

from collections import deque
from copy import deepcopy
from math import fsum, isfinite

RECENT_LIMIT = 30
DETAILED_LIMIT = 6
MAX_EARLIER_BLOCKS = 5


def _net(row):
    value = row.get('net_score')
    if row.get('direction') == 'insufficient_data' or type(value) not in (int, float) or not isfinite(value):
        return None
    return value


def _alignment(net, direction):
    if net is None:
        return 'unavailable'
    if net == 0:
        return 'balanced'
    return 'supportive' if (net > 0) == (direction == 'long') else 'opposing'


def recent_scores(rows, *, catalogued=0):
    """Keep details for the last six. Setup session factors already have detailed catalog facts."""
    recent = []
    tail = rows[-RECENT_LIMIT:]
    for i, row in enumerate(tail):
        if len(tail) - DETAILED_LIMIT <= i < len(tail) - catalogued:
            item = deepcopy(row)
            if _net(row) is None:
                for key in ('net_score', 'bullish_points', 'bearish_points',
                            'bullish_alignment_percent', 'bearish_alignment_percent'):
                    item[key] = None
            recent.append(item)
            continue
        item = {key: row[key] for key in ('candle_id', 'open_time', 'close_time', 'direction')}
        item['factors'] = [{'factor_id': f['factor_id'], **_state(f)} for f in row['factors']]
        item['net_score'] = _net(row)
        for key in ('bullish_points', 'bearish_points'):
            item[key] = row[key] if item['net_score'] is not None else None
        recent.append(item)
    return recent


def earlier_score_blocks(rows, direction):
    """Summarize the prefix only, oldest first. Split by close count across weekends."""
    count = len(rows) - RECENT_LIMIT
    if count <= 0:
        return []
    # Roughly a trading day per group for short prefixes. Bound longer holds to five groups.
    groups = min(MAX_EARLIER_BLOCKS, (count + 5) // 6)
    size, extra = divmod(count, groups)
    start = 0
    blocks = []
    for index in range(groups):
        stop = start + size + (index < extra)
        nets = [_net(row) for row in rows[start:stop]]
        counts = dict(supportive=0, opposing=0, balanced=0, unavailable=0)
        for net in nets:
            counts[_alignment(net, direction)] += 1
        blocks.append({
            'first_close': rows[start]['close_time'], 'last_close': rows[stop - 1]['close_time'],
            'count': len(nets), 'counts': counts,
            'average_net': None if counts['unavailable'] else fsum(nets) / len(nets),
            'first_net': nets[0], 'last_net': nets[-1],
        })
        start = stop
    return blocks


def alignment_history(rows, direction, average):
    """Keep the signed market net while measuring persistence relative to the proposed side."""
    if not rows or direction not in ('long', 'short'):
        return None

    counts = dict(supportive=0, opposing=0, balanced=0, unavailable=0)
    latest_run = previous_run = None
    recent_nets = deque(maxlen=2)
    for row in rows:
        net = _net(row)
        status = _alignment(net, direction)
        if latest_run is None or latest_run['status'] != status:
            previous_run, latest_run = latest_run, {'status': status, 'count': 0}
        latest_run['count'] += 1
        counts[status] += 1
        recent_nets.append(net)
    return {'total': len(rows), 'counts': counts, 'latest_run': latest_run, 'previous_run': previous_run,
            'recent_nets': list(recent_nets),
            'average_net': None if counts['unavailable'] else average}


def _state(factor):
    return {key: factor[key] for key in ('outcome', 'bullish_points', 'bearish_points')}


def factor_history(baseline, rows, *, baseline_key):
    history = {}
    for factor in baseline['factors']:
        initial = _state(factor)
        history[factor['factor_id']] = {'factor_id': factor['factor_id'], 'name': factor['name'],
            baseline_key: initial, 'latest': initial, 'previous': None, 'changed_at': None,
            'consecutive_closes': 0, 'change_count': 0}
    for candle in rows:
        for factor in candle['factors']:
            item = history[factor['factor_id']]
            current = _state(factor)
            if current != item['latest']:
                item['change_count'] += 1
                item.update(previous=item['latest'], latest=current, changed_at=candle['close_time'],
                            consecutive_closes=0)
            item['consecutive_closes'] += 1
    return list(history.values())
