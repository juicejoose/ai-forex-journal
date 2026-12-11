import { chartTime } from './marketChartData.js'

const officialSource = url => /^https:\/\/www\.(federalreserve\.gov|ecb\.europa\.eu|bls\.gov)\//.test(url)

export function validCalendar(value) {
  const validEvent = e => e && chartTime(e.at) !== null && ['USD','EUR'].includes(e.currency) &&
    typeof e.title === 'string' && (!e.release || (chartTime(e.release.at) !== null && officialSource(e.release.url))) && officialSource(e.url)
  return chartTime(value?.as_of) !== null && chartTime(value.until) > chartTime(value.as_of) &&
    Array.isArray(value.sources) && value.sources.length > 0 &&
    value.sources.every(s => ['current','stale','unavailable'].includes(s?.status) && typeof s.source === 'string') &&
    [value.recent,value.upcoming].every(list => Array.isArray(list) && list.every(validEvent))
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
