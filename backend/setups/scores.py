"""Four-factor review of the 160 completed H4 bars before a captured session plus its closes."""
from datetime import datetime
import hashlib
import json

from market import chart_context, data as md, strategy_rules as rules


def range_scores(candles):
    """Every eligible origin through the same captured close, using frozen H4 points."""
    results = {}
    bull = bear = 0
    complete = True
    for count, row in enumerate(reversed(candles), 1):
        complete = complete and row["direction"] != "insufficient_data"
        if complete:
            bull += row["bullish_points"]
            bear += row["bearish_points"]
        results[row["open_time"]] = {
            "candle_count": count, "complete": complete,
            "bullish_points": bull / count if complete else None,
            "bearish_points": bear / count if complete else None,
            "net_score": (bull - bear) / count if complete else None,
            "direction": rules.point_direction(bull, bear) if complete else "insufficient_data",
        }
    return results


def calculate(snapshot):
    evaluation = snapshot["rule_evaluation"]
    saved = evaluation["rule_set"]
    if saved.get("id") not in rules.SUPPORTED_RULE_SET_IDS:
        raise md.MarketDataError("The saved four-factor strategy is unavailable.", 409)
    definition = rules.rule_set_definition(saved["id"])
    if any(saved.get(key) != definition.get(key) for key in ("version", "revision", "factors", "max_points")):
        raise md.MarketDataError("This saved strategy revision cannot be reconstructed.", 409)

    session = evaluation["candles"]
    prices = snapshot["market_data"]["candles"]
    cutoff = datetime.fromisoformat(snapshot["cutoff_at"])
    if (not 1 <= len(session) <= 6 or len(prices) != len(session)
            or session[-1]["close_time"] != snapshot["data_through"]):
        raise md.MarketDataError("Incomplete saved session evidence.", 409)
    previous_close = None
    for row, bar in zip(session, prices):
        opened, closed = datetime.fromisoformat(row["open_time"]), datetime.fromisoformat(row["close_time"])
        if (row["open_time"] != bar["open_time"] or row["close_time"] != bar["close_time"]
                or bar.get("complete") is False or closed > cutoff or closed - opened != md.CANDLE_DURATION
                or previous_close is not None and opened != previous_close
                or len(row["factors"]) != len(definition["factors"])):
            raise md.MarketDataError("The saved session and its scores do not match.", 409)
        previous_close = closed

    # The two previous readings seed the trend and slowdown tests on the first scored bar.
    history = chart_context.setup_indicator_history(snapshot, lookback=2)
    if len(history) != chart_context.CONTEXT_CANDLES + 2:
        raise md.MarketDataError("The full score requires 160 earlier completed H4 candles.", 409)
    preceding = history[2:]
    catalog = {f"C{i}": row for i, row in enumerate(preceding, 1)}
    earlier = rules.score_candles(preceding, history[0], history[1], definition, catalog)

    # Keep the original captured session factors and points, including the latest H4.
    for i, row in enumerate(earlier, 1):
        row["candle_id"] = f"H{i}"
    rows = earlier + session
    summary = rules._session_average(rows, definition["max_points"])
    summary["method"] = "full_setup_average"
    fields = ("open_time", "close_time", "bullish_points", "bearish_points", "net_score", "direction")
    return {
        "summary": summary,
        "history_count": len(earlier),
        "candles": [{key: row[key] for key in fields} for row in rows],
    }, preceding


def reconstruction_key(full_score):
    """Detect revised indicator history between opening and assessing a legacy setup."""
    raw = json.dumps(full_score["candles"], sort_keys=True, allow_nan=False)
    return hashlib.sha256(raw.encode()).hexdigest()


def assessment_context(snapshot, start, key=None):
    """Freeze only server-derived summaries. The browser selects an opening time."""
    full = snapshot.get("full_setup_score")
    session = snapshot["rule_evaluation"]["candles"]
    if key:
        if full:
            raise md.MarketDataError("This setup already has frozen history.", 422)
        full, _ = calculate(snapshot)
        if reconstruction_key(full) != key:
            raise md.MarketDataError("The reconstructed scores changed. Reopen the setup before assessing it.", 409)

    candles = full["candles"] if full else session
    end = datetime.fromisoformat(snapshot["data_through"])
    if (not candles or not session or end > datetime.fromisoformat(snapshot["cutoff_at"])
            or datetime.fromisoformat(candles[-1]["close_time"]) != end
            or len(candles) != (chart_context.CONTEXT_CANDLES if full else 0) + len(session)):
        raise md.MarketDataError("The saved score window does not match the setup cutoff.", 409)
    selected = None
    prior = None
    for i, row in enumerate(candles):
        opened = datetime.fromisoformat(row["open_time"])
        closed = datetime.fromisoformat(row["close_time"])
        if (closed - opened != md.CANDLE_DURATION or closed > end or row.get("complete") is False
                or prior is not None and opened < prior):
            raise md.MarketDataError("The saved setup has invalid or incomplete candle times.", 409)
        if start == opened:
            selected = i
        prior = closed
    if start is None:
        selected = len(candles) - 1
    if selected is None:
        raise md.MarketDataError("Choose a completed H4 opening time in the captured setup.", 422)

    averages = range_scores(candles)
    desired = "bullish" if snapshot["entry"]["direction"] == "long" else "bearish"

    def window(index):
        origin = candles[index]["open_time"]
        score = averages[origin]
        direction = score["direction"]
        relation = ("unavailable" if not score["complete"] else
                    "supports" if direction == desired else
                    "conflicts" if direction in ("bullish", "bearish") else direction)
        return {"start": origin, "end": snapshot["data_through"], "relation": relation, **score}

    return {
        "source": "reconstructed" if key else "captured" if full else "session_only",
        "full": window(0) if full else None,
        "custom": window(selected),
        "session": window(-len(session)),
        "latest": window(-1),
    }
