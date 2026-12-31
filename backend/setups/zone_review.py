"""Compare saved zone reactions around the selected range, without fetching new prices."""
from datetime import datetime

from market.data import MarketDataError
from market.zone_review import zone_review_context


def assessment_zones(snapshot, range_start):
    zones = [zone for zone in snapshot["zones"] if zone.get("origin_at")
             and zone.get("history") and zone.get("patterns")]
    if not zones:
        return {}

    boundary = datetime.fromisoformat(range_start)
    end = datetime.fromisoformat(snapshot["data_through"])
    cutoff = datetime.fromisoformat(snapshot["cutoff_at"])
    source = snapshot["source_candles"]
    # The full-score seeds and interactive chart can contain different candles.
    # Neither is part of the zone record, even when the chart shows future bars.
    if not boundary < end <= cutoff or any(
        row.get("complete") is False or datetime.fromisoformat(row["close_time"]) > end for row in source
    ):
        raise MarketDataError("The saved zone evidence has incomplete or later candles.", 409)

    reviews = {}
    for zone in zones:
        history, patterns = zone["history"], zone["patterns"]
        roles = zone.get("role_history", {})
        if (any(item.get("coverage_end") and datetime.fromisoformat(item["coverage_end"]) > end
                for item in (history, patterns, roles))
                or any(datetime.fromisoformat(event["close_time"]) > end
                       for item in (patterns, roles) for event in item.get("events", []))):
            raise MarketDataError("The saved zone events extend beyond the setup cutoff.", 409)
        review = zone_review_context(zone, source, boundary, periods=("before_range", "in_range"),
                                     anchor="last_visit_before_range")
        # Reuse the frozen catalog's direction and role, including its handling of invalidations.
        review["latest_match"] = None
        for fact in snapshot["catalog"]["facts"]:
            evidence = fact["evidence"]
            if (evidence.get("pattern_zone_id") == zone["id"] and evidence.get("on_latest_candle")
                    and fact["role"] in ("supports", "conflicts")):
                event = evidence["pattern_event"]
                if datetime.fromisoformat(event["close_time"]) == end:
                    review["latest_match"] = {"event_id": event["id"], "kind": event["kind"],
                                              "direction": event["direction"], "relation": fact["role"],
                                              "fact_id": fact["id"]}
        reviews[zone["id"]] = review
    return reviews
