"""Seven-day economic calendar and point-in-time evidence for reviews."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import json
import logging
from http.client import HTTPException
from threading import Lock
from xml.etree.ElementTree import ParseError

from fastapi import APIRouter

import database as db
from events.bls_schedule_reference import capture_reference, reference_at
from events.releases import API_URLS, BLS_REPORTS, bls_release, series_release
from events.sources import (
    BLS_CPI, bls_cpi_schedule, ECB, FEEDS, NY, UTC, decision_notices,
    ecb_schedule, fed_month, fed_schedule, fetch,
)

router = APIRouter(tags=['Economic calendar'])
_refresh_lock = Lock()
WEEK = timedelta(days=7)
logger = logging.getLogger(__name__)


def init_calendar():
    with db.get_connection(write=True) as con:
        con.execute('''CREATE TABLE IF NOT EXISTS calendar_observations (
            source TEXT NOT NULL, observed_at TEXT NOT NULL, events TEXT,
            PRIMARY KEY(source, observed_at))''')
        con.execute('''CREATE INDEX IF NOT EXISTS calendar_success ON calendar_observations(source, observed_at)
                       WHERE events IS NOT NULL''')


def sources(at):
    local = at.astimezone(NY)
    months = {(local + delta).date().replace(day=1) for delta in (-WEEK, timedelta(), WEEK)}
    return {**{fed_month(month): month for month in sorted(months)}, ECB: None, BLS_CPI: None,
            **{feed: None for feed in FEEDS}}


def latest(con, source, at, *, success=False):
    condition = 'AND events IS NOT NULL' if success else ''
    return con.execute(f'''SELECT observed_at,events FROM calendar_observations
        WHERE source=? AND observed_at<=? {condition} ORDER BY observed_at DESC LIMIT 1''',
        (source, at.astimezone(UTC).isoformat())).fetchone()


def refresh_source(source, month):
    now = datetime.now(UTC)
    with db.get_connection() as con:
        last = latest(con, source, now)
    # Keep both unregistered BLS series together under the daily public query limit.
    interval = timedelta(hours=4)
    if source in FEEDS or (last and last['events'] is None and source not in BLS_REPORTS):
        interval = timedelta(minutes=10)
    if last and now - datetime.fromisoformat(last['observed_at']) < interval:
        return
    try:
        if source in BLS_REPORTS:
            try:
                events = bls_release(fetch(source), source, now)
            except (OSError, ValueError, TypeError, HTTPException):
                events = series_release(fetch(API_URLS[source]), source, now)
        elif month:
            content = fetch(source)
            events = fed_schedule(content, month, source)
        elif source == BLS_CPI:
            events = bls_cpi_schedule(fetch(source))
        elif source == ECB:
            events = ecb_schedule(fetch(source))
        else:
            events = decision_notices(fetch(source), source, now)
        payload = json.dumps(events, allow_nan=False)
    except (OSError, ValueError, TypeError, HTTPException, ParseError) as exc:
        logger.warning('Calendar source unavailable: %s (%s)', source, type(exc).__name__)
        payload = None
    captured_at = datetime.now(UTC)
    with db.get_connection(write=True) as con:
        con.execute('INSERT OR IGNORE INTO calendar_observations VALUES(?,?,?)',
                    (source, captured_at.isoformat(), payload))
        if source == BLS_CPI and payload is None:
            # Capture first local availability, so later deployments never backfill entry evidence.
            capture_reference(con, captured_at)


def read_calendar(con, cutoff, *, schedule_only=False):
    at = cutoff.astimezone(UTC)
    start, end = at - WEEK, at + WEEK
    scheduled, releases, coverage = {}, {}, []
    for source, month in sources(at).items():
        if schedule_only and source in FEEDS:
            continue
        observed = latest(con, source, at)
        saved = observed if observed and observed['events'] is not None else latest(con, source, at, success=True)
        reference = None
        if source == BLS_CPI and saved is None:
            reference = reference_at(con, at)
        stamp = saved['observed_at'] if saved else None
        age = at - datetime.fromisoformat(stamp) if stamp else None
        fresh = saved is not None and saved == observed and age <= timedelta(hours=6)
        coverage.append({'source': source, 'checked_at': stamp,
                         'scope': 'releases' if source in FEEDS else 'schedule',
                         'in_window': not month or source in (fed_month(at.astimezone(NY)), fed_month(end.astimezone(NY))),
                         'status': 'current' if fresh else 'stale' if saved or reference else 'unavailable',
                         **({'reference_verified_at': reference['verified_at']} if reference else {})})
        items = json.loads(saved['events']) if saved else reference['events'] if reference else []
        for item in items:
            instant = datetime.fromisoformat(item['at'])
            if not start <= instant < end:
                continue
            key = (item['currency'], item['title'], instant.astimezone(NY).date())
            if source in FEEDS:
                if instant <= at:
                    releases[key] = {**item, 'observed_at': stamp}
            else:
                scheduled[key] = item
    for key, release in releases.items():
        # The published time can differ from the scheduled time. Keep both.
        base = scheduled.get(key) or {k:release[k] for k in ('currency','title','url','at')}
        scheduled[key] = {**base, 'release':release}
    events = sorted(scheduled.values(), key=lambda e: (e['at'], e['currency'], e['title']))
    return {'as_of': at.isoformat(), 'until': end.isoformat(), 'sources': coverage,
            'upcoming': [e for e in events if e['at'] >= at.isoformat() and 'release' not in e],
            'recent': [e for e in events if e['at'] < at.isoformat() or 'release' in e]}


def journal_timing(session_start, cutoff):
    """Use only schedules already observed at the last completed H4 close."""
    at = cutoff.astimezone(UTC)
    timing = {'as_of': at.isoformat(), 'until': (at + WEEK).isoformat(),
              'coverage': 'unavailable', 'during_session': [], 'upcoming': []}
    try:
        with db.get_connection() as con:
            calendar = read_calendar(con, at, schedule_only=True)
        # Include the session's opening month if a New York session spans two months.
        start_source = fed_month(session_start.astimezone(NY))
        statuses = [s['status'] for s in calendar['sources'] if s['in_window'] or s['source'] == start_source]
        if not any(status != 'unavailable' for status in statuses):
            return timing

        def schedule(event):
            return {key: event[key] for key in ('at', 'currency', 'title')}

        return {**timing, 'coverage': 'current' if all(s == 'current' for s in statuses) else 'limited',
                'during_session': [schedule(e) for e in calendar['recent'] if datetime.fromisoformat(e['at']) >= session_start],
                'upcoming': [schedule(e) for e in calendar['upcoming']]}
    except Exception as exc:
        # Missing calendar evidence must not interrupt market data or scoring.
        logger.warning('Today calendar unavailable: %s', type(exc).__name__)
        return timing


def refresh_calendar():
    # Fetch only as needed while the app is in use, never inside a trade write transaction.
    with _refresh_lock:
        with ThreadPoolExecutor(max_workers=5) as pool:
            feeds = {**sources(datetime.now(UTC)), **dict.fromkeys(BLS_REPORTS)}
            jobs = [pool.submit(refresh_source, source, month) for source, month in feeds.items()]
            for job in jobs:
                job.result()


@router.get('/economic-events')
def economic_events():
    refresh_calendar()
    with db.get_connection() as con:
        return read_calendar(con, datetime.now(UTC))
