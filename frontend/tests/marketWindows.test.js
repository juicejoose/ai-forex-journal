import test from 'node:test'
import assert from 'node:assert/strict'
import { marketWindows } from '../src/marketWindows.js'
import { chartTime } from '../src/marketChartData.js'

// Three complete NY trading weeks ending Dec 24, Dec 31 and Jan 8, then Monday.
// Dec 25 and Jan 1 are broker closures. Monday's range uses Friday's ATR.
function sample() {
  const closed = []
  for (const day of [21, 22, 23, 24, 28, 29, 30, 31, 35, 36, 37, 38, 39, 42]) {
    const time = i => new Date(Date.UTC(2026, 11, day - 1, 22 + i * 4)).toISOString()
    for (let i = 0; i < 6; i++) closed.push({
      open_time: time(i), close_time: time(i + 1), open: 1.1, close: 1.1, high: 1.101, low: 1.099,
    })
  }
  closed[23].close = 1.0995
  closed[47].close = 1.0997
  const period = (first, last) => ({ start: closed[first].open_time, end: closed[last].close_time,
    open: 1.1, high: 1.101, low: 1.099, close: closed[last].close })
  const market = {
    through: closed.at(-1).close_time,
    daily: { direction: 'mixed', periods: [period(66, 71), period(72, 77), period(78, 83)] },
    weekly: { direction: 'rising', periods: [period(0, 23), period(24, 47), period(48, 77)] },
    volatility: { bars: closed.length, atr_pips: 20, prior_mean_pips: 20, ratio: 1 },
    structure: { range_check: { ...period(78, 83), baseline_end: closed[77].close_time,
      bars: 6, possible_range: true, range_pips: 20, limit_pips: 40, prior_atr_pips: 20 } },
  }
  const weighting = { components: [{ key: 'weekly', direction: 'rising', points: -3, weight: 3 },
    { key: 'daily', direction: 'mixed', points: 0, weight: 7 }] }
  return { snapshot: { source_candles: closed }, closed, market, weighting, missing: [] }
}

const windows = data => Object.fromEntries(marketWindows(data).map(row => [row.id, row]))

test('higher timeframe boundaries follow saved periods across holiday weeks and end before the latest H4', () => {
  const data = sample()
  const { weekly, daily } = windows(data)
  assert.deepEqual(weekly.segments, [{ first: 0, last: 23 }, { first: 24, last: 47 }, { first: 48, last: 77 }])
  assert.deepEqual(weekly.markers.map(m => m.time), [23, 47, 77].map(i => chartTime(data.closed[i].open_time)))
  assert.deepEqual([weekly.first, weekly.last, weekly.role, weekly.note], [0, 77, 'Scored', 'Rising · -3 pts'])
  assert.deepEqual([daily.first, daily.last, daily.role, daily.note], [66, 83, 'Scored', 'Mixed · 0 pts'])
  assert.deepEqual(data.missing, [])
  assert.ok(marketWindows({ ...data, weighting: undefined }).every(row => row.role === 'Context'))
  assert.deepEqual(marketWindows({ ...data, market: null }), [])
})

test('short histories and mismatched saved directions cannot earn higher timeframe points', () => {
  const data = sample()
  data.market.daily.periods.shift()
  data.weighting.components[0].direction = 'falling'
  const { daily, weekly } = windows(data)
  assert.equal(daily.role, 'Context')
  assert.equal(daily.note, 'Incomplete')
  assert.equal(weekly.role, 'Context')
  assert.doesNotMatch(weekly.note, /pts/)
})

test('ATR14 spans the saved Wilder history and compares the prior 20 readings without the latest', () => {
  const data = sample()
  data.market.volatility.bars = 35
  const rows = windows(data)
  assert.deepEqual([rows.volatility.first, rows.volatility.last], [49, 83])
  assert.deepEqual([rows['atr-prior'].first, rows['atr-prior'].last], [63, 82])
  assert.equal(rows.volatility.role, 'Context')
  data.market.volatility.bars = 34
  assert.ok(!windows(data)['atr-prior'])
  data.snapshot.source_candles = data.closed.slice(-33)
  assert.ok(!windows(data).volatility)
})

test('consolidation only shades the last six H4s, with a separate pre-weekend baseline marker', () => {
  const data = sample()
  const { consolidation } = windows(data)
  assert.deepEqual([consolidation.first, consolidation.last], [78, 83])
  assert.equal(consolidation.markers[0].time, chartTime(data.closed[77].open_time))
  assert.deepEqual(consolidation.band, { kind: 'range', label: 'H4 range', lower: 1.099, upper: 1.101 })
  assert.equal(consolidation.role, 'Context')
  data.market.structure.range_check.baseline_end = data.closed[78].close_time
  assert.ok(!windows(data).consolidation)
})

test('inconsistent closes, ranges and period boundaries are reported and never relocated', () => {
  const data = sample()
  data.market.weekly.periods[2].start = data.closed[47].open_time
  data.market.daily.periods.at(-1).close += 0.0001
  data.market.structure.range_check.high = 1.102
  const rows = windows(data)
  assert.ok(!rows.weekly && !rows.daily && !rows.consolidation)
  assert.deepEqual(data.missing, ['Daily closes', 'Weekly closes', 'Consolidation'])
})
