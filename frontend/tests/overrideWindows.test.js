import test from 'node:test'
import assert from 'node:assert/strict'
import { overrideWindows } from '../src/overrideWindows.js'

const at = hour => new Date(Date.UTC(2026, 9, 16, 9 + hour)).toISOString()

function example(trade = false) {
  // Warmup, Friday and the first three closes after the weekend.
  const closed = [0, 4, 8, 60, 64, 68].map((hour, i) => ({
    open_time: at(hour), close_time: at(hour + 4), close: [1.14, 1.13, 1.12, 1.09, 1.11, 1.13][i],
  }))
  const scored = closed.slice(1).map((row, i) => ({ ...row, net_score: [1, 2, -3, -4, -2][i] }))
  const snapshot = { data_through: at(72), cutoff_at: at(73), zones: [] }
  const review = {}
  if (trade) {
    snapshot.trade = { entry_at: at(6) }
    snapshot.full_trade = { candles: scored }
  } else {
    const full = { start: at(4), end: at(72), candle_count: 5 }
    review.score_context = { full, custom: { ...full, start: at(68), candle_count: 1 } }
    snapshot.full_setup_score = { candles: scored }
  }
  const market = { structure: { breaks: [{ kind: 'choch', break_close: at(68), direction: 'down', close: 1.11 }] } }
  const overrides = { recent: scored.slice(-3).map(({ close_time, net_score }) => ({ close_time, net_score })),
    opposing_choch_at: at(68), critical_zones: [], triggers: ['opposing_choch', 'two_closes', 'three_closes'],
    one_step: 'supported' }
  return { review, snapshot, closed, market, weighting: { side: 'long', max_points: 5, overrides }, missing: [] }
}

test('trade and setup safeguards use the saved score tail even with a one-candle custom range', () => {
  for (const trade of [true, false]) {
    const data = example(trade)
    const rows = overrideWindows(data)
    assert.deepEqual(rows.map(row => [row.id, row.first, row.last]), [
      ['override-opposing_choch', 4, 5], ['override-two_closes', 4, 5], ['override-three_closes', 3, 5],
    ])
    assert.ok(rows.every(row => row.role === 'Override' && row.note === 'Matched'))
    assert.equal(rows[0].markers[0].time, Date.parse(at(64)) / 1000)
    assert.match(rows[2].detail, /-3 → -4 → -2/)
    assert.deepEqual(data.missing, [])
  }
})

test('one saved close supports a CHoCH check only and an ineligible baseline cannot move', () => {
  const data = example(true)
  const rules = data.weighting.overrides
  Object.assign(rules, { recent: rules.recent.slice(-1), one_step: null, triggers: [], opposing_choch_at: null })
  const rows = overrideWindows(data)
  assert.deepEqual(rows.map(row => [row.id, row.first, row.note]), [['override-opposing_choch', 5, 'No match']])
  assert.match(rows[0].detail, /ineligible/)
  rules.recent = []
  assert.deepEqual(overrideWindows(data), [])
})

test('unmatched, stale and noncontiguous scores never highlight substitute candles', () => {
  for (const change of [
    data => { data.weighting.overrides.recent[0].close_time = at(12) },
    data => { data.weighting.overrides.recent[2].net_score = -1 },
    data => { data.snapshot.trade.entry_at = at(70) },
    data => { data.snapshot.data_through = at(68) },
  ]) {
    const data = example(true)
    change(data)
    assert.deepEqual(overrideWindows(data), [])
    assert.ok(data.missing.length)
  }
  const data = example()
  data.market.structure.breaks[0].direction = 'up'
  assert.deepEqual(overrideWindows(data).map(row => row.first), [4, 3])
  assert.ok(data.missing.length)
})

function critical(trade) {
  const data = example(trade)
  const zone = { id: 'Z1', critical: true, label: 'Level', kind: 'support', lower: '1.10', upper: '1.12',
    origin_at: at(4), observed_at: at(8) }
  const state = { id: zone.id, lower: zone.lower, upper: zone.upper, status: 'reclaimed',
    broken_at: at(64), break_close: '1.09', reclaimed_at: at(72), reclaim_close: '1.13' }
  data.snapshot.zones = [zone]
  Object.assign(data.weighting.overrides, { recent: [], opposing_choch_at: null, triggers: [], critical_zones: [state] })
  return { data, zone, state }
}

test('a critical level checks only scored closes strictly after the later of observation and origin', () => {
  for (const trade of [true, false]) {
    const { data, zone } = critical(trade)
    const [row] = overrideWindows(data)
    assert.deepEqual([row.first, row.last, row.band.lower, row.note], [2, 5, 1.1, 'Reclaimed'])
    assert.deepEqual(row.markers.map(m => m.time), [at(60), at(68)].map(time => Date.parse(time) / 1000))
    zone.origin_at = at(12)
    assert.equal(overrideWindows(data)[0].first, 3)
    zone.observed_at = null
    zone.origin_at = null
    assert.equal(overrideWindows(data)[0].first, 1)
  }
})

test('critical resistance, pending checks, stale levels and inconsistent event prices', () => {
  const { data, zone, state } = critical(true)
  data.weighting.side = 'short'
  zone.kind = 'resistance'
  Object.assign(state, { status: 'broken', broken_at: at(72), break_close: '1.13', reclaimed_at: null })
  data.weighting.overrides.triggers = ['critical_zone']
  assert.equal(overrideWindows(data)[0].markers[0].position, 'aboveBar')
  state.break_close = '1.14'
  assert.deepEqual(overrideWindows(data), [])
  state.break_close = '1.13'
  zone.upper = '1.14'
  assert.deepEqual(overrideWindows(data), [])
  assert.ok(data.missing.length)
  state.status = 'pending'
  data.missing = []
  assert.deepEqual(overrideWindows(data), [])
  assert.deepEqual(data.missing, [])
})
