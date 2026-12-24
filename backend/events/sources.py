"""Official economic release schedules and published decision notices."""
import re
from datetime import datetime, time, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup

UTC = timezone.utc
NY = ZoneInfo('America/New_York')
FRANKFURT = ZoneInfo('Europe/Berlin')
BLS_CPI = 'https://www.bls.gov/schedule/news_release/cpi.htm'
ECB = 'https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'
FED_FEED = 'https://www.federalreserve.gov/feeds/press_monetary.xml'
ECB_FEED = 'https://www.ecb.europa.eu/rss/press.html'
FEEDS = (FED_FEED, ECB_FEED)
FED_LABELS = {'FOMC Meeting': 'FOMC rate decision', 'FOMC Minutes': 'FOMC minutes',
              'FOMC Press Conference': 'FOMC press conference'}


def fetch(url):
    request = Request(url, headers={'User-Agent': 'ForexJournal/1.0 (economic calendar)'})
    with urlopen(request, timeout=6) as response:
        destination = urlsplit(response.geturl())
        if destination.scheme != 'https' or destination.netloc != urlsplit(url).netloc:
            raise ValueError('Unexpected official source redirect')
        content = response.read(2_000_001)
    if len(content) > 2_000_000:
        raise ValueError('Oversized calendar response')
    return content


def event(at, currency, title, url):
    return {'at': at.astimezone(UTC).isoformat(), 'currency': currency, 'title': title, 'url': url}


def fed_month(day):
    return day.strftime('https://www.federalreserve.gov/newsevents/%Y-%B.htm').lower()


def fed_schedule(content, month, url):
    page = BeautifulSoup(content, 'html.parser')
    heading = page.select_one('#article .row-title h4')
    if not heading or heading.get_text(strip=True) != month.strftime('%B %Y') or not page.select_one('#article .panel-body .col-xs-3'):
        raise ValueError('Unrecognized Fed calendar month')
    rows = []
    for panel in page.select('#article .panel-body'):
        title_node = panel.select_one('.col-xs-7 p')
        name = title_node.get_text(' ', strip=True) if title_node else ''
        if name not in FED_LABELS:
            continue
        clock = panel.select_one('.col-xs-2')
        days = panel.select_one('.col-xs-3')
        if not clock or not days:
            raise ValueError('Incomplete Fed calendar row')
        hour = datetime.strptime(clock.get_text(strip=True).replace('.', '').upper(), '%I:%M %p').time()
        title = FED_LABELS[name]
        if name == 'FOMC Meeting' and 'strategy' in panel.get_text(' ', strip=True).lower():
            title = 'FOMC strategy meeting'
        for day in days.get_text(strip=True).split(','):
            date = month.replace(day=int(day))
            rows.append(event(datetime.combine(date, hour, NY), 'USD', title, url))
    return rows


def ecb_schedule(content):
    page = BeautifulSoup(content, 'html.parser')
    rows = []
    for term in page.select('.definition-list dt'):
        definition = term.find_next_sibling('dd')
        if definition is None:
            continue
        text = definition.get_text(' ', strip=True).lower()
        if 'monetary policy meeting' in text and '(day 2)' in text and 'non-monetary' not in text:
            clock, title = time(14, 15), 'ECB rate decision'
        elif text.startswith('press conference following the governing council meeting'):
            clock, title = time(14, 45), 'ECB press conference'
        else:
            continue
        date = datetime.strptime(term.get_text(strip=True), '%d/%m/%Y').date()
        rows.append(event(datetime.combine(date, clock, FRANKFURT), 'EUR', title, ECB))
    if not rows:
        raise ValueError('Unrecognized ECB calendar')
    return rows


def cpi_event(when):
    return event(when, 'USD', 'U.S. Consumer Price Index (CPI)', BLS_CPI)


def bls_cpi_schedule(content):
    page = BeautifulSoup(content, 'html.parser')
    for table in page.find_all('table'):
        rows = table.find_all('tr')
        if not rows:
            continue
        header = [cell.get_text(' ', strip=True).casefold() for cell in rows[0].find_all(['th', 'td'])]
        if header != ['reference month', 'release date', 'release time']:
            continue
        events = []
        for row in rows[1:]:
            cells = [' '.join(cell.stripped_strings) for cell in row.find_all(['th', 'td'])]
            if len(cells) != 3:
                raise ValueError('Incomplete BLS CPI schedule')
            month, rest = cells[1].split(maxsplit=1)
            stamp = f'{month[:3]} {rest} {cells[2]}'
            when = datetime.strptime(' '.join(stamp.split()), '%b %d, %Y %I:%M %p')
            events.append(cpi_event(when.replace(tzinfo=NY)))
        if events:
            return events
    raise ValueError('Unrecognized BLS CPI schedule')


def decision_notices(content, feed, now):
    """A feed's actual publication timestamp is independent of its scheduled time."""
    channel = ElementTree.fromstring(content).find('channel')
    if channel is None or not channel.findall('item'):
        raise ValueError('Unrecognized decision feed')
    fed = feed == FED_FEED
    title = 'Federal Reserve issues FOMC statement' if fed else 'Monetary policy decisions'
    host = urlsplit(feed).hostname
    notices = []
    for item in channel.findall('item'):
        if (item.findtext('title') or '').strip().casefold() != title.casefold():
            continue
        url = (item.findtext('link') or '').strip()
        parts = urlsplit(url)
        if parts.scheme != 'https' or parts.netloc != host:
            continue
        published = parsedate_to_datetime(item.findtext('pubDate')).astimezone(UTC)
        if not 0 <= (now - published).total_seconds() <= 8 * 86400:
            continue
        notice = event(published, 'USD' if fed else 'EUR', 'FOMC rate decision' if fed else 'ECB rate decision', url)
        # Only accept a numeric result from the official decision itself.
        page = BeautifulSoup(fetch(url), 'html.parser')
        paragraphs = ' '.join(' '.join(p.stripped_strings) for p in page.select('#article p' if fed else 'main p'))
        paragraphs = ' '.join(paragraphs.split())
        if fed:
            number = r'\d+(?:[.-]\d+)?(?:/\d+)?'
            match = re.search(r'Committee decided to (?:raise|lower|maintain|keep|leave|reduce|increase) the target range for the federal funds rate[^.;]{0,100}?\b(?:at|to|of) (' + number +
                              r') (?:to|and) (' + number + r') percent', paragraphs, re.I)
            result = f'Federal funds target range {match[1]} to {match[2]}%' if match else None
        else:
            match = re.search(r'deposit facility,? (?:the )?main refinancing operations and (?:the )?marginal lending facility'
                              r'[^.;]{0,100}? (\d+(?:\.\d+)?)%,? (\d+(?:\.\d+)?)% and (\d+(?:\.\d+)?)%', paragraphs, re.I)
            result = f'Deposit {match[1]}%, refinancing {match[2]}%, marginal lending {match[3]}%' if match else None
        notices.append({**notice, 'result': result})
    return notices
