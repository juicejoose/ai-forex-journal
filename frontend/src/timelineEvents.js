import { chartTime } from './marketChartData.js'
import { savedMarketContext } from './reviewMarketContext.js'
import { reviewCalendars } from './tradeEvents.js'

const week = 7 * 86400

// Use the saved interval, including only the captured portion of a forming candle.
// An event in a weekend gap must never snap to the closest trading day.
export function eventBar(candles, event) {
  if (event.upcoming || !Number.isFinite(event.at)) return -1
  return candles.findIndex(row => chartTime(row.open_time) <= event.at && event.at < chartTime(row.close_time))
}

function schedules(review, snapshot, citations, notes) {
  const cutoff = chartTime(snapshot.cutoff_at)
  const facts = [...(snapshot.catalog?.facts ?? []), ...(review.score_context?.facts ?? [])]
  const fact = facts.findLast(item => snapshot.trade
    ? item.evidence?.scope === 'economic_calendar' : item.evidence?.economic_calendar)
  const groupCited = citations.some(ref => ref.summary === 'schedule' && ref.id === fact?.id)
  // Prefer the exact calendars sent for this assessment, including archived setups.
  const saved = snapshot.trade && fact ? { ...snapshot,
    review_calendar: fact.evidence.review, entry_calendar: fact.evidence.at_entry } : snapshot
  const calendars = reviewCalendars(review, saved).filter(({ calendar }) => calendar.cutoff <= cutoff)
  if (!calendars.length) {
    notes.push('No verified schedule was saved for this review.')
    return []
  }
  if (snapshot.trade && calendars.length < 2) notes.push('Only one of the two trade schedules could be verified.')
  const events = new Map()
  for (const { title: origin, calendar: { data, archived, cutoff: asOf } } of calendars) {
    if (archived) notes.push('The setup schedule was reconstructed from archived observations.')
    if (data.sources.some(s => s.scope !== 'releases' && s.in_window !== false && s.status !== 'current')) {
      notes.push('Schedule coverage was limited ' + origin.toLowerCase() + '.')
    }
    const until = Math.min(asOf + week, chartTime(data.until))
    for (const { title, currency, url, at: stamp } of [...data.recent, ...data.upcoming]) {
      const at = chartTime(stamp)
      if (at < asOf - week || at >= until || !title.trim() || typeof url !== 'string') continue
      const id = 'schedule-' + JSON.stringify([at, currency, title])
      const item = events.get(id) ?? { id, kind: 'schedule', title, currency, url, at, origins: [],
        upcoming: at >= cutoff, cited: false, groupCited }
      if (!item.origins.includes(origin)) item.origins.push(origin)
      if (origin === 'At entry') item.upcomingAtEntry = at >= asOf
      events.set(id, item)
    }
  }
  if (!events.size) notes.push('No events were listed in the verified schedule windows.')
  return [...events.values()]
}

function reportsAtCutoff(review, snapshot, citations, notes) {
  const market = savedMarketContext(review, snapshot)
  const reports = market?.news?.reports ?? []
  if (Object.values(market?.news?.coverage ?? {}).some(status => status !== 'current')) {
    notes.push('Coverage of official releases was limited.')
  }
  const ids = new Set(reports.map(report => report.id))
  if (!reports.length || ids.size !== reports.length ||
      reports.some(report => typeof report.id !== 'string' || !report.id.trim())) {
    notes.push('No verified official figures were available at this cutoff.')
    return []
  }
  // A BLS series has an observation date and reference month, but no known release time.
  if (reports.some(report => report.at === null)) {
    notes.push('BLS series may include revisions and have no confirmed publication time.')
  }
  const groupCited = citations.some(ref => ref.summary === 'news')
  return reports.map(({ id, title, currency, url, at, result }) => ({
    id: 'report-' + id, kind: 'report', reportId: id, title, currency: currency ?? '', url,
    at: chartTime(at), result, origins: [snapshot.trade ? 'At review' : 'At capture'], upcoming: false,
    cited: citations.some(ref => ref.group === 'reports' && ref.id === id), groupCited,
  }))
}

export function timelineEvents(review, snapshot, assessment, citations = []) {
  const notes = [], events = []
  if (assessment === 'overall' || assessment === 'strategy') events.push(...schedules(review, snapshot, citations, notes))
  if (assessment === 'overall' || assessment === 'market') events.push(...reportsAtCutoff(review, snapshot, citations, notes))
  events.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))
  return { events, notes }
}
