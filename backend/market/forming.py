"""Freeze one live, unfinished H4 observation separately from closed-bar evidence."""
from datetime import datetime
from decimal import Decimal

from market import data as md, strategy_rules as rules
from market.today import session_context
from market.zone_history import _next_open, _position


def fetch(at):
    """Sample before the review cutoff. An optional feed failure must not block the review."""
    _, start, _, count, closed, _ = session_context(at)
    if closed:
        return None
    expected = start + md.CANDLE_DURATION * count
    try:
        candles = md._parse_candles(md._fetch_candles(at, count=2), at, include_forming=True)
    except md.MarketDataError:
        return None
    return next((c for c in candles if not c.complete and c.open_time == expected and c.price_updates), None)


def _pips(a, b):
    return round(abs(a - b) * 10000, 2)


def zone_reads(bar, zones):
    """The range says where price traded, never the order of intrabar moves."""
    opened, high, low, last = (Decimal(str(bar[k])) for k in ('open', 'high', 'low', 'last'))
    result = []
    for zone in zones:
        lower, upper = Decimal(zone['lower']), Decimal(zone['upper'])
        support = zone['kind'] == 'support'
        side, edge = ('below', lower) if support else ('above', upper)
        position = _position(last, lower, upper)
        beyond = position == side
        previous_beyond = zone['last_close_position'] == side
        opened_beyond = _position(opened, lower, upper) == side
        pierced = low < lower if support else high > upper
        touched = low <= upper and high >= lower
        pending = any(b['status'] == 'pending' for b in zone.get('patterns', {}).get('breakouts', []))
        if previous_beyond or pending:
            state = 'already_beyond' if beyond else ('returned_to_zone' if touched else 'no_test')
        elif opened_beyond:
            state = 'opened_beyond' if beyond else 'returned_to_zone'
        elif beyond:
            state = 'possible_break'
        elif pierced:
            state = 'wick_back'
        elif touched:
            state = 'testing' if lower <= last <= upper else 'moved_away'
        else:
            state = 'no_test'
        result.append({'id': zone['id'], 'label': zone['label'], 'kind': zone['kind'],
                       'lower': zone['lower'], 'upper': zone['upper'], 'state': state,
                       'last_close_position': zone['last_close_position'],
                       'position': position, 'touched': touched,
                       'beyond_pips': float(_pips(last, edge)) if beyond else 0})
    return result


def observation(candidate, cutoff, quote, source, definition, zones, *, entry_at=None):
    """Use the same indicator seed and rule revision as the closed series, in isolation."""
    if (candidate is None or candidate.complete or not source or quote['status'] != 'available'
            or not candidate.open_time <= datetime.fromisoformat(quote['time']) <= cutoff < candidate.close_time
            or _next_open(datetime.fromisoformat(source[-1]['close_time'])) != candidate.open_time):
        return None
    series = [md.Candle(datetime.fromisoformat(c['open_time']), c['open'], c['high'],
                        c['low'], c['close'], c['price_updates']) for c in source]
    if len(series) < md.WARMUP_COUNT:
        return None
    older, previous, current = md._indicator_rows([*series, candidate], len(series) - 2)
    hypothetical = rules.score_candles([current], older, previous, definition, {'C1': current})[0]
    indicators = current['indicators']
    momentum = next(f for f in hypothetical['factors'] if f['factor_id'] == 'momentum')
    price, opened = candidate.close, candidate.open
    reading = {
        'complete': False, 'as_of': cutoff.isoformat(), 'open_time': current['open_time'],
        'scheduled_close': current['close_time'], 'open': opened, 'last': price,
        'high': candidate.high, 'low': candidate.low,
        'body_pips': _pips(price, opened),
        'upper_wick_pips': _pips(candidate.high, max(opened, price)),
        'lower_wick_pips': _pips(min(opened, price), candidate.low),
        'overlaps_entry': entry_at is not None and candidate.open_time < entry_at,
        'indicators': {k: indicators[k] for k in ('ema20', 'sma190', 'rsi14', 'rsi14_sma14')},
        'momentum': indicators['squeeze']['momentum'],
        'previous_momentum': previous['indicators']['squeeze']['momentum'],
        'momentum_change': momentum.get('momentum_change'),
        'if_closed_now': {
            'direction': hypothetical['direction'],
            'net_score': None if hypothetical['unavailable_factors'] else hypothetical['net_score'],
            'factors': [{k: f[k] for k in ('factor_id', 'outcome', 'bullish_points', 'bearish_points')}
                        for f in hypothetical['factors']],
        },
    }
    reading['zone_reads'] = zone_reads(reading, zones)
    return reading
