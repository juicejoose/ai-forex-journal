import { chartTime } from './marketChartData.js'

export function matches(row, price) {
  return price && chartTime(row?.open_time) === chartTime(price.open_time) &&
    chartTime(row?.close_time) === chartTime(price.close_time)
}

export function windowOf(rows) {
  return { start: rows[0].open_time, end: rows.at(-1).close_time, candle_count: rows.length, complete: true }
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
