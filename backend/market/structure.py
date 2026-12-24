"""Classify confirmed H4 swings and breaks in time order, within the saved review window."""
from operator import gt, lt

WINDOW = 60
NEIGHBORS = 2
RECENT_BREAKS = 3


def _comparison(previous, current):
    if current == previous:
        return "equal"
    return "higher" if current > previous else "lower"


def _direction(highs, lows):
    if len(highs) < 2 or len(lows) < 2:
        return None
    high, low = highs[-1]["comparison"], lows[-1]["comparison"]
    if high == low == "higher":
        return "rising"
    if high == low == "lower":
        return "falling"
    return "mixed"


def _persistence(highs, lows, direction):
    """Count consecutive matching high-to-high and low-to-low moves independently."""
    if direction not in ("rising", "falling"):
        return None
    expected = "higher" if direction == "rising" else "lower"

    def steps(swings):
        count = 0
        for swing in reversed(swings):
            if swing["comparison"] != expected:
                break
            count += 1
        return count

    high_steps, low_steps = steps(highs), steps(lows)
    pairs = min(high_steps, low_steps)
    strength = "emerging" if pairs == 1 else "established" if pairs == 2 else "persistent"
    return {"high_steps": high_steps, "low_steps": low_steps, "strength": strength}


def swing_structure(rows):
    """Only information available before a break can establish the trend it breaks."""
    bars = rows[-WINDOW:]
    highs, lows, events = [], [], []
    armed = {}
    for i, bar in enumerate(bars):
        age = len(bars) - 1 - i
        # Only the latest confirmed high and low are active. Consume each on its
        # first strict closing breach, even if no clear prior trend exists.
        for key, price_direction, aligned in (("high", "up", "rising"), ("low", "down", "falling")):
            level = armed.get(key)
            if not level:
                continue
            beyond = bar["close"] > level["price"] if key == "high" else bar["close"] < level["price"]
            if not beyond:
                continue
            del armed[key]
            prior = _direction(highs, lows)
            if prior in ("rising", "falling"):
                events.append({
                    "kind": "bos" if prior == aligned else "choch", "direction": price_direction,
                    "prior_direction": prior, "level": level["price"], "swing_close": level["candle_close"],
                    "confirmed_at": level["confirmed_at"], "close": bar["close"],
                    "break_close": bar["close_time"], "bars_ago": age,
                })

        if i < NEIGHBORS * 2:
            continue
        pivot = i - NEIGHBORS
        center = bars[pivot]
        others = bars[pivot-NEIGHBORS:pivot] + bars[pivot+1:i+1]
        for key, swings, beyond in (("high", highs, gt), ("low", lows, lt)):
            value = center[key]
            if not all(beyond(value, row[key]) for row in others):
                continue
            point = {
                "price": value, "candle_close": center["close_time"], "confirmed_at": bar["close_time"],
                "confirmed_bars_ago": age,
                "comparison": _comparison(swings[-1]["price"], value) if swings else None,
            }
            swings.append(point)
            armed[key] = point

    direction = _direction(highs, lows)
    return {
        "bars": len(bars), "direction": direction, "highs": highs[-2:], "lows": lows[-2:],
        "persistence": _persistence(highs, lows, direction),
        "break_count": len(events), "breaks": events[-RECENT_BREAKS:],
    }
