"""Read-only, request-local H4 prices for saved assessment outcomes."""
from datetime import datetime, timedelta

from market import data as md, hours
from market.assessment_outcomes import assessment_outcome, outcome_openings


def _prices(first, last):
    # Bound the response by elapsed H4 slots, allowing a partial slot across DST.
    raw = md._fetch_candles(None, start=first, count=(last - first) // hours.H4 + 2)
    return {c.open_time: {"open_time": c.open_time.isoformat(), "close_time": c.close_time.isoformat(),
                          "high": c.high, "low": c.low, "close": c.close, "complete": True}
            for c in md._parse_candles(raw, last + hours.H4) if c.open_time >= first}


def _batches(windows):
    # Keep each review together so failure of one request cannot leave half a window.
    batch = []
    for openings, item in sorted(windows, key=lambda pair: pair[0][0]):
        if batch and openings[-1] - first > timedelta(days=120):
            yield first, last, batch
            batch = []
        if not batch:
            first = openings[0]
        # Fixed-length scheduled windows end in the same order in which they start.
        last = openings[-1]
        batch.append((openings, item))
    if batch:
        yield first, last, batch


def _measure(item, now, rows):
    try:
        return assessment_outcome(item["side"], item["cutoff_at"], item["reference"],
                                  {"retrieved_at": now.isoformat(), "following": rows})
    except (KeyError, TypeError, ValueError, OverflowError):
        # One incompatible legacy reference must not discard other assessments.
        return None


def price_outcomes(items, now):
    """Map each review ID to its ordinary outcome, or None when unavailable."""
    results, windows = {}, []
    for item in items:
        identifier = item["review_id"]
        results[identifier] = None
        try:
            cutoff = datetime.fromisoformat(item["cutoff_at"])
            if cutoff.tzinfo is None or cutoff > now:
                continue
            due = [at for at in outcome_openings(cutoff.astimezone(hours.UTC)) if at + hours.H4 <= now]
        except (KeyError, TypeError, ValueError, OverflowError):
            continue
        if due:
            windows.append((due, item))
        else:
            results[identifier] = _measure(item, now, [])

    for first, last, batch in _batches(windows):
        try:
            prices = _prices(first, last)
        except md.MarketDataError:
            continue
        for due, item in batch:
            # Missing scheduled closes reach the shared gap checks unchanged.
            rows = [prices[at] for at in due if at in prices]
            results[item["review_id"]] = _measure(item, now, rows)
    return results
