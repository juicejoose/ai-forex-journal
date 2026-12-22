import assert from 'node:assert/strict'
import test from 'node:test'
import { patternReading, savedZonePeriods, tradeZoneNotice, tradeZoneReading } from '../src/reviewZoneComparison.js'

const entry = '2026-10-23T05:00:00Z'
const through = '2026-10-23T09:00:00Z'

function fixture() {
  const event = { id: 'Z1-P2', direction: 'bearish', kind: 'rejection', close_time: '2026-10-23T05:00:00-04:00' }
  const zone = {
    id: 'Z1', history: { status: 'covered' },
    patterns: { windows: {
      through_entry: { eligible_closes: 4, counts: { rejection: 1 }, per_100_closes: { rejection: 25 },
        events: [{ ...event, id: 'Z1-P1', close_time: entry }] },
      since_entry: { eligible_closes: 1, counts: { rejection: 1 }, per_100_closes: { rejection: 100 },
        events: [event] },
    } },
  }
  const saved = { zone_id: zone.id, event_id: event.id, kind: event.kind, direction: event.direction }
  const fact = { role: 'supports', evidence: { zone_id: zone.id, pattern_event: { ...event } } }
  const price = { status: 'mixed', matches: [{ ...saved, zone_id: 'Z2', event_id: 'Z2-P2' }, saved] }
  const snapshot = {
    trade: { direction: 'short', entry_at: entry }, data_through: through, cutoff_at: '2026-10-23T10:00:00Z',
    covers_latest_close: true, catalog: { readout: { hold_closes: 1, price_action: price }, facts: [fact] },
  }
  return { zone, snapshot, fact, saved, event, price }
}

test('trade windows preserve the entry boundary, saved counts and rates', () => {
  const { zone } = fixture()
  const [before, after] = savedZonePeriods(zone, true)
  assert.equal(before.name, 'Through entry')
  assert.equal(before.events[0].close_time, entry)
  assert.equal(after.name, 'Since entry')
  assert.deepEqual(patternReading(before, 'rejection'), { count: 1, rate: 25 })
  assert.deepEqual(patternReading(after, 'rejection'), { count: 1, rate: 100 })
})

test('a mixed trade uses the role saved for each zone and the exact close', () => {
  const { zone, snapshot, saved, fact } = fixture()
  assert.deepEqual(tradeZoneReading(zone, snapshot).match, { ...saved, relation: 'supports' })
  snapshot.trade.direction = 'long'
  fact.role = 'conflicts'
  assert.deepEqual(tradeZoneReading(zone, snapshot).match, { ...saved, relation: 'conflicts' })
  assert.equal(saved.relation, undefined)
})

test('missing or mismatched current evidence cannot promote an old reaction', () => {
  for (const change of [
    ({ saved }) => { saved.zone_id = 'Z3' },
    ({ saved }) => { saved.event_id = 'Z1-P1' },
    ({ saved }) => { saved.direction = 'bullish' },
    ({ fact }) => { fact.role = 'context' },
    ({ fact }) => { fact.evidence.zone_id = 'Z3' },
    ({ fact }) => { fact.evidence.pattern_event.close_time = entry },
    ({ event }) => { event.close_time = entry },
    ({ price }) => { price.matches = [] },
    ({ price }) => { price.status = 'no_match' },
    ({ saved, fact, event }) => { saved.kind = fact.evidence.pattern_event.kind = event.kind = 'retest_invalidated' },
  ]) {
    const sample = fixture()
    change(sample)
    assert.equal(tradeZoneReading(sample.zone, sample.snapshot).match, undefined)
  }
})

test('awaiting a close, a missing scheduled close and an invalid time window stay distinct', () => {
  const { zone, snapshot } = fixture()
  const read = () => tradeZoneReading(zone, snapshot)
  snapshot.catalog.readout.hold_closes = 0
  assert.deepEqual(read(), { message: 'Awaiting first close' })
  snapshot.catalog.readout.hold_closes = 1
  snapshot.covers_latest_close = false
  assert.deepEqual(read(), { message: 'Latest close unavailable' })
  snapshot.covers_latest_close = true
  snapshot.trade.entry_at = through
  assert.equal(read().match, undefined)
  snapshot.trade.entry_at = entry
  snapshot.cutoff_at = entry
  assert.equal(read().match, undefined)
})

test('position only, limited coverage and no eligible closes remain explicit', () => {
  const { zone, snapshot, price } = fixture()
  zone.history.status = 'not_requested'
  assert.deepEqual(tradeZoneReading(zone, snapshot), { message: 'Position only' })
  zone.history.status = 'partial_history'
  price.matches = []
  assert.deepEqual(tradeZoneReading(zone, snapshot), { message: 'Limited history' })
  zone.patterns.windows.since_entry.eligible_closes = 0
  assert.deepEqual(tradeZoneReading(zone, snapshot), { message: 'No eligible closes' })
})

test('distinguishes corrections, later zones and review annotations from entry levels', () => {
  const { zone, snapshot } = fixture()
  assert.equal(tradeZoneNotice(zone, snapshot), null)
  zone.provenance = 'entry_correction'
  assert.match(tradeZoneNotice(zone, snapshot), /Corrected after entry/)
  zone.provenance = 'trade_edit'
  assert.match(tradeZoneNotice(zone, snapshot), /Added after entry/)
  snapshot.zone_source = 'review_annotations'
  assert.match(tradeZoneNotice(zone, snapshot), /review only/)
})
