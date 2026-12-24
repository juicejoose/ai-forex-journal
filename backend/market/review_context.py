"""Unscored evidence derived exclusively from the saved EUR/USD midpoint H4 series."""
from datetime import datetime, timedelta
from math import fsum, isfinite

from market.data import CANDLE_DURATION, NY, UTC, session_bounds

VERSION = "review_context_v1"
PIP = 0.0001
ATR_PERIOD = 14
BASELINE = 20
STRUCTURE_WINDOW = 60


def _previous_day(day):
    day -= timedelta(days=1)
    while day.weekday() >= 5:
        day -= timedelta(days=1)
    return day


def _bars(rows, through):
    """Walk back from the saved close. A missing trading bar breaks H4 continuity."""
    by_close = {}
    for row in reversed(rows):
        opened = datetime.fromisoformat(row["open_time"])
        closed = datetime.fromisoformat(row["close_time"])
        if closed > through or row.get("complete") is False:
            continue
        local = opened.astimezone(NY)
        day = local.date() + timedelta(days=int(local.hour >= 17))
        if day.weekday() >= 5 or closed - opened != CANDLE_DURATION:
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
        through = datetime.fromisoformat(row["open_time"])
        local = through.astimezone(NY)
        if local.weekday() == 6 and local.hour == 17:
            through = session_bounds(_previous_day(local.date()))[1]
    return list(reversed(series)), by_close


def _structure(rows):
    bars = rows[-STRUCTURE_WINDOW:]
    highs, lows = [], []
    for i in range(2, len(bars) - 2):
        center = bars[i]
        neighbors = bars[i-2:i] + bars[i+1:i+3]
        def swing(key):
            return {"price": center[key], "candle_close": center["close_time"],
                    "confirmed_at": bars[i+2]["close_time"]}
        if all(center["high"] > other["high"] for other in neighbors):
            highs.append(swing("high"))
        if all(center["low"] < other["low"] for other in neighbors):
            lows.append(swing("low"))
    result = {"bars": len(bars), "highs": highs[-2:], "lows": lows[-2:], "direction": None}
    if len(highs) < 2 or len(lows) < 2:
        return result
    high_change = highs[-1]["price"] - highs[-2]["price"]
    low_change = lows[-1]["price"] - lows[-2]["price"]
    result["direction"] = ("rising" if high_change > 0 and low_change > 0 else
                           "falling" if high_change < 0 and low_change < 0 else "mixed")
    return result


def _volatility(rows):
    ranges = [max(bar["high"], prev["close"]) - min(bar["low"], prev["close"])
              for prev, bar in zip(rows, rows[1:])]
    if len(ranges) < ATR_PERIOD:
        return None
    # Wilder seed uses 14 true ranges, each with a known previous close.
    values = [fsum(ranges[:ATR_PERIOD]) / ATR_PERIOD]
    for value in ranges[ATR_PERIOD:]:
        values.append((values[-1] * (ATR_PERIOD - 1) + value) / ATR_PERIOD)
    prior = fsum(values[-BASELINE-1:-1]) / BASELINE if len(values) > BASELINE else None
    return {"bars": len(rows), "atr_pips": round(values[-1] / PIP, 3),
            "prior_mean_pips": round(prior / PIP, 3) if prior is not None else None,
            "ratio": round(values[-1] / prior, 3) if prior else None}


def _periods(by_close, through, weekly):
    # Each day ends at 17:00 New York. Never substitute a partial or older period.
    local = through.astimezone(NY)
    day = local.date()
    if local.hour < 17 or day.weekday() >= 5:
        day = _previous_day(day)
    if weekly:
        day -= timedelta(days=(day.weekday() - 4) % 7)
    periods = []
    for _ in range(3):
        start = session_bounds(day - timedelta(days=4 if weekly else 0))[0]
        end = session_bounds(day)[1]
        bars = [by_close.get(start + i * CANDLE_DURATION) for i in range(1, 31 if weekly else 7)]
        if not all(bars):
            break
        periods.append({"start": start.isoformat(), "end": end.isoformat(), "open": bars[0]["open"],
                        "high": max(b["high"] for b in bars), "low": min(b["low"] for b in bars),
                        "close": bars[-1]["close"]})
        day = day - timedelta(days=7) if weekly else _previous_day(day)
    periods.reverse()
    direction = None
    if len(periods) == 3:
        a, b, c = [p["close"] for p in periods]
        direction = "rising" if a < b < c else "falling" if a > b > c else "mixed"
    return {"periods": periods, "direction": direction}


def market_context(snapshot, news):
    cutoff = datetime.fromisoformat(snapshot["cutoff_at"]).astimezone(UTC)
    through = min(cutoff, datetime.fromisoformat(snapshot["data_through"]).astimezone(UTC))
    series, by_close = _bars(snapshot["source_candles"], through)
    return {"version": VERSION, "through": through.isoformat(),
            "structure": _structure(series), "volatility": _volatility(series),
            "daily": _periods(by_close, through, False), "weekly": _periods(by_close, through, True),
            "news": news}
