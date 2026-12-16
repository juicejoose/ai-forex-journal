"""Dated fallback from the official BLS CPI release table when a host cannot fetch it."""
from datetime import datetime, time
import json

from events.sources import NY, UTC, cpi_event

VERIFIED_AT = '2026-12-10T17:05:01+00:00'
REFERENCE = 'bls-cpi-reference:' + VERIFIED_AT
# Release dates (not reference months); all times in this edition are 8:30 a.m. Eastern.
RELEASE_DATES = (
    '2026-11-10', '2026-12-10', '2027-01-13', '2027-02-11', '2027-03-10',
    '2027-04-13', '2027-05-12', '2027-06-10', '2027-07-14', '2027-08-12',
    '2027-09-14', '2027-10-14', '2027-11-10', '2027-12-10',
)


def capture_reference(con, now):
    if now < datetime.fromisoformat(VERIFIED_AT):
        return
    if con.execute('SELECT 1 FROM calendar_observations WHERE source=?', (REFERENCE,)).fetchone():
        return
    events = [cpi_event(datetime.combine(datetime.fromisoformat(day).date(), time(8, 30), NY))
              for day in RELEASE_DATES]
    con.execute('INSERT INTO calendar_observations VALUES(?,?,?)',
                (REFERENCE, now.astimezone(UTC).isoformat(), json.dumps(events)))


def reference_at(con, cutoff):
    row = con.execute('SELECT events FROM calendar_observations WHERE source=? AND observed_at<=?',
                      (REFERENCE, cutoff.isoformat())).fetchone()
    if row and cutoff.astimezone(NY).date().isoformat() <= RELEASE_DATES[-1]:
        return {'verified_at': VERIFIED_AT, 'events': json.loads(row['events'])}
    return None
