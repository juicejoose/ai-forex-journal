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

function validStructure(structure, through) {
  const { bars, highs, lows, persistence, breaks, break_count: count, range_check: check } = structure
  const age = n => Number.isInteger(n) && n >= 0 && n < bars
  if (!Number.isInteger(bars) || bars < 0 || bars > 60 || highs.length > 2 || lows.length > 2 ||
      ![...highs, ...lows].every(p => age(p.confirmed_bars_ago) &&
        chartTime(p.candle_close) < chartTime(p.confirmed_at) &&
        [null, 'higher', 'lower', 'equal'].includes(p.comparison))) return false
  if (persistence && (!['emerging', 'established', 'persistent'].includes(persistence.strength) ||
      ![persistence.high_steps, persistence.low_steps].every(n => Number.isInteger(n) && n > 0))) return false
  if (!Number.isInteger(count) || count < 0 || !Array.isArray(breaks) || breaks.length !== Math.min(3, count) ||
      !breaks.every((event, i) => {
        const time = chartTime(event?.break_close)
        const confirmed = chartTime(event?.confirmed_at)
        const pivot = chartTime(event?.swing_close)
        return time !== null && confirmed !== null && pivot !== null && pivot < confirmed && confirmed < time &&
          time <= through && (!i || time > chartTime(breaks[i-1].break_close)) && age(event.bars_ago) &&
          ['bos', 'choch'].includes(event.kind) && ['up', 'down'].includes(event.direction) &&
          ['rising', 'falling'].includes(event.prior_direction) && [event.close, event.level].every(Number.isFinite) &&
          (event.direction === 'up' ? event.close > event.level : event.close < event.level)
      })) return false
  if (check === null) return true
  const start = chartTime(check?.start)
  const baseline = chartTime(check?.baseline_end)
  return baseline !== null && start !== null && baseline <= start && start < through && chartTime(check.end) === through &&
    check.bars === 6 && typeof check.possible_range === 'boolean' &&
    [check.high, check.low, check.range_pips, check.prior_atr_pips, check.limit_pips].every(Number.isFinite)
}

export function ageLabel(age) {
  return age === 0 ? 'at the latest close' : age + (age === 1 ? ' H4 close ago' : ' H4 closes ago')
}

export function breakName(event) {
  return (event.direction === 'up' ? 'Upward ' : 'Downward ') + (event.kind === 'bos' ? 'BOS' : 'CHoCH')
}

export function structureSummary(structure) {
  const event = structure.breaks.at(-1)
  const check = structure.range_check
  return [structure.persistence && structure.persistence.strength + ' sequence',
    event && breakName(event) + ' ' + ageLabel(event.bars_ago),
    check && (check.possible_range ? 'Possible consolidation' : 'Range above threshold')].filter(Boolean).join(' · ') ||
    'Confirmed swing timing'
}

// Always use the chosen assessment's frozen data, even if the live chart has moved on.
export function savedMarketContext(review, snapshot) {
  const context = snapshot.trade ? snapshot.market_context : review.score_context?.market_context
  const read = review.result?.independent_review
  if (!['review_context_v1', 'review_context_v2'].includes(context?.version) || typeof read?.market_read !== 'string') return null
  const cutoff = chartTime(snapshot.cutoff_at)
  const through = chartTime(context.through)
  const { structure, daily, weekly, volatility, news } = context
  const closed = stamp => chartTime(stamp) !== null && chartTime(stamp) <= through
  if (!cutoff || !through || through > cutoff || through !== chartTime(snapshot.data_through) ||
      ![structure?.highs, structure?.lows].every(items => Array.isArray(items) &&
        items.every(s => Number.isFinite(s?.price) && closed(s.candle_close) && closed(s.confirmed_at))) ||
      ![daily, weekly].every(group => Array.isArray(group?.periods) &&
        group.periods.every(p => Number.isFinite(p?.close) && closed(p.end))) ||
      (volatility && !Number.isFinite(volatility.atr_pips)) ||
      (context.version === 'review_context_v2' && !validStructure(structure, through))) return null
  const valid = chartTime(news?.as_of) === cutoff && Array.isArray(news?.reports) &&
    news.reports.every(r => knownReport(r, cutoff))
  const ids = read.news_read?.fact_ids
  const cited = valid && typeof read.news_read?.explanation === 'string' && Array.isArray(ids) && ids.length &&
    ids.every(id => news.reports.some(r => r.id === id))
  return { ...context, marketRead: read.market_read, news: valid ? news : null,
    newsRead: cited ? read.news_read : null }
}
