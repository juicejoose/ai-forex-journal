"""Unscored evidence derived exclusively from the saved EUR/USD midpoint H4 series."""
from datetime import datetime, timedelta
from math import fsum, isclose, isfinite

from market import hours
from market.data import CANDLE_DURATION, NY, UTC, session_bounds
from market.structure import swing_structure

VERSION = "review_context_v2"
PIP = 0.0001
ATR_PERIOD = 14
BASELINE = 20
RANGE_BARS = 6
RANGE_MULTIPLE = 2


def _bars(rows, through):
    """Walk back from the saved close. A missing trading bar breaks H4 continuity."""
    by_close = {}
    for row in reversed(rows):
        opened = datetime.fromisoformat(row["open_time"])
        closed = datetime.fromisoformat(row["close_time"])
        if closed > through or row.get("complete") is False:
            continue
        day = hours.label_at(opened)
        if not hours.is_session(day) or closed - opened != CANDLE_DURATION:
            continue
        start, _ = session_bounds(day)
        if (opened - start) % CANDLE_DURATION:
            continue
        high, low = row["high"], row["low"]
        if (not all(isfinite(row[k]) and low <= row[k] <= high for k in ("open", "high", "low", "close"))
                or low <= 0 or closed in by_close):
            by_close[closed] = None
        else:
            by_close[closed] = row
        if len(by_close) == 300:
            break
    series = []
    while row := by_close.get(through):
        series.append(row)
        through = hours.previous_close(datetime.fromisoformat(row["open_time"]))
    return list(reversed(series)), by_close


def _atr_values(rows):
    ranges = [max(bar["high"], prev["close"]) - min(bar["low"], prev["close"])
              for prev, bar in zip(rows, rows[1:])]
    if len(ranges) < ATR_PERIOD:
        return []
    # Wilder seed uses 14 true ranges, each with a known previous close.
    values = [fsum(ranges[:ATR_PERIOD]) / ATR_PERIOD]
    for value in ranges[ATR_PERIOD:]:
        values.append((values[-1] * (ATR_PERIOD - 1) + value) / ATR_PERIOD)
    return values


def _volatility(rows, values):
    if not values:
        return None
    prior = fsum(values[-BASELINE-1:-1]) / BASELINE if len(values) > BASELINE else None
    return {"bars": len(rows), "atr_pips": round(values[-1] / PIP, 3),
            "prior_mean_pips": round(prior / PIP, 3) if prior is not None else None,
            "ratio": round(values[-1] / prior, 3) if prior else None}


def _periods(by_close, through, weekly):
    # Each day ends at 17:00 New York. Never substitute a partial or older period.
    local = through.astimezone(NY)
    day = local.date()
    if local.hour < 17 or not hours.is_session(day):
        day = hours.previous_session(day)
    if weekly:
        friday = day + timedelta(days=4 - day.weekday())
        # A Friday holiday makes the prior trading session the week's last.
        if hours.previous_session(friday + hours.DAY) > day:
            friday -= timedelta(days=7)
        day = friday
    periods = []
    for _ in range(3):
        first = hours.next_session(day - timedelta(days=4)) if weekly else day
        last = hours.previous_session(day + hours.DAY) if weekly else day
        start, end = session_bounds(first)[0], session_bounds(last)[1]
        bars = [by_close.get(at + CANDLE_DURATION) for at in hours.scheduled_bars(start, end)]
        if not all(bars):
            break
        periods.append({"start": start.isoformat(), "end": end.isoformat(), "open": bars[0]["open"],
                        "high": max(b["high"] for b in bars), "low": min(b["low"] for b in bars),
                        "close": bars[-1]["close"]})
        day = day - timedelta(days=7) if weekly else hours.previous_session(day)
    periods.reverse()
    direction = None
    if len(periods) == 3:
        a, b, c = [p["close"] for p in periods]
        direction = "rising" if a < b < c else "falling" if a > b > c else "mixed"
    return {"periods": periods, "direction": direction}


def _range_check(rows, values):
    # The baseline ends immediately before the six bars. The move being
    # measured cannot expand its own threshold. Round only for display.
    if len(values) <= RANGE_BARS:
        return None
    prior = values[-RANGE_BARS - 1]
    if prior <= 0:
        return None
    window = rows[-RANGE_BARS:]
    high = max(row["high"] for row in window)
    low = min(row["low"] for row in window)
    width, limit = high - low, RANGE_MULTIPLE * prior
    return {"start": window[0]["open_time"], "end": window[-1]["close_time"],
            "baseline_end": rows[-RANGE_BARS - 1]["close_time"], "bars": RANGE_BARS,
            "high": high, "low": low, "range_pips": round(width / PIP, 3),
            "prior_atr_pips": round(prior / PIP, 3), "limit_pips": round(limit / PIP, 3),
            "possible_range": width <= limit or isclose(width, limit, rel_tol=0, abs_tol=1e-12)}


def market_context(snapshot, news):
    cutoff = datetime.fromisoformat(snapshot["cutoff_at"]).astimezone(UTC)
    through = min(cutoff, datetime.fromisoformat(snapshot["data_through"]).astimezone(UTC))
    series, by_close = _bars(snapshot["source_candles"], through)
    values = _atr_values(series)
    structure = swing_structure(series)
    structure["range_check"] = _range_check(series, values)
    return {"version": VERSION, "through": through.isoformat(),
            "structure": structure, "volatility": _volatility(series, values),
            "daily": _periods(by_close, through, False), "weekly": _periods(by_close, through, True),
            "news": news}
