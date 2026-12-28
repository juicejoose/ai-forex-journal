import assert from 'node:assert/strict'
import test from 'node:test'
import { assessmentInputs, overallEvidence } from '../src/assessmentInputs.js'
import { assessmentTimeline } from '../src/assessmentTimeline.js'
import { savedMarketContext } from '../src/reviewMarketContext.js'
import { breakImpact, earlierEvidence, filterInputs, inputRows } from '../src/reviewInputData.js'
import { persistencePoints } from '../src/structureWindows.js'
import { timelineView } from '../src/timelineRoles.js'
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

function weightedSample(trade) {
  const { review, snapshot, structure } = sample(trade)
  if (!trade) snapshot.entry = { direction: 'long' }
  const context = trade ? snapshot : review.score_context
  const swing = { key: 'structure', weight: 15, points: 15, direction: 'rising' }
  const sequence = { key: 'persistence', weight: 5, points: 0, strength: 'emerging', confirmed_bars_ago: 4 }
  const weighting = context.weighting = { version: 1, through: time(21), side: 'long', max_points: 5,
    coverage: 75, score: 37, verdict: 'supported', components: [
      { key: 'latest', weight: 55, points: 22, candle_count: 1, start: time(20), end: time(21), net_score: 2 },
      ...(trade ? ['earlier_trade'] : ['earlier_custom', 'before_custom']).map(key => ({ key, weight: 0, candle_count: 0, points: null })),
      swing, sequence, { key: 'zones', weight: 15, points: null },
      { key: 'daily', weight: 7, points: null }, { key: 'weekly', weight: 3, points: null },
    ] }
  const row = (id, tab = 'overall') =>
    timelineView(review, snapshot, tab, overallEvidence(review, snapshot)).rows.find(item => item.id === id)
  return { review, snapshot, structure, row, weighting, swing, sequence }
}

test('structure evidence partitions the original fields without duplicating a shared citation or changing the request', () => {
  for (const trade of [true, false]) {
    const { review, snapshot, structure } = weightedSample(trade)
    const overall = overallEvidence(review, snapshot)
    const data = earlierEvidence(review, snapshot)
    data.overall_basis = { context_roles: { structure: 'supports', structure_detail: 'context' } }
    const original = structuredClone(data)
    for (const tab of ['overall', 'market', 'strategy']) {
      const rows = inputRows(data, review.result, tab, overall).filter(row => row.id?.startsWith('structure'))
      assert.equal(rows.length, 2)
      const direction = rows.find(r => r.id === 'structure')
      const details = rows.find(r => r.id === 'structure_detail')
      assert.deepEqual(Object.keys(direction.detail).sort(), ['bars', 'direction', 'highs', 'lows'])
      assert.deepEqual(Object.keys(details.detail).sort(), ['break_count', 'breaks', 'persistence', 'range_check'])
      assert.deepEqual({ ...direction.detail, ...details.detail }, structure)
      assert.equal(direction.impact, tab === 'overall' ? 'Direction +15 pts' : undefined)
      assert.equal(details.impact, tab === 'overall' ? 'Persistence 0 pts' : undefined)
      assert.equal(details.role, 'context')
      assert.deepEqual(filterInputs(rows, '', 'all', 'here'), tab === 'overall' ? [details] : [])
      for (const query of ['swing persistence', 'CHoCH', 'change of character', 'consolidation']) {
        assert.deepEqual(filterInputs(rows, query, 'contexts', 'all'), [details])
      }
      assert.deepEqual(filterInputs(rows, 'BOS', 'contexts', 'all'), [])
    }
    assert.deepEqual(data, original)
  }
})

test('the selected saved classification retains uncited checks and older single records remain intact', () => {
  for (const trade of [true, false]) {
    const { review, snapshot, structure, sequence, weighting } = weightedSample(trade)
    review.result.overall_assessment.context_ids = ['structure']
    const context = trade ? snapshot : review.score_context
    const records = () => inputRows(earlierEvidence(review, snapshot), review.result, 'overall',
      overallEvidence(review, snapshot)).filter(row => row.id?.startsWith('structure'))
    assert.equal(records().length, 1)
    assert.deepEqual(records()[0].detail, structure)
    context.evidence_classification = { version: 1, groups: { swing_detail: { context_ids: ['structure_detail'] } } }
    sequence.points = null
    weighting.coverage -= sequence.weight
    const checks = records().find(r => r.id === 'structure_detail')
    assert.equal(checks.impact, 'Persistence unavailable')
    assert.equal(checks.here, false)
    weighting.score += 5
    assert.ok(records().every(row => !row.impact))
  }
})

test('only the exact opposing change of character saved in a matched rule gets the override label', () => {
  const event = { kind: 'choch', break_close: time(21) }
  const overrides = { triggers: ['opposing_choch'], opposing_choch_at: time(21) }
  assert.match(breakImpact(event, overrides), /Override rule matched/)
  assert.match(breakImpact({ ...event, kind: 'bos' }, overrides), /Break of structure · Context only/)
  assert.match(breakImpact({ ...event, break_close: time(20) }, overrides), /Context only/)
  assert.match(breakImpact(event, { ...overrides, triggers: [] }), /Context only/)
  assert.match(breakImpact(event), /Context only/)
})

test('both Overall timelines label direction and persistence separately, including verified zero points', () => {
  for (const trade of [true, false]) {
    const { row, structure, weighting, sequence } = weightedSample(trade)
    const reading = (id, tab) => {
      const { role, note } = row(id, tab)
      return [role, note]
    }
    assert.deepEqual(reading('structure'), ['Scored', 'Rising · +15 pts'])
    assert.deepEqual(reading('persistence'), ['Scored', 'emerging · 0 pts'])
    structure.persistence = { high_steps: 3, low_steps: 3, strength: 'persistent' }
    Object.assign(sequence, { strength: 'persistent', points: 5 })
    weighting.score += 5
    assert.deepEqual(reading('persistence'), ['Scored', 'persistent · +5 pts'])
    assert.deepEqual(reading('persistence', 'market'), ['Context', 'persistent'])
    assert.deepEqual(reading('structure', 'market'), ['Context', 'Rising'])
    assert.equal(row('break-20').role, 'Context')
    assert.equal(row('consolidation').role, 'Context')
  }
})

test('mismatched, missing or unverified readings cannot borrow another structure component’s scoring role', () => {
  for (const trade of [true, false]) {
    const { row, structure, weighting, swing, sequence } = weightedSample(trade)
    for (const change of [{ confirmed_bars_ago: 3 }, { strength: 'established' }, { points: null }]) {
      const original = { ...sequence }
      Object.assign(sequence, change)
      weighting.coverage = sequence.points === null ? 70 : 75
      assert.equal(row('persistence').role, 'Context')
      assert.equal(row('persistence').note, 'emerging')
      assert.equal(row('structure').role, 'Scored')
      Object.assign(sequence, original)
    }
    weighting.coverage = 75
    swing.direction = 'falling'
    assert.equal(row('structure').role, 'Context')
    assert.equal(row('persistence').role, 'Scored')
    weighting.side = 'short'
    assert.equal(row('persistence').role, 'Context')
    assert.equal(persistencePoints(structure, null), null)
  }
})

test('mixed swings can have a saved zero without a separate persistence timing window', () => {
  const { row, structure, weighting, sequence } = weightedSample(false)
  Object.assign(structure, { direction: 'mixed', persistence: null })
  Object.assign(sequence, { strength: null, confirmed_bars_ago: null })
  assert.equal(persistencePoints(structure, weighting), 0)
  assert.equal(row('persistence'), undefined)
  sequence.points = null
  assert.equal(persistencePoints(structure, weighting), null)
})
