"""Stream completed assessments in one read transaction, retaining only dashboard fields."""
from decimal import InvalidOperation
from itertools import groupby

import database as db
from performance_factors import project_factors
from setups import storage as setups
from trades import storage as trades
from trades.coach import storage as coach


# Storage conflicts and malformed saved JSON affect one record. Let database errors
# propagate so an unavailable table never looks like an empty performance sample.
BAD_RECORD = (ValueError, TypeError, KeyError, AttributeError, IndexError, InvalidOperation)


def _setup(con, identifier):
    row = con.execute("""SELECT s.id, s.snapshot_json, s.snapshot_hash, s.created_at,
                         v.root_id, v.version FROM setup_snapshots s
                         LEFT JOIN setup_versions v ON v.snapshot_id=s.id WHERE s.id=?""",
                      (identifier,)).fetchone()
    snap = setups._snapshot(row)["snapshot"]
    return snap, row["root_id"] or identifier, (row["version"] or 1) > 1


def _trade(con, identifier):
    # Validate the current entry and exit without loading full strategy analyses.
    record = trades._record(con, identifier, detail=False)
    record["edits"] = list(con.execute(
        "SELECT revision, evidence_hash FROM trade_edits WHERE trade_id=?", (identifier,)))
    return record


def _project(row, subject, is_setup):
    if is_setup:
        snap, group, revised = subject
        review = setups._evaluation(row)
        identifier = review["snapshot_id"]
        entry = snap["entry"]
        rules = (snap.get("rule_evaluation") or {}).get("rule_set")
        weighting = (review["score_context"] or {}).get("weighting")
        exit_at = None
    else:
        review = coach._read(row, subject)
        snap = review["snapshot"]
        identifier = group = review["trade_id"]
        entry = snap["trade"]
        revised = any(entry[k] != subject["entry"][k] for k in ("direction", "entry_at", "entry_price"))
        rules = snap.get("rule_set")
        weighting = snap.get("weighting")
        exit_at = subject["exit"]["exit_at"] if subject["exit"] else None
    return {
        "review_id": review["id"], "subject_id": identifier, "group_id": group,
        "title": entry.get("title", ""), "side": entry["direction"],
        "cutoff_at": snap["cutoff_at"], "reference": snap.get("reference_price"),
        "assessed_at": review["completed_at" if is_setup else "updated_at"],
        "mode": snap["mode"] if is_setup else "live", "revised": revised,
        "exit_at": exit_at, "weighting": weighting,
        "factors": project_factors(snap, weighting),
        "overall": review["result"].get("overall_assessment"),
        "data_through": snap["data_through"], "strategy_version": (rules or {}).get("version"),
    }


def iter_records(source):
    """Yield one row per completed review, including legacy reviews, or None for corrupt rows."""
    if source == "setup":
        sql = "SELECT * FROM setup_evaluations WHERE status='completed' ORDER BY snapshot_id"
        owner, load = "snapshot_id", _setup
    elif source == "trade":
        sql = "SELECT * FROM trade_coach_reviews WHERE status='completed' ORDER BY trade_id"
        owner, load = "trade_id", _trade
    else:
        raise ValueError("Choose setup or trade reviews.")
    with db.get_connection() as con:
        for identifier, attempts in groupby(con.execute(sql), key=lambda row: row[owner]):
            try:
                subject = load(con, identifier)
            except BAD_RECORD:
                for _ in attempts:
                    yield None
                continue
            for row in attempts:
                try:
                    record = _project(row, subject, source == "setup")
                except BAD_RECORD:
                    record = None
                yield record
