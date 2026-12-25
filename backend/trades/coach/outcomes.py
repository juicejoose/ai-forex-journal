"""Read-only post-review market path, isolated from coach generation and trade scoring."""
from datetime import datetime

from market import data as md, hours
from market.assessment_outcomes import assessment_outcome, directional_pips, outcome_openings
from trades import storage as trades
from trades.coach import storage as reviews


def _following(cutoff, now):
    # Fetch only when a whole candle can have closed. No quote, warmup or indicators.
    openings = outcome_openings(cutoff)
    if openings[0] + hours.H4 > now:
        return []
    raw = md._fetch_candles(None, count=len(openings) + 1, start=openings[0])
    return [{"open_time": c.open_time.isoformat(), "close_time": c.close_time.isoformat(),
             "high": c.high, "low": c.low, "close": c.close, "complete": True}
            for c in md._parse_candles(raw, now) if c.open_time in openings]


def _execution(record, snapshot, cutoff):
    # A later correction to notes or zones does not change a fill. A correction
    # to the entry itself invalidates a comparison against the earlier trade.
    entry, exit_record = record["entry"], record["exit"]
    reviewed = snapshot["trade"]
    compatible = all(entry[k] == reviewed[k] for k in ("direction", "entry_at", "entry_price"))
    exited = datetime.fromisoformat(exit_record["exit_at"]) if exit_record else None
    ref = snapshot["reference_price"]
    comparable = compatible and exited is not None and cutoff < exited
    return {
        "trade_revision": record["revision"], "same_entry": compatible,
        "exit_at": exit_record["exit_at"] if exit_record else None,
        "exit_price": exit_record["exit_price"] if exit_record else None,
        "actual_pips": record["result"]["pips"] if exited else None,
        "review_to_exit_pips": directional_pips(reviewed["direction"], ref["value"],
                                                 float(exit_record["exit_price"])) if comparable else None,
        "reference_before_entry": datetime.fromisoformat(ref["time"]) < datetime.fromisoformat(reviewed["entry_at"]),
    }


def coach_outcome(trade_id, review_id):
    review = reviews.fetch(trade_id, review_id)
    if review["status"] != "completed":
        raise trades.TradeConflict("Choose a completed coach review to inspect its outcome.")
    snapshot = review["snapshot"]
    reference = snapshot.get("reference_price")
    if not reference:
        raise trades.TradeConflict("This earlier review has no saved price reference.")
    cutoff = datetime.fromisoformat(snapshot["cutoff_at"]).astimezone(hours.UTC)
    now = datetime.now(hours.UTC)
    context = {"retrieved_at": now.isoformat(), "following": _following(cutoff, now)}
    outcome = assessment_outcome(snapshot["trade"]["direction"], snapshot["cutoff_at"], reference, context)
    if outcome is None:
        raise trades.TradeConflict("The saved reference or cutoff could not be verified.")
    # The user may have recorded a full exit while market data was loading.
    record = trades.fetch_trade(trade_id)
    return {**context, "trade_id": record["id"], "review_id": review["id"],
            "review_revision": review["trade_revision"], "outcome": outcome,
            "execution": _execution(record, snapshot, cutoff)}
