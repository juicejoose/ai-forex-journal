import test from 'node:test'
import assert from 'node:assert/strict'
import { assessmentTimeline } from '../src/assessmentTimeline.js'
import { reactionWindows } from '../src/reactionWindows.js'

const at = n => new Date(Date.UTC(2026, 9, 18, 21 + 4*n)).toISOString()
const price = n => ({ open_time: at(n), close_time: at(n + 1), open: 1.12, high: 1.14,
  low: 1.105, close: n === 0 ? 1.11 : 1.13 })

function sample(trade = false, age = 2) {
  const closed = Array.from({ length: age + 2 }, (_, i) => price(i))
  const n = closed.length - 1
  const event = (i, id, kind) => ({ id, kind, direction: 'bullish', ...price(i), evidence: [price(i-1), price(i)] })
  const breakout = event(1, 'B', 'breakout')
  const held = { ...event(n, 'H', 'retest_held'), breakout_id: 'B' }
  const end = at(n+1)
  const zone = { id: 'Z', label: 'Ceiling', lower: '1.11', upper: '1.12', kind: 'resistance',
    patterns: { status: 'covered', events: [breakout, held], windows: { saved: { events: [breakout, held] } } },
    history: { coverage_start: at(0), coverage_end: end } }
  const evidence = { [trade ? 'zone_id' : 'pattern_zone_id']: 'Z', pattern_event: held }
  const snapshot = { data_through: end, cutoff_at: end, source_candles: [...closed, price(n+1)], zones: [zone],
    catalog: { facts: [{ id: 'F', role: 'supports', evidence }, { id: 'H', evidence: { zone } }] } }
  const review = {}
  if (trade) {
    snapshot.trade = { entry_at: at(n), direction: 'long' }
    snapshot.covers_latest_close = true
    snapshot.catalog.readout = { hold_closes: 1, price_action: { status: 'supports', matches: [
      { zone_id: 'Z', event_id: held.id, kind: held.kind, direction: held.direction },
    ] } }
  } else review.score_context = { zone_reviews: { Z: zone } }
  const weighting = { components: [{ key: 'zones', points: 15, event: held.kind, fact_ids: ['F'] }] }
  return { review, snapshot, closed, weighting, missing: [], zone, held, breakout }
}

test('a held retest shows its earlier breakout, through the sixth subsequent close, only scored on Overall', () => {
  for (const trade of [true, false]) {
    const { review, snapshot, weighting } = sample(trade, 6)
    for (const tab of ['overall','market','strategy']) {
      const { rows, candles } = assessmentTimeline(review, snapshot, tab, null, weighting)
      const reaction = rows.find(row => row.id === 'reaction-F')
      assert.deepEqual([reaction.first, reaction.last, reaction.band.end], [0,7,7])
      assert.equal(reaction.role, tab === 'overall' ? 'Scored' : 'Context')
      assert.deepEqual(reaction.markers.map(m => m.time), [1,7].map(i => Date.parse(at(i))/1000))
      assert.equal(candles.at(-1).close_time, snapshot.data_through)
      assert.deepEqual(rows.find(row => row.id === 'zone-Z').markers.map(m => m.shape), ['square','arrowUp'])
    }
  }
})

test('only verified candle pairs in the covered history produce reaction markers', () => {
  for (const change of [
    data => { data.held.evidence[0].close = 1.14 },
    data => { data.held.evidence[1].high = 1.15 },
    data => { data.held.close_time = at(50) },
    data => { data.breakout.close_time = at(12) },
    data => { data.weighting.components[0].fact_ids.push('missing') },
  ]) {
    const data = sample()
    change(data)
    assert.deepEqual(reactionWindows(data), [])
  }
  assert.deepEqual(reactionWindows(sample(false, 7)), [])
  const data = sample()
  data.zone.history.coverage_end = at(3)
  const { rows } = assessmentTimeline(data.review, data.snapshot, 'market')
  assert.deepEqual(rows.find(row => row.id === 'zone-Z').markers.map(m => m.shape), ['square'])
  assert.ok(!rows.some(row => row.id === 'reaction-F'))
})

test('a weaker rejection remains context and a verified no-match close differs from missing evidence', () => {
  const data = sample()
  data.held.kind = 'rejection'
  data.weighting.components[0].fact_ids = []
  const [row] = reactionWindows(data)
  assert.deepEqual([row.first, row.last, row.role], [2,3,'Context'])
  data.snapshot.catalog.facts = []
  data.weighting.components[0] = { key: 'zones', event: 'no_match', points: 0 }
  const [none] = reactionWindows(data)
  assert.deepEqual([none.first, none.last, none.role], [3,3,'Scored'])
  data.zone.patterns.status = 'not_requested'
  assert.deepEqual(reactionWindows(data), [])
})
