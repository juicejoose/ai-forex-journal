import { chartTime } from './marketChartData.js'

export function matches(row, price) {
  return price && chartTime(row?.open_time) === chartTime(price.open_time) &&
    chartTime(row?.close_time) === chartTime(price.close_time)
}

export function windowOf(rows) {
  return { start: rows[0].open_time, end: rows.at(-1).close_time, candle_count: rows.length, complete: true }
}

// Setup session rows refer to detailed catalog facts. Trade and earlier setup
// rows carry their own readings. Never infer missing details from chart prices.
export function historyFactors(row, facts) {
  if (!Array.isArray(row?.factors) || row.complete === false) return []
  return row.factors.filter(f => typeof f?.factor_id === 'string').map(factor => {
    const { factor_id, outcome, bullish_points, bearish_points } = factor
    const state = { factor_id, outcome, bullish_points, bearish_points }
    let detail = factor
    if (!detail.evidence && Array.isArray(facts) && row.candle_id) {
      const found = facts.filter(({ evidence }) =>
        evidence?.candle_id === row.candle_id && evidence.factor_id === factor_id)
      const result = found.length === 1 && found[0].evidence.result
      if (result && Object.keys(state).every(key => result[key] === state[key])) detail = result
    }
    const readings = detail.evidence
    if (!Array.isArray(readings) || !row.candle_id || readings.at(-1)?.candle_id !== row.candle_id ||
        !matches(row, readings.at(-1)) || !readings.every((reading, i) => {
          const open = chartTime(reading?.open_time)
          const close = chartTime(reading?.close_time)
          return reading?.complete !== false && open !== null && close !== null && open < close &&
            (!i || open >= chartTime(readings[i - 1].close_time))
        })) return state
    return detail
  })
}

// A saved history must partition the exact completed closes with no overlap or omissions.
export function scoreHistory(snapshot, rows, recent, blocks) {
  const end = chartTime(snapshot.data_through)
  const cutoff = chartTime(snapshot.cutoff_at)
  if (!Array.isArray(rows) || !rows.length || !Array.isArray(blocks) || blocks.length > 5 ||
      !Array.isArray(recent) || recent.length !== Math.min(30, rows.length) ||
      cutoff === null || end === null || end > cutoff || chartTime(rows.at(-1)?.close_time) !== end ||
      rows.some((row, i) => row?.complete === false || chartTime(row?.open_time) === null ||
        chartTime(row?.close_time) - chartTime(row.open_time) !== 4 * 3600 ||
        (i > 0 && chartTime(row.open_time) < chartTime(rows[i-1].close_time)))) return null
  const earlierCount = rows.length - recent.length
  if (!recent.every((row, i) => row?.complete !== false && matches(row, rows[earlierCount + i]))) return null
  let offset = 0
  for (const block of blocks) {
    if (!Number.isInteger(block?.count) || block.count < 1 || offset + block.count > earlierCount ||
        chartTime(block.first_close) !== chartTime(rows[offset].close_time) ||
        chartTime(block.last_close) !== chartTime(rows[offset + block.count - 1].close_time)) return null
    offset += block.count
  }
  return offset === earlierCount ? { recent, earlierCount, blocks } : null
}

export function addHistoryWindows(history, rows, add) {
  if (history.earlierCount) {
    add('earlier', 'Earlier scores', windowOf(rows.slice(0, history.earlierCount)),
      'The AI received summaries of these earlier closes in chronological groups, including average net and alignment counts.', true)
  }
  add('recent', 'Recent closes', windowOf(history.recent),
    'The AI received individual scores and factor points for these closes, with detailed indicators for up to the latest six.', true)
}
