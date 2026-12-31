import { chartTime } from './marketChartData.js'

const kinds = { touch:'Edge touch', penetration:'Penetration', full_span:'Full span', line_cross:'Line cross' }

export function savedTesting(history) {
  const testing = history?.testing
  return testing?.version === 'zone_testing_v1' && Array.isArray(testing.candles) ? testing : null
}

export function testLabel(test) {
  return kinds[test.kind] ?? 'Unknown'
}

export function overlapLabel(test) {
  if (!Number.isFinite(test.overlap_pips) || !Number.isFinite(test.overlap_percent)) return 'Single price'
  const percent = Number(test.overlap_percent.toFixed(1))
  return `${test.overlap_pips.toFixed(1)} pips · ${percent}%`
}

// Keep chart text tied to the individual completed bar. A visit can become sustained
// later, but the first two candles must keep their original descriptions.
export function zoneTestsByCandle(zones, model) {
  const notes = new Map()
  if (!zones?.length || model.endIndex < 0) return notes
  const rows = new Map(model.rows.slice(0, model.endIndex + 1).map(row => [row.time, row.candle]))
  for (const zone of zones) {
    const testing = savedTesting(zone.history)
    if (!testing) continue
    const start = chartTime(zone.history.coverage_start)
    const end = chartTime(zone.history.coverage_end)
    if (start === null || end === null) continue
    for (const test of testing.candles) {
      const time = chartTime(test.open_time)
      const close = chartTime(test.close_time)
      const candle = rows.get(time)
      if (!candle || candle.complete === false || close === null || time < start || close > end ||
          chartTime(candle.close_time) !== close || ['after_exit','after_review','forming'].includes(candle.timeline_phase)) continue
      if (!notes.has(time)) notes.set(time, [])
      const duration = test.sustained ? 'Sustained testing' : 'Testing'
      notes.get(time).push(`${zone.label} · ${testLabel(test)} · ${overlapLabel(test)} · ${duration} H4 #${test.index_in_visit}`)
    }
  }
  return notes
}
