import assert from 'node:assert/strict'
import test from 'node:test'
import { assessmentInputs, overallEvidence } from '../src/assessmentInputs.js'
import { assessmentTimeline } from '../src/assessmentTimeline.js'
import { savedMarketContext } from '../src/reviewMarketContext.js'
import { verdictGroups } from '../src/verdictGroups.js'

const time = n => new Date(Date.UTC(2026, 9, 18, 21 + 4*n)).toISOString()
function sample(trade = false) {
  const rows = Array.from({ length: 22 }, (_, i) => ({
    open: 1.1, low: 1.099, high: 1.101, close: 1.1, open_time: time(i), close_time: time(i+1),
  }))
  rows[2].high = 1.11
  rows[10].high = 1.12
  rows[6].low = 1.08
  rows[14].low = 1.09
  rows[20].low = rows[20].close = 1.0899
  const swing = (i, key, comparison) => ({ price: rows[i][key], candle_close: time(i+1), confirmed_at: time(i+3),
    comparison, confirmed_bars_ago: 18-i })
  const structure = { bars: 21, direction: 'rising',
    highs: [swing(2, 'high', null), swing(10, 'high', 'higher')],
    lows: [swing(6, 'low', null), swing(14, 'low', 'higher')],
    persistence: { high_steps: 1, low_steps: 1, strength: 'emerging' },
    break_count: 1, breaks: [{ kind: 'choch', direction: 'down', prior_direction: 'rising', level: 1.09, close: 1.0899,
      swing_close: time(15), confirmed_at: time(17), break_close: time(21), bars_ago: 0 }],
    range_check: { low: 1.0899, high: 1.101, start: time(15), end: time(21), baseline_end: time(15), bars: 6,
      range_pips: 111, prior_atr_pips: 33, limit_pips: 66, possible_range: false },
  }
  const market = { version: 'review_context_v2', through: time(21), structure, daily: { periods: [] }, weekly: { periods: [] } }
  const item = { explanation: 'A swing level broke.', fact_ids: ['F1'] }
  const review = { status: 'completed', result: {
    independent_review: { perspective: item, market_read: 'Rising swings face a challenge.', counterargument: item, blind_spots: [item], check_id: null },
    overall_assessment: { verdict: 'supported', explanation: 'A supportive reading with a caveat.', fact_ids: ['F1'], context_ids: ['structure_detail'] },
  } }
  const snapshot = { cutoff_at: time(21), data_through: time(21), source_candles: rows,
    catalog: { conditions: [], facts: [{ id: 'F1', role: 'supports', text: 'Bullish signal.' }] } }
  if (trade) Object.assign(snapshot, { trade: { direction: 'long', entry_at: time(21) }, market_context: market })
  else review.score_context = { market_context: market }
  return { snapshot, review, structure }
}

test('both frozen reviews use direction separately from persistence, range and structure breaks', () => {
  for (const trade of [false, true]) {
    const { snapshot, review, structure } = sample(trade)
    assert.equal(savedMarketContext(review, snapshot).structure, structure)
    const roles = assessmentInputs(review, snapshot).find(row => row[0] === 'Structure details')
    assert.deepEqual(roles[2], ['—', 'Context', 'Context'])
    const groups = verdictGroups(overallEvidence(review, snapshot), 'long')
    assert.equal(groups.context[0].section, 'structure')
    assert.match(groups.context[0].text, /Downward CHoCH/)
    assert.deepEqual(groups.conflicts, [])
    const row = assessmentTimeline(review, snapshot).rows.find(item => item.id === 'structure')
    assert.deepEqual(row.markers.map(m => m.shape), ['circle', 'circle', 'circle', 'circle', 'square'])
    assert.deepEqual(row.markers.map(m => m.time), [2, 6, 10, 14, 20].map(i => Date.parse(time(i))/1000))
  }
})

test('invalid, unconfirmed or later evidence cannot appear in the review or support its verdict', () => {
  for (const change of [
    s => { s.highs[1].confirmed_at = time(22) },
    s => { s.breaks[0].break_close = time(22) },
    s => { s.breaks[0].confirmed_at = time(21) },
    s => { s.breaks[0].close = s.breaks[0].level },
    s => { s.breaks[0].bars_ago = -1 },
    s => { s.range_check.baseline_end = time(16) },
    s => { s.range_check.end = time(22) },
  ]) {
    const { snapshot, review, structure } = sample()
    change(structure)
    assert.equal(savedMarketContext(review, snapshot), null)
    assert.equal(overallEvidence(review, snapshot), null)
  }
})

test('markers disappear for mismatched chart candles and old reviews keep their original guide', () => {
  const { snapshot, review } = sample()
  snapshot.source_candles[20].close = 1.10
  assert.equal(assessmentTimeline(review, snapshot).rows[0].markers.length, 4)
  review.score_context.market_context.version = 'review_context_v1'
  assert.equal(assessmentTimeline(review, snapshot).rows[0].markers.length, 0)
  assert.equal(assessmentInputs(review, snapshot).some(row => row[0] === 'Structure details'), false)
})

test('break windows include the two left neighbors and mark pivot, confirmation and break on the saved candles', () => {
  for (const trade of [true, false]) {
    const { review, snapshot } = sample(trade)
    for (const tab of ['overall', 'market']) {
      const model = assessmentTimeline(review, snapshot, tab)
      const event = model.rows.find(row => row.id.startsWith('break-'))
      assert.deepEqual([event.first, event.last], [12, 20])
      assert.deepEqual(event.markers.map(m => m.time), [14, 16, 20].map(i => Date.parse(time(i))/1000))
      const timing = model.rows.find(row => row.id === 'persistence')
      assert.deepEqual([timing.first, timing.last], [15, 20])
      assert.equal(timing.markers[0].time, Date.parse(time(16))/1000)
      const range = model.rows.find(row => row.id === 'consolidation')
      assert.deepEqual([range.band.start, range.band.end, range.band.kind], [15,20,'range'])
    }
    assert.equal(assessmentTimeline(review, snapshot, 'strategy'), null)
    snapshot.source_candles[14].low = 1.086
    const { rows } = assessmentTimeline(review, snapshot)
    assert.ok(!rows.some(row => row.id.startsWith('break-') || row.id === 'persistence'))
  }
})
