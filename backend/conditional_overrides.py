"""Non-stacking safeguards on the frozen weighted verdict, never on strategy points."""
from datetime import datetime
from decimal import Decimal
from math import isfinite

from market.zone_history import _next_open, _source_rows

STEP = {"strongly_supported": "supported", "supported": "mixed"}
CAP = {"critical_zone", "three_closes"}


def _recent(rows, maximum):
    """Read only the contiguous, completed tail of the already validated scoring window."""
    tail = []
    for row in reversed(rows[-3:]):
        net = row.get("net_score")
        if (row.get("direction") not in ("bullish", "bearish", "mixed", "neutral")
                or type(net) not in (float, int) or not isfinite(net) or abs(net) > maximum):
            break
        if tail and _next_open(datetime.fromisoformat(row["close_time"])) != datetime.fromisoformat(tail[-1]["open_time"]):
            break
        tail.append(row)
    return list(reversed(tail))


def _critical_zones(snapshot, rows, side):
    """Replay only the captured score window. Warm-up, forming and chart-only prices cannot activate a rule."""
    long = side == "long"
    kind = "support" if long else "resistance"
    critical = [z for z in snapshot.get("zones", []) if z.get("critical") and z["kind"] == kind]
    if not critical:
        return []
    source = (c for c in snapshot["source_candles"] if c.get("complete") is not False)
    bars = _source_rows(source, datetime.fromisoformat(snapshot["data_through"]))
    prices = {c["closed"]: c for c in bars}
    trade = snapshot.get("trade")
    results = []
    for zone in critical:
        lower, upper = Decimal(str(zone["lower"])), Decimal(str(zone["upper"]))
        start = max((datetime.fromisoformat(zone[key]) for key in ("origin_at", "observed_at")
                     if zone.get(key)), default=None)
        state = {"id": zone["id"], "lower": zone["lower"], "upper": zone["upper"],
                 "status": "pending", "broken_at": None, "reclaimed_at": None}
        for index, row in enumerate(rows):
            stamp = row["close_time"]
            closed = datetime.fromisoformat(stamp)
            if start and closed <= start:
                continue
            if closed not in prices:
                raise ValueError("Missing completed H4 close for critical zone")
            bar = prices[closed]
            price = bar["close"]
            beyond = price < lower if long else price > upper
            # An already-broken level at entry / the start of the window needs
            # a return to the zone before another adverse close can break it.
            if state["status"] == "pending":
                initial = bar["open"]
                if index == 0 and trade and trade.get("entry_price") and (
                        start is None or start <= datetime.fromisoformat(trade["entry_at"])):
                    initial = Decimal(str(trade["entry_price"]))
                already_beyond = initial < lower if long else initial > upper
                state["status"] = "outside_at_start" if already_beyond else "intact"
            if state["status"] == "outside_at_start":
                if not beyond:
                    state["status"] = "intact"
                continue
            if state["status"] == "broken":
                if (price > upper if long else price < lower):
                    state.update(status="reclaimed", reclaimed_at=stamp, reclaim_close=str(price))
            elif beyond:
                state.update(status="broken", broken_at=stamp, break_close=str(price), reclaimed_at=None)
                state.pop("reclaim_close", None)
        results.append(state)
    return results


def evaluate(snapshot, weighting, *, setup_rows=None):
    """Call after assessment_weighting has checked order, completion, entry and cutoff."""
    side = weighting["side"]
    rows = snapshot["full_trade"]["candles"] if snapshot.get("trade") else setup_rows
    recent = _recent(rows, weighting["max_points"])
    adverse = [r["net_score"] * (-1 if side == "long" else 1) for r in recent]
    times = {datetime.fromisoformat(row["close_time"]) for row in recent[-2:]}
    structure = snapshot["market_context"]["structure"]
    choch = next((b["break_close"] for b in reversed(structure.get("breaks", []))
                  if b["kind"] == "choch" and b["direction"] == ("down" if side == "long" else "up")
                  and datetime.fromisoformat(b["break_close"]) in times), None)
    zones = _critical_zones(snapshot, rows, side)
    triggers = []
    if choch and adverse[-1] > 0:
        triggers.append("opposing_choch")
    if len(adverse) >= 2 and min(adverse[-2:]) >= 2:
        triggers.append("two_closes")
    if len(adverse) == 3 and min(adverse) > 0 and sum(adverse) >= 9:
        triggers.append("three_closes")
    if any(z["status"] == "broken" for z in zones):
        triggers.append("critical_zone")

    baseline = weighting["verdict"]
    severity = "cap" if CAP.intersection(triggers) else "step" if triggers else "none"
    final = baseline
    if baseline in STEP and triggers:
        final = "mixed" if severity == "cap" else STEP[baseline]
    return {"version": 1, "final_verdict": final, "one_step": STEP.get(baseline),
            "severity": severity, "triggers": triggers, "critical_zones": zones,
            "opposing_choch_at": choch, "recent": [
                {"close_time": r["close_time"], "net_score": r["net_score"]} for r in recent]}
