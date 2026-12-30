"""Project only frozen latest H4 signals and the review's saved weighting components."""
from datetime import datetime, timedelta


FACTOR_POINTS = {"two_closes_ema": (1,), "ema_sma": (1, 2),
                 "rsi_extreme": (0.5, 1), "momentum": (0.5, 1)}
PACES = ("slowing", "steady", "accelerating", "transition", "new_move", "not_directional")
TRENDS = {"structure": 15, "daily": 7, "weekly": 3}
EVENTS = {"retest_held": 15, "rejection": 12, "breakout": 10, "opposed": 0, "no_match": 0}


def _unique(rows, key, name):
    if isinstance(rows, list):
        matches = [row for row in rows if isinstance(row, dict) and row.get(key) == name]
        if len(matches) == 1:
            return matches[0]
    return {}


def _latest(candle, through, sign):
    if (not isinstance(candle, dict) or candle.get("complete", True) is not True
            or candle.get("close_time") != through):
        return {}
    try:
        if datetime.fromisoformat(through) - datetime.fromisoformat(candle["open_time"]) != timedelta(hours=4):
            return {}
    except (KeyError, ValueError, TypeError):
        return {}

    result = {}
    for key, amounts in FACTOR_POINTS.items():
        factor = _unique(candle.get("factors"), "factor_id", key)
        bull, bear = factor.get("bullish_points"), factor.get("bearish_points")
        if type(bull) not in (int, float) or type(bear) not in (int, float):
            continue
        outcome = factor.get("outcome")
        if not ((outcome == "bullish" and bull in amounts and bear == 0)
                or (outcome == "bearish" and bear in amounts and bull == 0)
                or (outcome == "neutral" and bull == bear == 0)):
            continue
        result[key] = sign * (bull - bear)
        change = factor.get("momentum_change")
        if key == "momentum" and isinstance(change, dict) and change.get("pace") in PACES:
            result["pace"] = change["pace"]

    # A partial score with one unavailable factor is not a recorded four-factor net.
    net = candle.get("net_score")
    if (type(net) in (int, float) and candle.get("direction") != "insufficient_data"
            and FACTOR_POINTS.keys() <= result.keys()
            and sign * net == sum(result[k] for k in FACTOR_POINTS)):
        result["net"] = sign * net
    return result


def _weighted(components):
    # Python already oriented the weighted points to the proposed side at assessment time.
    result = {}
    for key, magnitude in TRENDS.items():
        points = _unique(components, "key", key).get("points")
        if type(points) in (int, float) and abs(points) in (0, magnitude):
            result[key] = points
    zone = _unique(components, "key", "zones")
    points, event = zone.get("points"), zone.get("event")
    if type(points) in (int, float) and isinstance(event, str) and EVENTS.get(event) == abs(points):
        result.update(zones=points, event=event)
    return result


def project_factors(snap, weighting):
    """Positive values support the original side. Missing observations have no key."""
    try:
        through = snap["data_through"]
        end, cutoff = datetime.fromisoformat(through), datetime.fromisoformat(snap["cutoff_at"])
        if not end.tzinfo or not cutoff.tzinfo or end > cutoff or snap.get("covers_latest_close", True) is not True:
            return {}
        if "trade" in snap:
            side = snap["trade"]["direction"]
            candle = snap.get("latest")
        else:
            side = snap["entry"]["direction"]
            rows = snap.get("rule_evaluation", {}).get("candles")
            candle = rows[-1] if isinstance(rows, list) and rows else None
        sign = {"long": 1, "short": -1}[side]
    except (TypeError, KeyError, ValueError, AttributeError):
        return {}

    result = _latest(candle, through, sign)
    if (isinstance(weighting, dict) and weighting.get("version") == 1 and not weighting.get("limitation")
            and weighting.get("through") == through and weighting.get("side") == side):
        result.update(_weighted(weighting.get("components")))
    return result
