import assert from 'node:assert/strict'
import test from 'node:test'
import { capturedZoneMatch, patternReading, savedZonePeriods } from '../src/reviewZoneComparison.js'

const through = '2026-10-23T09:00:00Z'
const event = { id: 'Z1-P7', kind: 'rejection', direction: 'bearish', close_time: '2026-10-23T05:00:00-04:00' }
const match = { event_id: event.id, kind: event.kind, direction: event.direction, relation: 'conflicts' }
const earlier = { ...event, id: 'Z1-P6', close_time: '2026-10-23T05:00:00Z' }
const before = { eligible_closes: 6, counts: { rejection: 2 }, per_100_closes: { rejection: 33.33 }, events: [] }
const during = {
  eligible_closes: 11, counts: { rejection: 2, breakout: 0 }, per_100_closes: { rejection: 18.18, breakout: 0 },
  events: [earlier, event],
}
const zone = { latest_match: match, patterns: { windows: { before_range: before, in_range: during } } }

test('compares the two saved periods in order with their own recorded rates', () => {
  const periods = savedZonePeriods(zone)
  assert.deepEqual(periods.map(p => [p.name, p.eligible_closes, patternReading(p, 'rejection')]), [
    ['Before range', 6, { count: 2, rate: 33.33 }],
    ['In range', 11, { count: 2, rate: 18.18 }],
  ])
  assert.equal(before.name, undefined)
})

test('a zero frequency differs from missing or ineligible evidence', () => {
  assert.deepEqual(patternReading(during, 'breakout'), { count: 0, rate: 0 })
  assert.equal(patternReading({ ...during, eligible_closes: 0 }, 'breakout'), null)
  assert.equal(patternReading({ eligible_closes: 0, counts: null, per_100_closes: null }, 'rejection'), null)
  assert.equal(patternReading(during, 'retest_held'), null)
  assert.equal(patternReading({ ...during, per_100_closes: { rejection: NaN } }, 'rejection'), null)
})

test('keeps the saved relation for the proposed direction at the exact completed close', () => {
  assert.deepEqual(capturedZoneMatch(zone, through), match)
  const supporting = { ...match, relation: 'supports' }
  assert.deepEqual(capturedZoneMatch({ ...zone, latest_match: supporting }, through), supporting)
})

test('a historical or mismatched reaction cannot become a directional match at capture', () => {
  for (const latest_match of [null, { ...match, event_id: earlier.id }, { ...match, event_id: 'Z2-P7' },
    { ...match, direction: 'bullish' }, { ...match, kind: 'breakout' }, { ...match, relation: 'context' }]) {
    assert.equal(capturedZoneMatch({ ...zone, latest_match }, through), null)
  }
  assert.equal(capturedZoneMatch(zone, '2026-10-23T13:00:00Z'), null)
  assert.equal(capturedZoneMatch(zone, null), null)
  assert.equal(capturedZoneMatch({ ...zone, patterns: {} }, through), null)
})

test('only confirmed directional patterns qualify, even if an invalidation has a direction', () => {
  for (const kind of ['breakout', 'retest_held', 'retest_invalidated']) {
    const latest_match = { ...match, kind }
    const in_range = { ...during, events: [{ ...event, kind }] }
    const saved = { latest_match, patterns: { windows: { in_range } } }
    assert.deepEqual(capturedZoneMatch(saved, through), kind === 'retest_invalidated' ? null : latest_match)
  }
})
