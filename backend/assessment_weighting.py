"""Frozen, side-relative alignment for setup and open-trade reviews only."""
from datetime import datetime
from math import fsum, isfinite

VERSION = 1
STRATEGY = 55
ZONE_POINTS = {"retest_held": 15, "rejection": 12, "breakout": 10}


def _part(key, weight, points, **details):
    return {"key": key, "weight": round(weight, 2),
            "points": None if points is None else round(points, 2), **details}


def _strategy(snapshot, rows, maximum, sign):
    """Partition the validated full series. A missing score is different from an empty period."""
    trade = snapshot.get("trade")
    if trade:
        periods = [("latest", 30, rows[-1:]), ("earlier_trade", 25, rows[:-1])]
    else:
        n = snapshot["score_windows"]["custom"]["candle_count"]
        if not 1 <= n <= len(rows) or rows[-n]["open_time"] != snapshot["score_windows"]["custom"]["start"]:
            raise ValueError("Custom range does not match the captured scores")
        periods = [("latest", 20, rows[-1:]), ("earlier_custom", 25, rows[-n:-1]),
                   ("before_custom", 10, rows[:-n])]

    through = datetime.fromisoformat(snapshot["data_through"])
    previous = datetime.fromisoformat(trade["entry_at"]) if trade else None
    for row in rows:
        close = datetime.fromisoformat(row["close_time"])
        if row.get("complete") is False or close > through or (previous is not None and close <= previous):
            raise ValueError("Invalid completed H4 score window")
        previous = close
    if rows and previous != through:
        raise ValueError("Last score does not match the review cutoff")

    active = sum(weight for _, weight, period in periods if period)
    for key, base, period in periods:
        weight = base * STRATEGY / active if period else 0
        valid = period and all(
            row.get("direction") in ("bullish", "bearish", "neutral", "mixed") and type(row.get("net_score")) in (int, float)
            and isfinite(row["net_score"]) and abs(row["net_score"]) <= maximum for row in period)
        net = fsum(row["net_score"] for row in period) / len(period) if valid else None
        yield _part(key, weight, sign * weight * net / maximum if valid else None,
                    base_weight=base, candle_count=len(period), net_score=net,
                    start=period[0]["open_time"] if period else None,
                    end=period[-1]["close_time"] if period else None)


def _trend(key, weight, reading, sign):
    direction = reading.get("direction")
    value = {"rising": 1, "falling": -1, "mixed": 0}.get(direction)
    return _part(key, weight, None if value is None else value * sign * weight, direction=direction)


def _structure(structure, sign):
    trend = _trend("structure", 15, structure, sign)
    yield trend
    # Direction becomes known on the later confirmation of the two swing pairs.
    strength = (structure.get("persistence") or {}).get("strength")
    age = None
    bonus = 0 if trend["points"] == 0 else None
    if trend["points"] and strength in ("emerging", "established", "persistent"):
        age = min(structure[key][-1]["confirmed_bars_ago"] for key in ("highs", "lows"))
        size = {"emerging": 0, "established": 2.5, "persistent": 5}[strength]
        bonus = trend["points"] / 15 * size if age < 6 else 0
    yield _part("persistence", 5, bonus, strength=strength, confirmed_bars_ago=age)


def _zones(snapshot):
    # Both catalogs already restrict directional rule matches to the latest eligible close.
    matches = []
    for fact in snapshot["catalog"]["facts"]:
        event = fact["evidence"].get("pattern_event")
        if (event and event["close_time"] == snapshot["data_through"] and event["kind"] in ZONE_POINTS
                and fact["role"] in ("supports", "conflicts")):
            points = ZONE_POINTS[event["kind"]] * (1 if fact["role"] == "supports" else -1)
            matches.append((points, event["kind"], fact["id"]))
    if matches:
        best = max(abs(p) for p, _, _ in matches)
        top = [(p, kind, fid) for p, kind, fid in matches if abs(p) == best]
        tied = len({p for p, _, _ in top}) > 1
        return _part("zones", 15, 0 if tied else top[0][0], event="opposed" if tied else top[0][1],
                     fact_ids=[fid for _, _, fid in top])
    # A check with no rule match is neutral. A zone with no usable history is unknown.
    available = any(zone.get("patterns", {}).get("status") == "covered" for zone in snapshot.get("zones", []))
    return _part("zones", 15, 0 if available else None, event="no_match" if available else None)


def _verdict(score, components):
    if score is None:
        return "insufficient_evidence"
    if abs(score) >= 25:
        return ("strongly_" if abs(score) >= 60 else "") + ("supported" if score > 0 else "contradicted")
    points = [c["points"] for c in components if c["points"] is not None]
    opposing = (any(p > 0 for p in points) and any(p < 0 for p in points))
    return "mixed" if opposing or any(c.get("event") == "opposed" for c in components) else "neutral"


def calculate(snapshot, limitation, *, setup_rows=None):
    """Use only already-captured evidence. Optional gaps reduce coverage, never inflate other weights."""
    trade = snapshot.get("trade")
    side = (trade or snapshot["entry"])["direction"]
    sign = 1 if side == "long" else -1
    rules = snapshot["rule_set"] if trade else snapshot["rule_evaluation"]["rule_set"]
    maximum = rules["max_points"]
    rows = snapshot["full_trade"]["candles"] if trade else setup_rows
    market = snapshot["market_context"]
    through = datetime.fromisoformat(snapshot["data_through"])
    if (through > datetime.fromisoformat(snapshot["cutoff_at"])
            or through != datetime.fromisoformat(market["through"])):
        raise ValueError("Review evidence is outside the cutoff")
    components = list(_strategy(snapshot, rows, maximum, sign))
    if components[0]["points"] is None:
        limitation = limitation or "latest_strategy_unavailable"
    if not limitation:
        components.extend(_structure(market["structure"], sign))
        components.append(_zones(snapshot))
        components.extend(_trend(key, weight, market[key], sign) for key, weight in (("daily", 7), ("weekly", 3)))
    available = [c for c in components if c["points"] is not None]
    score = None if limitation else round(fsum(c["points"] for c in available), 2)
    return {"version": VERSION, "side": side, "max_points": maximum, "through": snapshot["data_through"],
            "score": score, "verdict": _verdict(score, components), "limitation": limitation,
            "coverage": 0 if limitation else round(fsum(c["weight"] for c in available), 2),
            "components": [] if limitation else components}
