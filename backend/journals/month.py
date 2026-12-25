"""One confirmed month at a time. Only the progress rows are replaced on a new run."""
import asyncio
import logging
from calendar import monthrange
from contextlib import asynccontextmanager
from datetime import date, datetime
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field

import database as db
from journals import schedule
from market.data import UTC, session_bounds
from market.hours import is_session

router = APIRouter(prefix="/journal/month")
logger = logging.getLogger(__name__)
MONTH = r"^[0-9]{4}-(0[1-9]|1[0-2])$"


class MonthInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    month: str = Field(pattern=MONTH)
    dates: list[str] = Field(min_length=1, max_length=23)


def missing_dates(con, month, now):
    try:
        first = date.fromisoformat(f"{month}-01")
    except ValueError:
        raise HTTPException(422, "Choose a valid calendar month.") from None
    last = first.replace(day=monthrange(first.year, first.month)[1])
    saved = {row[0] for row in con.execute(
        "SELECT DISTINCT journal_date FROM journals WHERE journal_date BETWEEN ? AND ?",
        (first.isoformat(), last.isoformat()),
    )}
    days = (first.replace(day=n) for n in range(1, last.day + 1))
    return [day.isoformat() for day in days if day > date.min and is_session(day)
            and day.isoformat() not in saved and session_bounds(day)[1] <= now]


def _batch(con):
    rows = con.execute("SELECT batch_id, day, status FROM journal_month_days ORDER BY day").fetchall()
    if not rows:
        return None
    days = {row["day"]: row["status"] for row in rows}
    return {"id": rows[0]["batch_id"], "month": rows[0]["day"][:7], "days": days,
            "running": any(status in ("queued", "running") for status in days.values())}


@router.get("")
def progress(month: str | None = Query(None, pattern=MONTH)):
    with db.get_connection() as con:
        return {"batch": _batch(con), "month": month,
                "dates": missing_dates(con, month, datetime.now(UTC)) if month else []}


def _start(payload, now):
    with db.get_connection(write=True) as con:
        current = _batch(con)
        if current and current["running"]:
            raise HTTPException(409, "A month is already being generated.")
        # Freeze the preview so a new close or deletion cannot expand the batch.
        eligible = missing_dates(con, payload.month, now)
        dates = [day for day in eligible if day in payload.dates]
        if not dates:
            raise HTTPException(409, "No eligible dates remain. Check the calendar again.")
        batch_id = str(uuid4())
        con.execute("DELETE FROM journal_month_days")
        con.executemany("""
            INSERT INTO journal_month_days (day, batch_id, status) VALUES (?, ?, 'queued')
        """, [(day, batch_id) for day in dates])
        return _batch(con)


@router.post("", status_code=202)
async def start(payload: MonthInput, request: Request):
    batch = await asyncio.to_thread(_start, payload, datetime.now(UTC))
    request.state.wake_journal_month.set()
    return batch


@router.post("/{batch_id}/stop")
def stop(batch_id: str):
    with db.get_connection(write=True) as con:
        con.execute("""
            UPDATE journal_month_days SET status = 'stopped'
            WHERE batch_id = ? AND status = 'queued'
        """, (batch_id,))
        return _batch(con)


def _exists(con, day):
    return con.execute("SELECT 1 FROM journals WHERE journal_date = ? LIMIT 1", (day,)).fetchone()


def _claim(now):
    with db.get_connection(write=True) as con:
        # A crashed worker must not prevent the rest of the month from completing.
        con.execute("""
            UPDATE journal_month_days SET status = 'failed', claim_token = NULL
            WHERE status = 'running' AND lease_until <= ?
        """, (now.isoformat(),))
        if con.execute("SELECT 1 FROM journal_month_days WHERE status = 'running'").fetchone():
            return None
        queue = con.execute("""
            SELECT day FROM journal_month_days WHERE status = 'queued' ORDER BY day
        """).fetchall()
        for row in queue:
            day = row["day"]
            if _exists(con, day):
                con.execute("UPDATE journal_month_days SET status = 'existing' WHERE day = ?", (day,))
                continue
            if con.execute("""
                SELECT 1 FROM journal_schedule
                WHERE next_date = ? AND claim_token IS NOT NULL AND ready_at > ?
            """, (day, now.isoformat())).fetchone():
                continue
            token = str(uuid4())
            con.execute("""
                UPDATE journal_month_days SET status = 'running', claim_token = ?, lease_until = ?
                WHERE day = ?
            """, (token, (now + schedule.LEASE).isoformat(), day))
            return date.fromisoformat(day), token
    return None


def run_next(generate, now):
    claim = _claim(now)
    if claim is None:
        return False
    day, token = claim
    result, status = schedule.session_draft(generate, day)
    with db.get_connection(write=True) as con:
        if not con.execute("SELECT 1 FROM journal_month_days WHERE claim_token = ?", (token,)).fetchone():
            return False
        # Manual saves while the providers were working win, regardless of strategy.
        if _exists(con, day.isoformat()):
            status = "existing"
        elif result is not None:
            schedule.save_session(con, day, token, result)
        con.execute("""
            UPDATE journal_month_days SET status = ?, claim_token = NULL, lease_until = NULL
            WHERE claim_token = ?
        """, (status, token))
    return True


@asynccontextmanager
async def worker(generate):
    wake = asyncio.Event()
    stopping = False

    async def drain():
        while not stopping:
            wake.clear()
            try:
                if await asyncio.to_thread(run_next, generate, datetime.now(UTC)):
                    continue
            except Exception as exc:
                logger.error("Monthly journal worker error (%s)", type(exc).__name__)
            if not stopping:
                try:
                    await asyncio.wait_for(wake.wait(), timeout=schedule.POLL_SECONDS)
                except TimeoutError:
                    pass

    task = asyncio.create_task(drain())
    try:
        yield wake
    finally:
        stopping = True
        wake.set()
        await task
