import assert from 'node:assert/strict'
import test from 'node:test'
import { chartTime } from '../src/marketChartData.js'
import { draftBands, savedSetupBands } from '../src/setupDrawing.js'
import { allZoneMarkers, zoneChartMarkers } from '../src/setupHistory.js'
import { roleBands, roleColor } from '../src/zoneRoleChart.js'

const time = i => new Date(Date.parse('2026-10-19T21:00:00Z') + i * 4 * 3600000).toISOString()
const candle = i => ({ open_time: time(i), close_time: time(i + 1) })
const rows = Array.from({ length: 11 }, (_, i) => ({ time: chartTime(time(i)), candle: candle(i) }))
const broken = { ...candle(1), kind: 'break', state: 'potential', role: 'resistance' }
const held = { ...candle(3), kind: 'held_retest', state: 'confirmed', role: 'resistance' }
const rejection = { ...candle(5), kind: 'rejection', state: 'confirmed', role: 'resistance' }
const floor = {
  label: 'Floor', id: 'Z1', kind: 'support', lower: '1.10000', upper: '1.10100',
  history: { coverage_start: time(0), coverage_end: time(10), events: [] },
  role_history: { version: 'zone_roles_v1', original_role: 'support', status: 'covered',
    state: 'confirmed', role: 'resistance', events: [broken, held, rejection] },
  patterns: { events: [{ ...candle(1), kind: 'breakout', direction: 'bearish' },
    { ...candle(3), kind: 'retest_held', direction: 'bearish' }] },
}

test('role bands change only after the break and retest closes, never over earlier prices', () => {
  const before = structuredClone(floor)
  for (const buildBands of [draftBands, savedSetupBands]) {
    const bands = roleBands(buildBands([floor], rows), [floor], rows)
    assert.deepEqual(bands.map(b => [b.start, b.end, b.state, b.kind, b.color, b.referenceOnly]), [
      [0, 1, 'original', 'support', '#249c79', false],
      [2, 3, 'potential', 'resistance', '#d8a64b', true],
      [4, 9, 'confirmed', 'resistance', '#d65e70', false],
      [10, 10, 'unknown', 'support', '#84949d', true],
    ])
    const clipped = rows.slice(4, 8)
    const visible = roleBands(buildBands([floor], clipped), [floor], clipped)
    assert.equal(visible.length, 1)
    assert.equal(visible[0].kind, 'resistance')
    assert.equal(visible[0].start, 0)
    assert.equal(visible[0].end, 3)
  }
  assert.deepEqual(floor, before)
})

test('legacy and unobserved trade bands are unchanged and never take roles from a linked setup', () => {
  const bands = draftBands([floor], rows)
  assert.deepEqual(roleBands(bands, [], rows), bands)
  assert.deepEqual(roleBands(bands, [{ ...floor, role_history: null }], rows), bands)
  assert.deepEqual(roleBands(bands, [{ ...floor, role_history: { version: 'other' } }], rows), bands)
  assert.deepEqual(roleBands(bands, [{ ...floor, label: 'Elsewhere' }], rows), bands)
})

test('reclaims, missing data and incomplete bars cannot silently confirm a role', () => {
  const level = { ...floor, role_history: { ...floor.role_history, initial_state: 'unknown',
    events: [broken, { ...candle(2), role: 'support', kind: 'reclaim', state: 'reclaimed' },
      { ...candle(7), kind: 'gap', state: 'unknown', role: null }] } }
  const partial = structuredClone(rows)
  partial[4].candle.complete = false
  partial[5].candle.timeline_phase = 'after_exit'
  partial[6].candle.timeline_phase = 'after_review'
  const bands = roleBands(draftBands([level], partial), [level], partial)
  assert.deepEqual(bands.map(b => [b.start, b.end, b.state]), [
    [0, 1, 'unknown'], [2, 2, 'potential'], [3, 3, 'reclaimed'], [4, 10, 'unknown'],
  ])
})

test('role labels share scored markers and preserve later tests in single and all-zone views', () => {
  const markers = zoneChartMarkers(floor, rows, false, true)
  assert.deepEqual(markers.map(m => m.text), [
    'Zone history', 'BRK · Break below support · Potential resistance',
    'RT · Held retest · Confirmed resistance', 'Resistance rejection',
  ])
  assert.deepEqual(markers.slice(1).map(m => m.shape), ['arrowDown', 'arrowDown', 'square'])
  assert.deepEqual(zoneChartMarkers(floor, rows, false, false).map(m => m.text), ['Zone history'])
  const late = { ...floor, label: 'Other', id: 'Z2', patterns: { events: [] },
    role_history: { ...floor.role_history, events: [broken, { ...held, ...candle(8), kind: 'late_retest' }] } }
  const all = allZoneMarkers([floor, late], { rows, endIndex: 9 }, false, true)
  assert.deepEqual(all.byTime.get(rows[8].time), ['Z2 · Other · Late retest · Confirmed resistance'])
  assert.deepEqual(all.byTime.get(rows[5].time), ['Z1 · Floor · Resistance rejection'])
  assert.equal(all.byTime.get(rows[1].time).length, 2)
  assert.equal(roleColor(broken), '#d8a64b')
})

test('role markers require an exact saved candle and stop at cutoff or exit', () => {
  const level = { ...floor, patterns: null, role_history: { ...floor.role_history, events: [
    { ...broken, close_time: time(3) }, held, rejection, { ...rejection, ...candle(10) },
  ] } }
  const later = structuredClone(rows)
  later[3].candle.complete = false
  later[5].candle.timeline_phase = 'after_exit'
  assert.deepEqual(zoneChartMarkers(level, later, false, true).map(m => m.text), ['Zone history'])
})
