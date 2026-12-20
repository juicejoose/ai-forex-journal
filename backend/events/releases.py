"""Official releases for AI reviews. No headline, article text or forecast is sent to the model."""
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
import json
import logging
import re
import sqlite3
from urllib.parse import urlsplit

from bs4 import BeautifulSoup

from database import get_connection
from events.sources import FED_FEED, ECB_FEED, NY, UTC, event

CPI = "https://www.bls.gov/news.release/cpi.nr0.htm"
JOBS = "https://www.bls.gov/news.release/empsit.nr0.htm"
BLS_REPORTS = (CPI, JOBS)
SERIES = {CPI: "CUSR0000SA0", JOBS: "LNS14000000"}
API_URLS = {key: "https://api.bls.gov/publicAPI/v2/timeseries/data/" + series for key, series in SERIES.items()}
SOURCES = {CPI: "U.S. CPI", JOBS: "U.S. jobs", FED_FEED: "Federal Reserve", ECB_FEED: "ECB"}
REPORT_IDS = {CPI: "cpi", JOBS: "jobs", FED_FEED: "fed", ECB_FEED: "ecb"}
LOOKBACK = timedelta(days=45)
logger = logging.getLogger(__name__)


def _cpi(text):
    match = re.search(r"Consumer Price Index for All Urban Consumers \(CPI-U\) "
                      r"(?:(increased|rose|decreased|fell|declined) (\d{1,2}(?:\.\d+)?) percent|"
                      r"(?:was |remained )?unchanged|was flat) on a seasonally adjusted basis\b", text, re.I)
    if not match:
        return None
    sign = "" if not match[1] else "+" if match[1].lower() in ("increased", "rose") else "-"
    return f"Seasonally adjusted monthly CPI-U change {sign}{match[2] or '0'}%"


def _jobs(text):
    payroll = re.search(r"total nonfarm payroll employment (increased|rose|decreased|fell|declined) "
                        r"by (\d{1,3}(?:,\d{3})*)\b(?![,.]\d| (?:million|thousand|billion))", text, re.I)
    rate = re.search(r"unemployment rate [^.;]{0,55}?\b(?:at|to|was) (\d{1,2}(?:\.\d+)?) percent", text, re.I)
    results = []
    if payroll:
        sign = "+" if payroll[1].lower() in ("increased", "rose") else "-"
        results.append(f"Nonfarm payroll change {sign}{payroll[2]}")
    if rate:
        results.append(f"Unemployment rate {rate[1]}%")
    return " · ".join(results) or None


def bls_release(content, source, now):
    """Read only the dated opening paragraph. Unexpected wording is an unavailable report."""
    if source not in BLS_REPORTS:
        raise ValueError("Unknown BLS report")
    text = " ".join(BeautifulSoup(content, "html.parser").get_text(" ", strip=True).split())
    clock = re.search(r"embargoed until\s+(?:USDL-\d+-\d+\s+)?(\d{1,2}:\d{2}) ([ap])\.m\. \(ET\) "
                      r"[A-Za-z]+, ([A-Za-z]+ \d{1,2}, \d{4})", text, re.I)
    if not clock:
        raise ValueError("Missing BLS publication time")
    local = datetime.strptime(f"{clock[1]} {clock[2]}M {clock[3]}", "%I:%M %p %B %d, %Y").replace(tzinfo=NY)
    if local > now:
        raise ValueError("Embargoed BLS report")
    heading = "CONSUMER PRICE INDEX" if source == CPI else "THE EMPLOYMENT SITUATION"
    period = re.search(heading + r"\s*[-–—]\s*([A-Z]+ \d{4})\b", text[clock.end():], re.I)
    if not period:
        raise ValueError("Unrecognized BLS release")
    month = datetime.strptime(period[1], "%B %Y")
    if month.date() >= local.date().replace(day=1):
        raise ValueError("Invalid reference month")
    lead = text[clock.end()+period.end():][:550].split("reported today")[0]
    result = _cpi(lead) if source == CPI else _jobs(lead)
    if not result:
        raise ValueError("Missing reported figure")
    slug = "cpi" if source == CPI else "empsit"
    url = f"https://www.bls.gov/news.release/archives/{slug}_{local:%m%d%Y}.htm"
    return [{**event(local, "USD", f"{SOURCES[source]} · {month:%B %Y}", url), "result": result}]


def series_release(content, source, now):
    """BLS time series are revised observations with no original publication timestamp."""
    try:
        data = json.loads(content)
        series, = data["Results"]["series"]
        if data["status"] != "REQUEST_SUCCEEDED" or series["seriesID"] != SERIES[source]:
            raise ValueError("Unexpected BLS series")
        latest, = [v for v in series["data"] if v.get("latest") == "true"]

        def reading(row):
            if (not re.fullmatch(r"M(?:0[1-9]|1[0-2])", row["period"])
                    or not re.fullmatch(r"\d{1,5}(?:\.\d{1,6})?", row["value"])):
                raise ValueError("Invalid monthly value")
            period = datetime(int(row["year"]), int(row["period"][1:]), 1, tzinfo=NY)
            return period, Decimal(row["value"])

        month, value = reading(latest)
        end = (month + timedelta(days=32)).replace(day=1)
        if not now - LOOKBACK <= end <= now:
            raise ValueError("BLS period outside the review window")
        if source == CPI:
            prior = month - timedelta(days=1)
            before, = [r for r in series["data"] if r["year"] == str(prior.year)
                       and r["period"] == f"M{prior.month:02d}"]
            _, base = reading(before)
            if not base or not value:
                raise ValueError("Missing CPI index")
            change = ((value / base - 1) * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
            result = f"Seasonally adjusted monthly CPI-U change {change:+.1f}% (calculated from index levels)"
        else:
            if value > 100:
                raise ValueError("Invalid unemployment rate")
            result = f"Seasonally adjusted unemployment rate {value}%"
    except (KeyError, TypeError, AttributeError, IndexError, OverflowError) as exc:
        raise ValueError("Invalid BLS series") from exc
    return [{"at": None, "currency": "USD", "title": f"{SOURCES[source]} · {month:%B %Y}",
             "url": API_URLS[source], "result": result, "period_end": end.astimezone(UTC).isoformat(),
             "basis": "observed_series_may_include_revisions"}]


def _report(source, row, cutoff):
    observed = datetime.fromisoformat(row["observed_at"])
    candidates = []
    for item in json.loads(row["events"]):
        if source in BLS_REPORTS and item.get("basis") == "observed_series_may_include_revisions":
            end = datetime.fromisoformat(item["period_end"])
            if cutoff - LOOKBACK <= end <= observed <= cutoff and item["url"] == API_URLS[source]:
                return {**item, "observed_at": row["observed_at"], "source": SOURCES[source], "id": REPORT_IDS[source]}
            continue
        published = datetime.fromisoformat(item["at"])
        link = urlsplit(item["url"])
        if (not cutoff - LOOKBACK <= published <= observed <= cutoff or not item.get("result")
                or link.scheme != "https" or link.netloc != urlsplit(source).netloc):
            continue
        candidates.append({key: item[key] for key in ("at", "currency", "title", "url", "result")})
    if candidates:
        return {**max(candidates, key=lambda r: r["at"]), "observed_at": row["observed_at"],
                "source": SOURCES[source], "id": REPORT_IDS[source]}


def _saved_release(con, source, at):
    # A decision can roll off a short RSS feed. Use its last archived version
    # without falling back to a superseded figure after an unrecognized update.
    args = (source, (at - LOOKBACK).isoformat(), at.isoformat())
    query = """SELECT observed_at, events FROM calendar_observations
               WHERE source=? AND observed_at BETWEEN ? AND ?"""
    last = con.execute(query + " ORDER BY observed_at DESC LIMIT 1", args).fetchone()
    if not last:
        return "unavailable", None
    current = last["events"] is not None and at - datetime.fromisoformat(last["observed_at"]) <= timedelta(hours=6)
    row = last
    if last["events"] in (None, "[]"):
        row = con.execute(query + " AND events IS NOT NULL AND events != '[]' ORDER BY observed_at DESC LIMIT 1",
                          args).fetchone()
    report = _report(source, row, at) if row else None
    if row and not report:
        return "limited", None
    if not row and not last["events"]:
        return "unavailable", None
    return "current" if current else "limited", report


def release_context(cutoff):
    """Use the latest observed version of each report. Never fetch on a historical read."""
    at = cutoff.astimezone(UTC)
    coverage = dict.fromkeys(SOURCES.values(), "unavailable")
    news = {"as_of": at.isoformat(), "days": LOOKBACK.days, "reports": [], "coverage": coverage}
    try:
        with get_connection() as con:
            for source, name in SOURCES.items():
                try:
                    coverage[name], report = _saved_release(con, source, at)
                    if report:
                        news["reports"].append(report)
                except (ValueError, TypeError, KeyError, AttributeError) as exc:
                    logger.warning("Invalid %s release (%s)", name, type(exc).__name__)
    except sqlite3.Error as exc:
        logger.warning("Official releases unavailable (%s)", type(exc).__name__)
    news["reports"].sort(key=lambda report: report["at"] or report["observed_at"], reverse=True)
    return news
