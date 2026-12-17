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

// Reuse an interrupted request only while it refers to the same score evidence.
export function assessmentRequest(previous, start, reconstructionKey) {
  if (previous?.range_start === start && previous?.reconstruction_key === reconstructionKey) return previous
  return { request_id: crypto.randomUUID(), range_start: start,
    ...(reconstructionKey ? { reconstruction_key: reconstructionKey } : {}) }
}
