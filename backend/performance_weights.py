"""Read saved v1 assessment details without replaying an assessment or its rules."""
from datetime import datetime
from math import fsum

from conditional_overrides import CAP


# A zero allocation means that window was empty. These are the archived v1
# allocations, including redistribution within the 55-point strategy component.
WINDOWS = {
    "trade": (("latest", "earlier_trade"), ((30, 25), (55, 0))),
    "setup": (("latest", "earlier_custom", "before_custom"),
              ((20, 25, 10), (36.67, 0, 18.33), (24.44, 30.56, 0), (55, 0, 0))),
}
FIXED = {"structure": 15, "persistence": 5, "zones": 15, "daily": 7, "weekly": 3}


def _number(value, bound=100):
    return type(value) in (int, float) and abs(value) <= bound


def _stamp(value):
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("Missing evidence timezone")
    return parsed


def project_weights(weights, source):
    """Keep the overview usable if a saved breakdown is incomplete or inconsistent."""
    try:
        through = _stamp(weights["through"])
        maximum = weights["max_points"]
        parts, coverage = weights["components"], weights["coverage"]
        windows, allocations = WINDOWS[source]
        if (not isinstance(parts, list) or not _number(coverage) or maximum not in (4, 5)
                or [p["key"] for p in parts] != [*windows, *FIXED]
                or tuple(p["weight"] for p in parts[:len(windows)]) not in allocations):
            return None
        projected = []
        upper = through
        for part in parts:
            key, weight, points = part["key"], part["weight"], part["points"]
            if (not _number(weight) or (points is not None and
                    (not _number(points, weight) or round(points, 2) != points))):
                return None
            if key in FIXED:
                if weight != FIXED[key]:
                    return None
            else:
                count = part["candle_count"]
                if type(count) is not int or count < 0 or (count == 0) != (weight == 0):
                    return None
                if count:
                    start, end = _stamp(part["start"]), _stamp(part["end"])
                    if not start < end <= upper or points is not None and not _number(part["net_score"], maximum):
                        return None
                    if key == "latest" and (count != 1 or end != through or points is None):
                        return None
                    upper = start
                elif points is not None:
                    return None
            projected.append({"key": key, "weight": weight, "points": points})
        available = [p for p in projected if p["points"] is not None]
        if (round(fsum(p["weight"] for p in available), 2) != coverage
                or round(fsum(p["points"] for p in available), 2) != weights["score"]):
            return None
        return {"version": weights["version"], "coverage": coverage, "components": projected}
    except (KeyError, ValueError, TypeError, OverflowError):
        return None


def project_override(rules, triggers, through):
    """The verdict and allowed trigger IDs have already been checked in _decisions."""
    severity = "cap" if CAP.intersection(triggers) else "step" if triggers else "none"
    if (not isinstance(rules["triggers"], list) or len(rules["triggers"]) != len(triggers)
            or rules.get("severity") != severity):
        return None
    try:
        end = _stamp(through)
        recent, zones = rules["recent"], rules["critical_zones"]
        if (not isinstance(recent, list) or len(recent) > 3 or not isinstance(zones, list)
                or any(not _number(c["net_score"], 5) for c in recent)
                or ("critical_zone" in triggers) != any(z["status"] == "broken" for z in zones)
                or any(z["status"] == "broken" and not z["broken_at"] for z in zones)
                or any(_stamp(z[k]) > end for z in zones for k in ("broken_at", "reclaimed_at") if z[k])):
            return None
        # Verify the saved event references without re-evaluating trading thresholds.
        closes = [_stamp(c["close_time"]) for c in recent]
        choch = rules.get("opposing_choch_at")
        if (not closes or closes[-1] != end or closes != sorted(set(closes))
                or "two_closes" in triggers and len(closes) < 2
                or "three_closes" in triggers and len(closes) < 3
                or "opposing_choch" in triggers and not choch
                or choch is not None and _stamp(choch) not in closes[-2:]):
            return None
        return {"version": rules["version"], "severity": rules["severity"], "triggers": list(rules["triggers"])}
    except (KeyError, ValueError, TypeError, OverflowError):
        return None
