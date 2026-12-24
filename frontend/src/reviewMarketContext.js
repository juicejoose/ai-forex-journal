import { officialSource } from './tradeEvents.js'
import { chartTime } from './marketChartData.js'

function knownReport(report, cutoff) {
  const observed = chartTime(report?.observed_at)
  if (!observed || observed > cutoff || typeof report?.url !== 'string' ||
      typeof report.result !== 'string' || typeof report.title !== 'string') return false
  if (report.at === null && report.basis === 'observed_series_may_include_revisions') {
    const series = { cpi: 'CUSR0000SA0', jobs: 'LNS14000000' }[report.id]
    return Boolean(series) && report.url === 'https://api.bls.gov/publicAPI/v2/timeseries/data/' + series &&
      chartTime(report.period_end) !== null && chartTime(report.period_end) <= observed
  }
  return officialSource(report.url) && chartTime(report.at) !== null && chartTime(report.at) <= observed
}

// Always use the chosen assessment's frozen data, even if the live chart has moved on.
export function savedMarketContext(review, snapshot) {
  const context = snapshot.trade ? snapshot.market_context : review.score_context?.market_context
  const read = review.result?.independent_review
  if (!context || context.version !== 'review_context_v1' || typeof read?.market_read !== 'string') return null
  const cutoff = chartTime(snapshot.cutoff_at)
  const through = chartTime(context.through)
  const { structure, daily, weekly, volatility, news } = context
  const closed = stamp => chartTime(stamp) !== null && chartTime(stamp) <= through
  if (!cutoff || !through || through > cutoff || through !== chartTime(snapshot.data_through) ||
      ![structure?.highs, structure?.lows].every(items => Array.isArray(items) &&
        items.every(s => Number.isFinite(s?.price) && closed(s.candle_close) && closed(s.confirmed_at))) ||
      ![daily, weekly].every(group => Array.isArray(group?.periods) &&
        group.periods.every(p => Number.isFinite(p?.close) && closed(p.end))) ||
      (volatility && !Number.isFinite(volatility.atr_pips))) return null
  const valid = chartTime(news?.as_of) === cutoff && Array.isArray(news?.reports) &&
    news.reports.every(r => knownReport(r, cutoff))
  const ids = read.news_read?.fact_ids
  const cited = valid && typeof read.news_read?.explanation === 'string' && Array.isArray(ids) && ids.length &&
    ids.every(id => news.reports.some(r => r.id === id))
  return { ...context, marketRead: read.market_read, news: valid ? news : null,
    newsRead: cited ? read.news_read : null }
}
