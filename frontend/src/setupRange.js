import { chartTime } from './marketChartData.js'

// Group by opening date in New York so the device timezone cannot shift the origin.
const day = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: 'short', day: 'numeric',
})
const label = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric',
})

export const rangeDay = time => day.format(new Date(time))
export const rangeLabel = time => label.format(new Date(time))

export function rangeChoices(candles) {
  const days = new Map()
  for (const { open_time: time } of candles) {
    const date = rangeDay(time)
    if (!days.has(date)) days.set(date, [])
    days.get(date).push(time)
  }
  return days
}

// Python owns all scoring. Select the matching rows for the evidence table.
export function setupRange(candles, summaries, origin) {
  if (!candles?.length) return null
  const index = candles.findIndex(row => row.open_time === origin)
  const rows = candles.slice(index < 0 ? -1 : index)
  const start = rows[0].open_time
  const summary = summaries?.[start]
  if (summary?.candle_count !== rows.length) return null
  return { start, end: rows.at(-1).close_time, summary, candles: rows }
}

// A review stores the averages separately. Never fill gaps with the current chart
// or a newer reconstruction of an older setup.
export function savedRangeCandles(snapshot, context) {
  const score = context?.custom
  const end = chartTime(score?.end)
  const cutoff = chartTime(snapshot.cutoff_at)
  const count = score?.candle_count
  if (score?.complete !== true || score.direction === 'insufficient_data' ||
      !Number.isFinite(score.net_score) || !Number.isInteger(count) || count < 1 ||
      end === null || cutoff === null || end !== chartTime(snapshot.data_through) || end > cutoff) return []
  const source = context.source === 'captured' ? snapshot.full_setup_score?.candles : snapshot.rule_evaluation?.candles
  if (!Array.isArray(source) || count > source.length) return []
  const rows = source.slice(-count)
  if (chartTime(rows[0]?.open_time) !== chartTime(score.start) || chartTime(rows.at(-1)?.close_time) !== end) return []
  let previous = null
  for (const row of rows) {
    const start = chartTime(row?.open_time)
    const close = chartTime(row?.close_time)
    if (start === null || close === null || close - start !== 4 * 3600 || (previous !== null && start < previous) ||
        row.complete === false || row.direction === 'insufficient_data' ||
        ![row.net_score, row.bullish_points, row.bearish_points].every(Number.isFinite)) return []
    previous = close
  }
  return rows
}

// Reuse an interrupted request only while it refers to the same score evidence.
export function assessmentRequest(previous, start, reconstructionKey) {
  if (previous?.range_start === start && previous?.reconstruction_key === reconstructionKey) return previous
  return { request_id: crypto.randomUUID(), range_start: start,
    ...(reconstructionKey ? { reconstruction_key: reconstructionKey } : {}) }
}
