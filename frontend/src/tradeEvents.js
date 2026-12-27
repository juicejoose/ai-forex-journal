import { chartTime } from './marketChartData.js'

export const officialSource = url => /^https:\/\/www\.(federalreserve\.gov|ecb\.europa\.eu|bls\.gov)\//.test(url)

export function validCalendar(value) {
  const validEvent = e => e && chartTime(e.at) !== null && ['USD','EUR'].includes(e.currency) &&
    typeof e.title === 'string' && (!e.release || (chartTime(e.release.at) !== null && officialSource(e.release.url))) && officialSource(e.url)
  return chartTime(value?.as_of) !== null && chartTime(value.until) > chartTime(value.as_of) &&
    Array.isArray(value.sources) && value.sources.length > 0 &&
    value.sources.every(s => ['current','stale','unavailable'].includes(s?.status) && typeof s.source === 'string') &&
    [value.recent,value.upcoming].every(list => Array.isArray(list) && list.every(validEvent))
}

// A setup always uses its original cutoff, even when the chart shows later prices.
export function setupCalendar(record) {
  const snapshot = record.snapshot
  const cutoff = chartTime(snapshot.cutoff_at)
  const archived = !Object.hasOwn(snapshot, 'economic_calendar')
  const data = archived ? record.archived_calendar : snapshot.economic_calendar
  const known = value => chartTime(value) !== null && chartTime(value) <= cutoff
  const knownAtCutoff = validCalendar(data) && chartTime(data.as_of) === cutoff &&
    data.sources.every(source => !source.checked_at || known(source.checked_at)) &&
    data.upcoming.every(event => !event.release && chartTime(event.at) >= cutoff) &&
    data.recent.every(event => event.release
      ? known(event.release.at) && known(event.release.observed_at)
      : chartTime(event.at) < cutoff)
  return { data: knownAtCutoff ? data : null, cutoff, archived }
}

// A review can be reopened with a newer live calendar or a different setup
// assessment selected. Only use the schedule attached to this exact review.
export function reviewCalendars(review, snapshot) {
  const { trade, cutoff_at, review_calendar, entry_calendar } = snapshot
  if (trade) {
    if (!review_calendar) return []
    return [['At review', cutoff_at, review_calendar], ['At entry', trade.entry_at, entry_calendar]]
      .map(([title, cutoff_at, economic_calendar]) => ({
        title, calendar: setupCalendar({ snapshot: { cutoff_at, economic_calendar } }),
      })).filter(item => item.calendar.data)
  }
  const facts = [...(snapshot.catalog?.facts ?? []), ...(review.score_context?.facts ?? [])]
  const saved = facts.findLast(fact => fact.evidence?.economic_calendar)?.evidence
  const data = saved?.economic_calendar ?? snapshot.economic_calendar
  const calendar = setupCalendar(saved?.archived
    ? { snapshot: { cutoff_at }, archived_calendar: data }
    : { snapshot: { cutoff_at, economic_calendar: data } })
  return calendar.data ? [{ title: 'At capture', calendar }] : []
}

export function eventsByCandle(calendar, rows) {
  const result = new Map()
  if (!calendar || !rows.length) return result
  for (const event of [...calendar.recent, ...calendar.upcoming]) {
    const at = chartTime(event.at)
    const row = rows.find(r => r.time <= at && at < chartTime(r.candle.close_time))
    if (!row) continue
    if (!result.has(row.time)) result.set(row.time, [])
    result.get(row.time).push(event)
  }
  return result
}
