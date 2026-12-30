"""Read-only dashboard data. The original assessment never receives these prices."""
from datetime import date, datetime, timedelta
from math import isfinite
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Response

from conditional_overrides import CAP, STEP
from market import hours
from market.assessment_outcomes import HORIZONS, outcome_openings
from performance_prices import price_outcomes
from performance_records import iter_records
from performance_weights import project_override, project_weights

router = APIRouter(tags=["Assessment performance"])
VERDICTS = {"strongly_supported", "supported", "neutral", "mixed", "contradicted", "strongly_contradicted"}


def _instant(value):
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("Missing assessment timezone")
    return parsed.astimezone(hours.UTC)


def _decisions(item, cutoff, source):
    """Project the recorded verdicts. Never rescore an old observation with new weights."""
    weights = item["weighting"]
    overall = item["overall"]
    official = overall["verdict"]
    if official not in VERDICTS or _instant(item["data_through"]) > cutoff:
        raise ValueError("Invalid verdict or evidence cutoff")
    if weights is None:
        # Before Python weighting, the overall label was the model's interpretation.
        if official not in {"supported", "contradicted", "mixed"} or "second_opinion" in overall:
            raise ValueError("Missing weighting")
        return {"method": "legacy", "verdict": official, "score": None, "baseline": None,
                "advisory": None, "weights": None, "override": None}
    score, baseline = weights["score"], weights["verdict"]
    if (type(weights["version"]) is not int or weights["version"] != 1 or baseline not in VERDICTS
            or weights["side"] != item["side"] or type(score) not in (int, float)
            or _instant(weights["through"]) != _instant(item["data_through"])
            or not isfinite(score) or abs(score) > 100 or weights.get("limitation")):
        raise ValueError("Invalid saved weighting")
    rules = weights.get("overrides")
    advisory = None
    override = None
    if rules is None:
        if official != baseline or "second_opinion" in overall:
            raise ValueError("Missing override record")
    else:
        # The advisory is a single hypothetical step from the same baseline.
        step = STEP.get(baseline)
        triggers = set(rules["triggers"])
        expected = baseline
        if step and triggers:
            expected = "mixed" if CAP.intersection(triggers) else step
        if (type(rules["version"]) is not int or rules["version"] != 1
                or rules["final_verdict"] != official or official != expected
                or rules["one_step"] != step or not triggers <= CAP | {"two_closes", "opposing_choch"}):
            raise ValueError("Inconsistent conditional override")
        override = project_override(rules, triggers, weights["through"])
        opinion = overall.get("second_opinion")
        if step and isinstance(opinion, dict) and type(opinion.get("would_downgrade")) is bool:
            advisory = step if opinion["would_downgrade"] else baseline
    return {"method": "weighted", "verdict": official, "score": score, "baseline": baseline,
            "advisory": advisory, "weights": project_weights(weights, source), "override": override}


def _summary(item, cutoff, now, source="setup"):
    assessed = _instant(item["assessed_at"])
    ref = item["reference"]
    if (not cutoff <= assessed <= now or item["side"] not in ("long", "short")
            or item["mode"] not in ("live", "historical") or _instant(ref["time"]) > cutoff
            or ref["basis"] not in ("last_completed_close", "quote_midpoint")
            or not isfinite(ref["value"]) or ref["value"] <= 0):
        raise ValueError("Invalid reference or timing")
    exit_at = _instant(item["exit_at"]) if item["exit_at"] else None
    if item["mode"] == "historical":
        timing = "historical"
    elif item["revised"]:
        timing = "revised"
    elif exit_at and assessed >= exit_at:
        timing = "already_exited"
    elif assessed > outcome_openings(cutoff)[0]:
        timing = "late"
    else:
        timing = "forward"
    fields = ("review_id", "subject_id", "group_id", "title", "side", "strategy_version")
    return {**{key: item[key] for key in fields}, **_decisions(item, cutoff, source),
            "data_through": item["data_through"], "factors": item.get("factors", {}),
            "reference": {key: ref[key] for key in ("value", "basis", "time")},
            "cutoff_at": cutoff.isoformat(), "assessed_at": assessed.isoformat(),
            "timing": timing, "exit_at": exit_at.isoformat() if exit_at else None}


def _checkpoints(outcome, exit_at):
    if outcome is None:
        return [{"bars": n, "status": "unavailable"} for n in HORIZONS]
    rows = []
    for point in outcome["checkpoints"]:
        closed = _instant(point["close_time"])
        close = outcome["closes"][point["bars"] - 1] if point["status"] == "complete" else None
        rows.append({**point, "pips": close["pips"] if close else None,
                     "after_exit": bool(exit_at and closed > _instant(exit_at))})
    return rows


def build_report(source, start, end, now):
    rows = []
    skipped = {"no_verdict": 0, "insufficient": 0, "invalid": 0}
    for item in iter_records(source):
        try:
            cutoff = _instant(item["cutoff_at"])
            if not start <= cutoff.astimezone(hours.NY).date() <= end:
                continue
            if not item["overall"]:
                skipped["no_verdict"] += 1
            elif item["overall"]["verdict"] == "insufficient_evidence":
                skipped["insufficient"] += 1
            else:
                rows.append(_summary(item, cutoff, now, source))
        except (ValueError, TypeError, KeyError, OverflowError):
            skipped["invalid"] += 1
    # Finish reading SQLite before contacting the market provider. Order by review
    # time, not outcome availability, so a later review cannot replace a losing one.
    rows.sort(key=lambda r: (_instant(r["assessed_at"]), r["review_id"]))
    results = price_outcomes(rows, now)
    for row in rows:
        row["checkpoints"] = _checkpoints(results.get(row["review_id"]), row["exit_at"])
    return {"version": 1, "source": source, "start": start.isoformat(), "end": end.isoformat(),
            "as_of": now.isoformat(), "skipped": skipped, "rows": rows}


@router.get("/assessment-performance")
def dashboard(response: Response, source: Literal["setup", "trade"] = "setup",
              days: int = Query(90, ge=1, le=365), start: date | None = None, end: date | None = None):
    now = datetime.now(hours.UTC)
    today = now.astimezone(hours.NY).date()
    if start is None and end is None:
        start, end = today - timedelta(days=days - 1), today
    if start is None or end is None or start > end or end > today or (end - start).days >= 365:
        raise HTTPException(422, "Select up to 365 calendar days ending on or before today in New York.")
    response.headers["Cache-Control"] = "no-store"
    return build_report(source, start, end, now)
