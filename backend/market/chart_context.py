"""Chart display endpoints and reconstruction of server-owned setup history."""
from datetime import datetime
from fastapi import APIRouter, HTTPException
from pydantic import AwareDatetime
from market import data as md

CONTEXT_CANDLES = 160
DISPLAY_WARMUP = md.WARMUP_COUNT + CONTEXT_CANDLES
router = APIRouter(tags=['Chart context'])


def preceding_candles(before):
    """160 plotted bars, with 300 further bars to initialize their indicators."""
    raw = md._fetch_candles(before, count=DISPLAY_WARMUP + 20)
    candles = md._parse_candles(raw, before)[-DISPLAY_WARMUP:]
    if len(candles) < DISPLAY_WARMUP:
        raise md.MarketDataError('Not enough earlier data is available for 160 chart candles with initialized indicators.', 422)
    rows = md._indicator_rows(candles, md.WARMUP_COUNT)
    for row in rows: row['complete'] = True
    return rows


def setup_indicator_history(snapshot, *, lookback=0, allow_fetch=True):
    """Initialize saved H4 prices, fetching only older seeds missing in legacy setups."""
    reviewed = snapshot['market_data'].get('candles')
    if not reviewed or not snapshot.get('source_candles'):
        raise md.MarketDataError('This setup lacks the saved candles needed for editing.', 409)
    before = datetime.fromisoformat(reviewed[0]['open_time'])
    cutoff = datetime.fromisoformat(snapshot['cutoff_at'])
    if any(datetime.fromisoformat(row['close_time']) > cutoff for row in reviewed):
        raise md.MarketDataError('The stored setup includes evidence after its cutoff.', 409)
    history = []
    for row in [*snapshot.get('score_warmup', []), *snapshot['source_candles']]:
        closed = datetime.fromisoformat(row['close_time'])
        if closed > cutoff:
            raise md.MarketDataError('The stored setup includes evidence after its cutoff.', 409)
        if closed > before:
            continue
        candle = md.Candle(datetime.fromisoformat(row['open_time']), row['open'], row['high'],
                           row['low'], row['close'], row['price_updates'])
        if (closed != candle.close_time or row.get('complete') is False
                or (history and candle.open_time < history[-1].close_time)):
            raise md.MarketDataError('The saved setup history could not be validated.', 409)
        history.append(candle)
    if not history:
        raise md.MarketDataError('No earlier candles were saved with this setup.', 409)

    # Use older saved candles for warmup. Fetch only the missing warmup
    # strictly before the saved history.
    count = min(CONTEXT_CANDLES, len(history))
    length = md.WARMUP_COUNT + count
    if len(history) < length:
        if not allow_fetch:
            raise md.MarketDataError('The saved setup is missing indicator history.', 409)
        boundary = history[0].open_time
        missing = length - len(history)
        raw = md._fetch_candles(boundary, count=missing + 20)
        warmup = md._parse_candles(raw, boundary)[-missing:]
        if len(warmup) < missing:
            raise md.MarketDataError('Not enough older candles to initialize the setup indicators.', 422)
        history = warmup + history
    return md._indicator_rows(history[-length:], md.WARMUP_COUNT - lookback)


def setup_edit_context(snapshot):
    rows = setup_indicator_history(snapshot)
    before = datetime.fromisoformat(snapshot['market_data']['candles'][0]['open_time'])
    for row in rows:
        row['complete'] = True
    return {
        'schema_version': 1, 'purpose': 'display_only', 'instrument': 'EUR_USD', 'timeframe': 'H4',
        'before_at': before.isoformat(), 'after_at': None, 'retrieved_at': datetime.now(md.UTC).isoformat(),
        'target_count': CONTEXT_CANDLES, 'preceding': rows, 'following': [],
    }


def following_candles(after, now):
    if after >= now: return []
    raw = md._fetch_candles(None, count=CONTEXT_CANDLES + 1, start=after)
    following = [c for c in md._parse_candles(raw, now, include_forming=True) if after <= c.open_time < now][:CONTEXT_CANDLES]
    if not following: return []
    warmup = md._parse_candles(md._fetch_candles(after), after)[-md.WARMUP_COUNT:]
    if len(warmup) < md.WARMUP_COUNT:
        raise md.MarketDataError('Not enough history is available to initialize indicators after this review.', 422)
    rows = md._indicator_rows(warmup + following, len(warmup))
    for row, candle in zip(rows, following):
        row.update(complete=candle.complete, timeline_phase='after_review')
    return rows


def forming_candle(at, now):
    """Current H4 bar containing a live preview time; never rebuild a historical partial bar."""
    if now - at >= md.CANDLE_DURATION:
        return None
    raw = md._fetch_candles(now)
    series = md._parse_candles(raw, now, include_forming=True)
    candidate = next((c for c in series if not c.complete and c.open_time <= at < c.close_time), None)
    if candidate is None:
        return None
    warmup = [c for c in series if c.complete and c.close_time <= candidate.open_time][-md.WARMUP_COUNT:]
    if len(warmup) < md.WARMUP_COUNT:
        raise md.MarketDataError('Not enough history is available for the forming candle indicators.', 422)
    row = md._indicator_rows(warmup + [candidate], len(warmup))[0]
    row.update(complete=False, timeline_phase='forming', as_of=now.isoformat())
    return row


def build_context(before, after=None, now=None, *, forming_at=None):
    now = now or datetime.now(md.UTC)
    if before.year < 2000 or before > now or (after and (after < before or after > now)):
        raise md.MarketDataError('Choose chart boundaries from 2000 through the present, in time order.', 422)
    if forming_at and (after or forming_at < before or forming_at > now):
        raise md.MarketDataError('Live forming context must follow the chart start and cannot be combined with later review context.', 422)
    before = before.astimezone(md.UTC)
    after = after.astimezone(md.UTC) if after else None
    forming_at = forming_at.astimezone(md.UTC) if forming_at else None
    return {
        'schema_version': 1, 'purpose': 'display_only', 'instrument': 'EUR_USD', 'timeframe': 'H4',
        'before_at': before.isoformat(), 'after_at': after.isoformat() if after else None,
        'retrieved_at': now.isoformat(), 'target_count': CONTEXT_CANDLES,
        'preceding': preceding_candles(before), 'following': following_candles(after, now) if after else [],
        'forming_at': forming_at.isoformat() if forming_at else None,
        'forming_candle': forming_candle(forming_at, now) if forming_at else None,
    }


@router.get('/chart-context')
def read_context(before_at: AwareDatetime, after_at: AwareDatetime | None = None,
                 forming_at: AwareDatetime | None = None):
    try:
        return build_context(before_at, after_at, forming_at=forming_at)
    except md.MarketDataError as exc:
        raise HTTPException(exc.status_code, str(exc)) from None
