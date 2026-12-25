"""Opt-in daily journals. Workers coordinate through the journal database."""
import asyncio
import json
import logging
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, StrictBool

import database as db
from market.data import NY, UTC, session_bounds
from market.hours import next_session, is_session
from market.strategy_rules import RULE_SET_ID

router = APIRouter()
logger = logging.getLogger(__name__)
POLL_SECONDS = 30
RETRY_MINUTES = (5, 15)
LEASE = timedelta(minutes=10)


class ScheduleInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool


def init_schedule():
    with db.get_connection(write=True) as con:
        con.execute("""
            CREATE TABLE IF NOT EXISTS journal_schedule (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                next_date TEXT, ready_at TEXT, attempts INTEGER NOT NULL DEFAULT 0,
                claim_token TEXT, last_date TEXT, last_status TEXT
            )
        """)
        con.execute("INSERT OR IGNORE INTO journal_schedule (id) VALUES (1)")
        # A server upgraded during a closure may already have queued that date.
        row = _row(con)
        if row["next_date"] and not row["claim_token"]:
            queued = date.fromisoformat(row["next_date"])
            if not is_session(queued):
                following = next_session(queued)
                con.execute("UPDATE journal_schedule SET next_date=?, ready_at=?, attempts=0 WHERE id=1",
                            (following.isoformat(), session_bounds(following)[1].isoformat()))
        # Progress for the most recent user-confirmed calendar month only.
        con.execute("""
            CREATE TABLE IF NOT EXISTS journal_month_days (
                day TEXT PRIMARY KEY, batch_id TEXT NOT NULL, status TEXT NOT NULL,
                claim_token TEXT, lease_until TEXT
            )
        """)


def _row(con):
    return con.execute("SELECT * FROM journal_schedule WHERE id = 1").fetchone()


def _status(row):
    return {
        "enabled": row["next_date"] is not None,
        "next_date": row["next_date"],
        "last_date": row["last_date"],
        "last_status": row["last_status"],
        "running": row["claim_token"] is not None,
        "retry_at": row["ready_at"] if row["attempts"] and not row["claim_token"] else None,
    }


@router.get("/journal/auto-save")
def get_schedule():
    with db.get_connection() as con:
        return _status(_row(con))


@router.patch("/journal/auto-save")
def update_schedule(payload: ScheduleInput):
    return configure(payload.enabled, datetime.now(UTC))


def configure(enabled, now):
    with db.get_connection(write=True) as con:
        row = _row(con)
        if enabled == (row["next_date"] is not None):
            return _status(row)
        day = None
        if enabled:
            day = now.astimezone(NY).date()
            if now >= session_bounds(day)[1]:
                day += timedelta(days=1)
            day = next_session(day)
        # Turning off also invalidates a worker currently waiting on a provider.
        con.execute("""
            UPDATE journal_schedule SET next_date = ?, ready_at = ?, attempts = 0,
                claim_token = NULL WHERE id = 1
        """, (day.isoformat() if day else None, session_bounds(day)[1].isoformat() if day else None))
        return _status(_row(con))


def _advance(con, day, status):
    following = next_session(day + timedelta(days=1))
    con.execute("""
        UPDATE journal_schedule SET next_date = ?, ready_at = ?, attempts = 0,
            claim_token = NULL, last_date = ?, last_status = ? WHERE id = 1
    """, (following.isoformat(), session_bounds(following)[1].isoformat(), day.isoformat(), status))


def _claim(now):
    # BEGIN IMMEDIATE serializes claims across processes. No locks during network calls.
    with db.get_connection(write=True) as con:
        row = _row(con)
        if not row["next_date"] or now < datetime.fromisoformat(row["ready_at"]):
            return None
        day = date.fromisoformat(row["next_date"])
        if not is_session(day):
            _advance(con, day, "closed")
            return None
        if db.has_scored_session(con, day, RULE_SET_ID):
            _advance(con, day, "existing")
            return None
        if con.execute("""
            SELECT 1 FROM journal_month_days
            WHERE day = ? AND status = 'running' AND lease_until > ?
        """, (day.isoformat(), now.isoformat())).fetchone():
            return None
        if row["attempts"] > len(RETRY_MINUTES):
            _advance(con, day, "failed")  # The final attempt stopped mid-request.
            return None
        token = str(uuid4())
        con.execute("""
            UPDATE journal_schedule SET claim_token = ?, ready_at = ?, attempts = attempts + 1
            WHERE id = 1
        """, (token, (now + LEASE).isoformat()))
        return day, token


def session_draft(generate, day):
    """Both background jobs use the same validated daily journal pipeline."""
    try:
        result = generate(day)
        if (result["entry"]["journal_date"] != day.isoformat()
                or result["market_data"]["journal_date"] != day.isoformat()
                or result["rule_evaluation"]["rule_set"]["id"] != RULE_SET_ID):
            raise ValueError("Unexpected automatic journal date or strategy")
        return result, "saved"
    except Exception as exc:
        status = "incomplete" if isinstance(exc, HTTPException) and exc.status_code == 422 else "failed"
        logger.warning("Session journal for %s unavailable (%s)", day, type(exc).__name__)
        return None, status


def save_session(con, day, token, result):
    db.insert_journal(
        con, token, result["entry"], result["draft"], result["draft"],
        f"Session close · {day.isoformat()}",
        json.dumps(result["market_data"], allow_nan=False),
        json.dumps(result["rule_evaluation"], allow_nan=False),
        defer_summary=True,
    )


def run_due(generate, now):
    """Process at most one eligible weekday per poll, including after a restart."""
    claim = _claim(now)
    if claim is None:
        return
    day, token = claim
    result, status = session_draft(generate, day)

    with db.get_connection(write=True) as con:
        row = _row(con)
        if row["claim_token"] != token:
            return
        if db.has_scored_session(con, day, RULE_SET_ID):
            _advance(con, day, "existing")
        elif result is not None:
            save_session(con, day, token, result)
            _advance(con, day, "saved")
        elif row["attempts"] <= len(RETRY_MINUTES):
            retry = now + timedelta(minutes=RETRY_MINUTES[row["attempts"] - 1])
            con.execute("UPDATE journal_schedule SET claim_token = NULL, ready_at = ? WHERE id = 1",
                        (retry.isoformat(),))
        else:
            _advance(con, day, status)


@asynccontextmanager
async def worker(generate):
    init_schedule()
    stop = asyncio.Event()

    async def poll():
        while not stop.is_set():
            try:
                await asyncio.wait_for(stop.wait(), timeout=POLL_SECONDS)
            except TimeoutError:
                try:
                    await asyncio.to_thread(run_due, generate, datetime.now(UTC))
                except Exception as exc:
                    logger.error("Session journal scheduler error (%s)", type(exc).__name__)

    task = asyncio.create_task(poll())
    try:
        yield
    finally:
        stop.set()
        await task
