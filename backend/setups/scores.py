"""Four-factor review of the 160 completed H4 bars before a captured session plus its closes."""
from datetime import datetime

from market import chart_context, data as md, strategy_rules as rules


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
