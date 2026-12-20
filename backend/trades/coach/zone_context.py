"""Historical context for the open-trade coach. Never used for strategy scores."""
from datetime import datetime

from market import data as md
from market.zone_history import _next_open, analyze_zone_history, history_summary
from market.zone_patterns import pattern_summary
from trades.timeline import MAX_CANDLES, PAGE_SIZE, trading_bar

VISIT_LIMIT = 5


def earlier_zone_candles(zones, source):
    """One shared, backwards-only extension for levels older than the score warmup."""
    origins = [z.origin_at for z in zones if z.origin_at]
    if not origins:
        return []
    start = min(origins)
    cursor = datetime.fromisoformat(source[0]['open_time'])
    earlier = []
    for _ in range(MAX_CANDLES // PAGE_SIZE + 1):
        if cursor <= start or len(earlier) >= MAX_CANDLES:
            break
        count = min(PAGE_SIZE, MAX_CANDLES - len(earlier), (cursor - start) // md.CANDLE_DURATION + 1)
        try:
            page = md._parse_candles(md._fetch_candles(cursor, count=count), cursor)
        except md.MarketDataError:
            # The history service marks any unreached origin as partial.
            break
        if not page:
            break
        # Keep the boundary candle if the origin falls mid-bar or over a weekend.
        # History still excludes all bars opening before the origin.
        earlier.extend(c for c in page if trading_bar(c.open_time))
        cursor = page[0].open_time
    earlier.sort(key=lambda c: c.open_time)
    first = next((i for i, c in enumerate(earlier) if c.open_time >= start), len(earlier))
    if first and (first == len(earlier) or earlier[first].open_time != start):
        first -= 1
    return [dict(open_time=c.open_time.isoformat(), close_time=c.close_time.isoformat(),
                 open=c.open, high=c.high, low=c.low, close=c.close, price_updates=c.price_updates)
            for c in earlier[first:]]


def _pattern_windows(patterns, source, entry):
    """Partition by confirmation close. Retests may refer across the entry boundary."""
    def window(stamp):
        return 'through_entry' if stamp <= entry else 'since_entry'

    windows = {key: {'eligible_closes': 0, 'events': [], 'counts': None, 'per_100_closes': None}
               for key in ('through_entry', 'since_entry')}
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


def coach_zone_context(zone, source, entry):
    """Keep original pattern and visit details in the snapshot, send a compact chronology."""
    context = {k: v for k, v in zone.items() if k not in ('history', 'patterns')}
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
    history['last_visit_through_entry'] = None
    if zone.get('origin_at') and datetime.fromisoformat(zone['origin_at']) <= entry:
        # Rebuild at the earlier cutoff. A visit or its follow-up can straddle entry.
        prior = analyze_zone_history(zone, source, entry)
        if prior['visits']:
            history['last_visit_through_entry'] = detailed_visit(prior['visits'][-1])

    patterns = pattern_summary(zone['patterns'])
    patterns['events_without_full_detail'] = patterns.pop('omitted_events')
    patterns['windows'] = _pattern_windows(zone['patterns'], source, entry)
    return {**context, 'history': history, 'patterns': patterns}
