"""Historical context for the open-trade coach. Never used for strategy scores."""
from datetime import datetime

from market import data as md
from market.zone_review import zone_review_context
from trades.timeline import MAX_CANDLES, PAGE_SIZE, trading_bar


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


def coach_zone_context(zone, source, entry):
    return zone_review_context(zone, source, entry, periods=('through_entry', 'since_entry'),
                               anchor='last_visit_through_entry')
