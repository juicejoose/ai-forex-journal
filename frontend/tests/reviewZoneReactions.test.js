import test from 'node:test'
import assert from 'node:assert/strict'
import { hasZoneReactions, zoneReactions } from '../src/reviewZoneReactions.js'

const close = '2026-10-12T17:00:00Z'
const earlier = '2026-10-12T13:00:00Z'
const later = '2026-10-12T21:00:00Z'
const zone = { id: 'Z1', label: 'Weekly floor', patterns: { status: 'covered' } }
const event = { id: 'E1', kind: 'rejection', direction: 'bullish', close_time: close }
const fact = { id: 'F1', role: 'supports', evidence: { pattern_zone_id: zone.id, pattern_event: event } }
const setup = { data_through: close, cutoff_at: close, zones: [zone], catalog: { facts: [fact] } }
const trade = {
  ...setup, trade: { entry_at: earlier }, covers_latest_close: true,
  catalog: {
    facts: [{ ...fact, evidence: { zone_id: zone.id, pattern_event: event } }],
    readout: { hold_closes: 1, price_action: { status: 'supports', matches: [
      { zone_id: zone.id, event_id: event.id, kind: event.kind, direction: event.direction },
    ] } },
  },
}
const weight = part => ({ components: [{ key: 'zones', ...part }] })

test('saved matches keep their own side and only the saved strongest IDs contribute', () => {
  const other = { id: 'F2', role: 'conflicts', evidence: {
    pattern_zone_id: 'Z2', pattern_event: { ...event, id: 'E2', kind: 'breakout', direction: 'bearish' },
  } }
  const snapshot = { ...setup, zones: [zone, { ...zone, id: 'Z2', label: 'Ceiling' }], catalog: { facts: [fact, other] } }
  const result = zoneReactions({}, snapshot, weight({ fact_ids: ['F1'] }))
  assert.deepEqual(result.matches.map(m => [m.label, m.event.direction, m.role, m.scored]), [
    ['Weekly floor', 'bullish', 'supports', true], ['Ceiling', 'bearish', 'conflicts', false],
  ])
  assert.equal(zoneReactions({}, snapshot).matches[0].scored, null)
  const tied = zoneReactions({}, snapshot, weight({ fact_ids: ['F1', 'F2'], event: 'opposed' }))
  assert.equal(tied.opposed, true)
  assert.deepEqual(tied.matches.map(m => m.scored), [true, true])
})

test('earlier, later, invalidated, context and unverified setup events do not qualify', () => {
  for (const change of [{ close_time: earlier }, { close_time: later }, { kind: 'retest_invalidated' }, { direction: null }]) {
    const modified = { ...fact, evidence: { ...fact.evidence, pattern_event: { ...event, ...change } } }
    assert.equal(zoneReactions({}, { ...setup, catalog: { facts: [modified] } }).matches.length, 0)
  }
  assert.equal(zoneReactions({}, { ...setup, catalog: { facts: [{ ...fact, role: 'context' }] } }).matches.length, 0)
  assert.equal(zoneReactions({}, { ...setup, cutoff_at: earlier }).matches.length, 0)
  assert.match(zoneReactions({}, setup, weight({ fact_ids: ['missing'] })).message, /verified/)
})

test('trade reactions require a completed in-trade close with a matching readout', () => {
  assert.equal(zoneReactions({}, trade).matches[0].label, zone.label)
  for (const change of [{ trade: { entry_at: close } }, { covers_latest_close: false }]) {
    assert.equal(zoneReactions({}, { ...trade, ...change }).matches.length, 0)
  }
  const pending = { ...trade, catalog: { ...trade.catalog, readout: { hold_closes: 0 } } }
  assert.match(zoneReactions({}, pending).message, /Awaiting/)
  const missing = { ...trade, catalog: { ...trade.catalog, readout: { hold_closes: 1 } } }
  assert.equal(zoneReactions({}, missing).matches.length, 0)
})

test('no match, limited history and absent zones are distinct', () => {
  const snapshot = { ...setup, catalog: { facts: [] } }
  assert.match(zoneReactions({}, snapshot).message, /No qualifying/)
  const limited = { ...snapshot, zones: [{ ...zone, patterns: { status: 'not_requested' } }] }
  assert.match(zoneReactions({}, limited).message, /insufficient/)
  assert.equal(hasZoneReactions({}, limited), true)
  assert.equal(hasZoneReactions({}, { zones: [] }), false)
  assert.equal(hasZoneReactions({}, { zones: [] }, weight({ points: null })), true)
})
