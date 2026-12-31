"""Compact H4 zone evidence for two periods sharing a single review cutoff."""
from datetime import datetime

from market.zone_history import _next_open, analyze_zone_history, history_summary
from market.zone_patterns import analyze_zone_patterns, pattern_summary
from market.zone_roles import analyze_zone_roles, role_summary

VISIT_LIMIT = 5

ROLE_GUIDANCE = """
Use a zone's role_history only as descriptive context in the individual review
and independent perspective. The original kind is the user's annotation. A break
starts a potential role. A held retest from the breakout side establishes the
new role under the H4 rule. A late_retest does the same after the first six closes.
A reclaim before a hold restores the prior role. A gap leaves the role unknown.
Describe only the saved state and dated events. The newest five role events may
omit older transitions. at_boundary is the role through the entry or custom range
start, using the supplied levels retrospectively, not proof of prior knowledge.
Do not turn role changes into directional pattern matches, recommendations,
extra points, override triggers or a reason to downgrade a verdict. The original
zone kind still governs scored patterns, critical levels and forming observations.
Never infer a role from a forming candle or fill in missing role history.
"""


def capture_zone_history(zone, source, cutoff):
    """Share the same completed evidence across setup, trade chart and coach."""
    history = analyze_zone_history(zone, source, cutoff)
    zone.update(history=history, patterns=analyze_zone_patterns(zone, source, cutoff, history),
                role_history=analyze_zone_roles(zone, source, cutoff))


def _pattern_windows(patterns, source, boundary, periods):
    """Partition by confirmation close. Retests may refer across the boundary."""
    def window(stamp):
        return periods[0] if stamp <= boundary else periods[1]

    windows = {key: {'eligible_closes': 0, 'events': [], 'counts': None, 'per_100_closes': None}
               for key in periods}
    if patterns['counts'] is None:
        return windows

    start = datetime.fromisoformat(patterns['coverage_start'])
    end = datetime.fromisoformat(patterns['coverage_end'])
    previous = None
    for candle in source:
        opened = datetime.fromisoformat(candle['open_time'])
        closed = datetime.fromisoformat(candle['close_time'])
        if opened < start or closed > end:
            continue
        if previous is not None and opened == _next_open(previous):
            windows[window(closed)]['eligible_closes'] += 1
        previous = closed

    for event in patterns['events']:
        target = windows[window(datetime.fromisoformat(event['close_time']))]
        target['events'].append({key: event[key] for key in
                                 ('id', 'kind', 'direction', 'close_time', 'close', 'breakout_id')
                                 if key in event})
    for item in windows.values():
        n = item['eligible_closes']
        if n:
            counts = dict.fromkeys(patterns['counts'], 0)
            for event in item['events']:
                counts[event['kind']] += 1
            item['counts'] = counts
            item['per_100_closes'] = {key: round(100 * value / n, 2) for key, value in counts.items()}
    return windows


def zone_review_context(zone, source, boundary, *, periods, anchor):
    """Keep original pattern and visit details in the snapshot, send a compact chronology."""
    context = {k: v for k, v in zone.items() if k not in ('history', 'patterns', 'role_history')}
    history = history_summary(zone['history'])
    visits = zone['history']['visits']
    prices = {datetime.fromisoformat(row['close_time']): row for row in source}

    def detailed_visit(visit):
        result = visit.copy()
        for edge in ('first_candle', 'last_candle'):
            candle = visit[edge]
            row = prices[datetime.fromisoformat(candle['close_time'])]
            result[edge] = {**candle, 'open': row['open'], 'high': row['high'], 'low': row['low']}
        return result

    history['recent_visits'] = [detailed_visit(v) for v in visits[-VISIT_LIMIT:]]
    history['omitted_visits'] = max(0, len(visits) - VISIT_LIMIT)
    history[anchor] = None
    prior = None
    if zone.get('origin_at') and datetime.fromisoformat(zone['origin_at']) <= boundary:
        # Rebuild at the earlier cutoff. A visit or its follow-up can straddle the boundary.
        prior = analyze_zone_history(zone, source, boundary)
        if prior['visits']:
            history[anchor] = detailed_visit(prior['visits'][-1])

    if zone.get('role_history'):
        context['role_history'] = role_summary(zone['role_history'], boundary, prior)
    patterns = pattern_summary(zone['patterns'])
    patterns['events_without_full_detail'] = patterns.pop('omitted_events')
    patterns['windows'] = _pattern_windows(zone['patterns'], source, boundary, periods)
    return {**context, 'history': history, 'patterns': patterns}
