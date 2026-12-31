"""Replay support/resistance roles independently of scored zone-pattern events."""
from decimal import Decimal

from market.data import CANDLE_DURATION
from market.zone_history import _first_open_at_or_after, _next_open, _position, _reference, _source_rows, _stamp
from market.zone_patterns import RETEST_WINDOW

VERSION = "zone_roles_v1"
ROLE_ON_SIDE = {"above": "support", "below": "resistance"}


def analyze_zone_roles(zone, source, cutoff):
    """One close proposes a role. Only a later test from that side can establish it."""
    original = zone["kind"]
    result = {
        "version": VERSION, "original_role": original, "initial_state": "unknown",
        "state": "unknown", "role": None, "since": None, "bars_since_break": None,
        "status": "not_requested", "events": [], "coverage_start": None, "coverage_end": None,
    }
    if not zone.get("origin_at"):
        return result
    origin = _stamp(zone["origin_at"])
    completed = (c for c in source if c.get("complete") is not False)
    rows = [row for row in _source_rows(completed, cutoff) if row["opened"] >= origin]
    if not rows:
        result["status"] = "no_completed_candles"
        return result

    first = rows[0]["opened"]
    missing_start = first > _first_open_at_or_after(origin)
    result.update(coverage_start=first.isoformat(), coverage_end=rows[-1]["closed"].isoformat(),
                  status="partial_history" if missing_start else "covered")
    if not missing_start:
        result.update(initial_state="original", state="original", role=original, since=first.isoformat())

    def record(kind, row, bars=None):
        events = result["events"]
        events.append({"id": f"{zone['id']}-R{len(events)+1}", "kind": kind,
                       "role": result["role"], "state": result["state"], "bars_since_break": bars,
                       **_reference(row), "low": float(row["low"]), "high": float(row["high"])})

    lower, upper = Decimal(zone["lower"]), Decimal(zone["upper"])
    active = result["role"]
    previous = rows[0]
    for row in rows[1:]:
        prior_side = _position(previous["close"], lower, upper)
        adjacent = _next_open(previous["closed"]) == row["opened"]
        previous = row
        if not adjacent:
            # A missing candle could have reclaimed or tested the zone. Never bridge it.
            active = None
            result.update(status="partial_history", state="unknown", role=None, since=None, bars_since_break=None)
            record("gap", row)
            continue

        side = _position(row["close"], lower, upper)
        target = ROLE_ON_SIDE.get(side)
        touches = row["low"] <= upper and row["high"] >= lower
        tested = touches and target is not None and prior_side == side
        stamp = row["closed"].isoformat()

        if result["state"] == "potential":
            bars = result["bars_since_break"] + 1
            result["bars_since_break"] = bars
            if target and target != result["role"]:
                # A close across the far edge restores the role that was challenged.
                result.update(state="reclaimed", role=active, since=stamp, bars_since_break=None)
                record("reclaim", row, bars)
            elif tested:
                active = target
                result.update(state="confirmed", since=stamp, bars_since_break=None)
                record("held_retest" if bars <= RETEST_WINDOW else "late_retest", row, bars)
            continue

        # After a gap, require a fresh, observed crossing from the opposite side.
        if target and target != active and prior_side != side:
            if active is None:
                active = ROLE_ON_SIDE.get(prior_side)
                if active is None:
                    continue
            result.update(state="potential", role=target, since=stamp, bars_since_break=0)
            record("break", row, 0)
        elif tested and active == target and active != original:
            record("rejection", row)

    if _next_open(rows[-1]["closed"]) + CANDLE_DURATION <= cutoff:
        result.update(status="partial_history", state="unknown", role=None, since=None, bars_since_break=None)
    return result


def role_summary(roles, boundary=None, prior=None):
    """Keep the complete event stream in the snapshot, bound the AI input."""
    events = roles["events"]
    summary = {**{key: value for key, value in roles.items() if key != "events"},
               "event_count": len(events), "recent_events": events[-5:]}
    if boundary is not None:
        # Resolve from the frozen chronology, including an event exactly at entry.
        state = {"state": "unknown", "role": None, "since": None}
        if prior and prior["coverage_end"] and _next_open(_stamp(prior["coverage_end"])) + CANDLE_DURATION > boundary:
            if roles["initial_state"] == "original":
                state.update(state="original", role=roles["original_role"], since=roles["coverage_start"])
            change = next((event for event in reversed(events)
                           if event["kind"] != "rejection" and _stamp(event["close_time"]) <= boundary), None)
            if change:
                state.update(state=change["state"], role=change["role"],
                             since=change["close_time"] if change["role"] else None)
        summary["at_boundary"] = state
    return summary
