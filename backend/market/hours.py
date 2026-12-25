"""OANDA US EUR/USD. Session labels are the dates of the New York 17:00 H4 boundary."""
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
UTC = timezone.utc
H4 = timedelta(hours=4)
DAY = timedelta(days=1)

# Source checked 2026-12-25. Only published FX exceptions, never a public-holiday list.
# https://www.oanda.com/us-en/trading/holiday-trading-hours/
# https://www.oanda.com/us-en/trading/hours-of-operation/
# Each absent session spans the preceding evening to the labeled close.
# The 16:59 close and 17:05 restart fall *inside* the adjacent H4 buckets.
CLOSED_SESSIONS = {
    date(2025, 1, 1): "New Year’s Day",
    date(2025, 12, 25): "Christmas Day",
    date(2026, 1, 1): "New Year’s Day",
    date(2026, 12, 25): "Christmas Day",
    date(2027, 1, 1): "New Year’s Day",
}


def is_session(day):
    return day.weekday() < 5 and day not in CLOSED_SESSIONS


def closures_between(start, end):
    return {day.isoformat(): name for day, name in CLOSED_SESSIONS.items() if start <= day <= end}


def next_session(day):
    """First scheduled label on or after day."""
    while not is_session(day):
        day += DAY
    return day


def previous_session(day):
    """Last scheduled label strictly before day."""
    day -= DAY
    while not is_session(day):
        day -= DAY
    return day


def label_at(at):
    local = at.astimezone(NY)
    return local.date() + timedelta(days=local.hour >= 17)


def bounds(day):
    return tuple(datetime.combine(d, time(17), tzinfo=NY).astimezone(UTC) for d in (day - DAY, day))


def trading_bar(at):
    return is_session(label_at(at))


def scheduled_bars(start, end):
    """Scheduled H4 openings in [start, end). Always anchor in New York across DST."""
    day = label_at(start)
    last = label_at(end)
    while day <= last:
        if is_session(day):
            first, _ = bounds(day)
            for i in range(6):
                opened = first + i * H4
                if start <= opened < end:
                    yield opened
        day += DAY


def next_open(close):
    """Next H4 bucket after a close. Preserve unexpected gaps for validation."""
    local = close.astimezone(NY)
    if local.time() != time(17):
        return close
    return bounds(next_session(local.date() + DAY))[0]


def previous_close(opened):
    local = opened.astimezone(NY)
    if local.time() != time(17):
        return opened
    return bounds(previous_session(local.date() + DAY))[1]


def closure_at(at):
    """Separate broker availability from candle boundaries. Include any adjoining weekend."""
    local = at.astimezone(NY)
    day = local.date()
    if local.time() >= time(17, 5) or (local.time() >= time(16, 59) and is_session(day)):
        day += DAY
    if is_session(day):
        return None
    previous = previous_session(day)
    following = next_session(day)
    closed = datetime.combine(previous, time(16, 59), tzinfo=NY)
    reopen = datetime.combine(following - DAY, time(17, 5), tzinfo=NY)
    if not closed <= local < reopen:
        return None
    holiday = next((name for label, name in CLOSED_SESSIONS.items() if previous < label < following), None)
    return {"kind": "holiday" if holiday else "weekend", "name": holiday or "Weekend",
            "closed_at": closed.isoformat(), "reopens_at": reopen.isoformat(),
            "last_session": previous.isoformat()}
