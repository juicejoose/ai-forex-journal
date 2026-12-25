"""Retrospective display only. Never used to build a snapshot or a model request."""
from datetime import datetime, timedelta
from itertools import islice
from math import isfinite

from market import hours

HORIZONS = (3, 6, 12)


def outcome_openings(cutoff):
    schedule = hours.scheduled_bars(cutoff, cutoff + timedelta(days=14))
    return list(islice(schedule, HORIZONS[-1]))


def directional_pips(side, price, value):
    # Keep half-pipette precision for quote midpoints.
    return round((value - price) * (10000 if side == "long" else -10000), 2)


def assessment_outcome(side, cutoff_at, reference, context):
    """The same frozen benchmark and complete-H4 rules for both types of review."""
    cutoff = datetime.fromisoformat(cutoff_at).astimezone(hours.UTC)
    as_of = datetime.fromisoformat(context["retrieved_at"])
    price = reference["value"]
    lag = (cutoff - datetime.fromisoformat(reference["time"])).total_seconds()
    if (side not in ("long", "short") or reference["basis"] not in ("quote_midpoint", "last_completed_close")
            or not isfinite(price) or price <= 0 or lag < 0 or cutoff > as_of):
        return None

    def pips(value):
        return directional_pips(side, price, value)

    # Index by scheduled opening, never by position in a possibly incomplete feed.
    rows = {datetime.fromisoformat(bar["open_time"]): bar for bar in context["following"]
            if bar["complete"] is True}
    openings = outcome_openings(cutoff)
    missing = None
    best = worst = 0.0
    checkpoints = []
    closes = []
    for index, opened in enumerate(openings, 1):
        end = opened + hours.H4
        row = rows.get(opened)
        if not missing and end <= as_of:
            if row is None or datetime.fromisoformat(row["close_time"]) != end:
                missing = end.isoformat()
            else:
                high, low = pips(row["high"]), pips(row["low"])
                best, worst = max(best, high, low), min(worst, high, low)
                closes.append({"close_time": end.isoformat(), "price": row["close"],
                               "pips": pips(row["close"])})
        if index in HORIZONS:
            status = "gap" if missing else "pending" if end > as_of else "complete"
            checkpoints.append({"bars": index, "status": status, "close_time": end.isoformat(),
                                "favorable_pips": best if status == "complete" else None,
                                "adverse_pips": worst if status == "complete" else None})
    return {"version": 1, "side": side, "cutoff_at": cutoff_at,
            "first_open": openings[0].isoformat(), "reference": reference, "reference_age_seconds": lag,
            "skipped_partial": hours.trading_bar(cutoff) and openings[0] > cutoff,
            "missing_close": missing, "closes": closes, "checkpoints": checkpoints}
