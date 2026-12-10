from datetime import date, datetime, timedelta
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import database as db
import economic_calendar as cal
import event_sources as src

T = datetime(2026, 12, 9, 18, 30, tzinfo=src.UTC)
MONTH = date(2026, 12, 1)
FED = src.fed_month(MONTH)


def fed_html(time='2:00 p.m.', title='FOMC Meeting'):
    return f"""<div id="article"><div class="row-title"><h4>December 2026</h4></div>
        <div class="panel-body"><div class="col-xs-2">{time}</div>
        <div class="col-xs-7"><p>{title}</p><p>Two-day meeting</p></div>
        <div class="col-xs-3">9</div></div></div>"""


class SourceTests(unittest.TestCase):
    def test_fed_uses_published_clock_and_checks_month(self):
        events = src.fed_schedule(fed_html(), MONTH, FED)
        self.assertEqual(events, [src.event(T+timedelta(minutes=30), 'USD', 'FOMC rate decision', FED)])
        self.assertEqual(src.fed_schedule(fed_html('2:30 p.m.', 'FOMC Press Conference'), MONTH, FED)[0]['at'],
                         '2026-12-09T19:30:00+00:00')
        with self.assertRaises(ValueError):
            src.fed_schedule(fed_html(), MONTH.replace(month=11), FED)
        with self.assertRaises(ValueError):
            src.fed_schedule('<title>Unavailable</title>', MONTH, FED)

    def test_ecb_local_time_through_us_europe_dst_mismatch(self):
        html = """<div class="definition-list"><dl>
        <dt>17/03/2027</dt><dd>Monetary policy meeting (Day 1)</dd>
        <dt>18/03/2027</dt><dd>Monetary policy meeting (Day 2)</dd>
        <dt>18/03/2027</dt><dd>Press conference following the Governing Council meeting</dd>
        <dt>19/03/2027</dt><dd>Non-monetary policy meeting (Day 2)</dd></dl></div>"""
        rows = src.ecb_schedule(html)
        self.assertEqual([datetime.fromisoformat(r['at']).astimezone(src.NY).strftime('%H:%M') for r in rows],
                         ['09:15', '09:45'])

    def test_release_requires_an_official_published_notice_and_explicit_rates(self):
        url = 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm'
        rss = f'<rss><channel><item><title>Federal Reserve issues FOMC statement</title><pubDate>Wed, 9 Dec 2026 19:00:00 GMT</pubDate><link>{url}</link></item></channel></rss>'
        with patch.object(src, 'fetch', return_value='<div id="article"><p>The Committee decided to raise the target range for the federal funds rate by 1/4 percentage point to 4 to 4-1/4 percent.</p></div>') as fetch:
            self.assertFalse(src.decision_notices(rss, src.FED_FEED, T))
            fetch.assert_not_called()
            self.assertEqual(src.decision_notices(rss, src.FED_FEED, T+timedelta(hours=1))[0]['result'],
                             'Federal funds target range 4 to 4-1/4%')
            fetch.return_value = '<p>Unexpected wording.</p>'
            self.assertIsNone(src.decision_notices(rss, src.FED_FEED, T+timedelta(hours=1))[0]['result'])
            self.assertFalse(src.decision_notices(rss.replace(url,'https://other.example/x'), src.FED_FEED, T+timedelta(hours=1)))


class CalendarTests(unittest.TestCase):
    def setUp(self):
        directory = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(db, 'DB_PATH', directory/'journal.db'))
        cal.init_calendar()

    def save(self, source, observed, events):
        with db.get_connection(write=True) as con:
            con.execute('INSERT INTO calendar_observations VALUES(?,?,?)',
                        (source, observed.isoformat(), None if events is None else json.dumps(events)))

    def view(self, at):
        with db.get_connection() as con:
            return cal.read_calendar(con, at)

    def test_cutoffs_rescheduling_and_seven_day_boundary(self):
        decision = src.event(T+timedelta(minutes=30), 'USD', 'FOMC rate decision', FED)
        too_late = {**decision, 'at':(T+cal.WEEK).isoformat(), 'title':'Later event'}
        self.save(FED,T-timedelta(minutes=5),[decision,too_late])
        original = self.view(T)
        self.assertEqual(original['upcoming'], [decision])
        revised = {**decision, 'at':(T+timedelta(minutes=45)).isoformat()}
        self.save(FED,T+timedelta(minutes=3),[revised])
        self.save(src.FED_FEED,T+timedelta(minutes=47),[{**revised,'result':'Published rate'}])
        self.assertEqual(self.view(T),original)
        self.assertFalse(self.view(T+timedelta(minutes=46))['recent'][0].get('release'))
        later = self.view(T+timedelta(minutes=50))
        self.assertEqual(later['recent'][0]['release']['result'],'Published rate')
        self.assertFalse(self.view(T-cal.WEEK)['upcoming'])

    def test_failed_refresh_keeps_last_success_and_marks_gaps(self):
        self.save(FED,T-timedelta(hours=1),[])
        self.save(FED,T,None)
        status = {s['source']:s['status'] for s in self.view(T)['sources']}
        self.assertEqual(status[FED], 'stale')
        self.assertEqual(status[src.ECB], 'unavailable')

    def test_fresh_and_failed_sources_are_not_polled_on_every_request(self):
        now = datetime.now(src.UTC)
        month = now.date().replace(day=1)
        url = src.fed_month(month)
        self.save(url,now-timedelta(seconds=2),[])
        with patch.object(cal,'fetch') as fetch:
            cal.refresh_source(url,month)
            fetch.assert_not_called()
        with patch.object(cal,'fetch',side_effect=OSError) as fetch:
            cal.refresh_source(src.ECB,None)
            cal.refresh_source(src.ECB,None)
            fetch.assert_called_once()
