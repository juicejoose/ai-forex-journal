import test from 'node:test'
import assert from 'node:assert/strict'
import { timelineView } from '../src/timelineRoles.js'
import { overallEvidence } from '../src/assessmentInputs.js'

const at = hours => new Date(Date.UTC(2026, 9, 16, 13 + hours)).toISOString()
// One warmup candle, two scoring closes on Friday, three after the weekend.
const prices = [-4, 0, 4, 56, 60, 64, 68].map(hour => ({
  open_time: at(hour), close_time: at(hour + 4), open: 1.1, high: 1.2, low: 1, close: 1.15,
}))
const completed = prices.slice(1, 6)
function period(rows) {
  return rows.length ? { start: rows[0].open_time, end: rows.at(-1).close_time, candle_count: rows.length }
    : { start: null, end: null, candle_count: 0 }
}
const windowOf = rows => ({ ...period(rows), complete: true })

function sample(trade, customCount = 3) {
  const note = { explanation: 'Saved example', fact_ids: ['F'] }
  const review = { prompt_version: 'review_v16_weighting', result: {
    independent_review: { perspective: note, counterargument: note, blind_spots: [note], check_id: null },
    overall_assessment: { ...note, context_ids: ['counterargument'], verdict: 'mixed' },
  } }
  const snapshot = { data_through: at(68), cutoff_at: at(69), source_candles: prices, mode: 'live',
    catalog: { facts: [{ id: 'F', text: 'Evidence', role: 'supports' }] },
    forming_candle: { ...prices.at(-1), complete: false, scheduled_close: at(72),
      as_of: at(69), last: 1.12, zone_reads: [], indicators: {}, if_closed_now: {} } }
  const components = [
    { key: 'latest', weight: trade ? 30 : 20, points: trade ? 6 : -4, net_score: 1, ...period(completed.slice(-1)) },
    ...trade ? [
      { key: 'earlier_trade', weight: 25, points: -5, net_score: -1, ...period(completed.slice(0, -1)) },
    ] : [
      { key: 'earlier_custom', weight: 25, points: 5, net_score: -1, ...period(completed.slice(-customCount, -1)) },
      { key: 'before_custom', weight: 10, points: 0, net_score: 0, ...period(completed.slice(0, -customCount)) },
    ],
    ...['structure', 'persistence', 'zones', 'daily', 'weekly'].map((key, i) =>
      ({ key, weight: [15, 5, 15, 7, 3][i], points: null })),
  ]
  const weighting = { version: 1, side: trade ? 'long' : 'short', max_points: 5,
    through: at(68), score: 1, coverage: 55, verdict: 'mixed', components }
  if (trade) Object.assign(snapshot, {
    trade: { entry_at: at(1), direction: 'long' }, weighting, covers_latest_close: true,
    latest: completed.at(-1), entry_score: { candle: prices[0] },
    full_trade: { candles: [...completed], summary: { candle_count: 5, complete: true } },
  })
  else {
    snapshot.entry = { direction: 'short' }
    snapshot.full_setup_score = { candles: [...completed] }
    review.score_context = { weighting, full: windowOf(completed), session: windowOf(completed.slice(-3)),
      custom: windowOf(completed.slice(-customCount)), latest: windowOf(completed.slice(-1)) }
  }
  const view = (tab = 'overall') => timelineView(review, snapshot, tab, overallEvidence(review, snapshot))
  return { review, snapshot, components, weighting, view }
}

test('the saved short setup partitions every completed H4 once despite the weekend and respects signed points', () => {
  const { view } = sample(false)
  const { weighted, candles, preferred } = view()
  assert.equal(preferred, 'weighted')
  assert.deepEqual(weighted.periods.map(p => [p.id, p.first, p.last, p.part.weight, p.part.points]), [
    ['before_custom', 0, 1, 10, 0], ['earlier_custom', 2, 3, 25, 5], ['latest', 4, 4, 20, -4],
  ])
  assert.equal(weighted.group.points, 1)
  assert.deepEqual(weighted.periods.flatMap(p => candles.slice(p.first, p.last + 1)), completed)
  assert.equal(candles.at(-1).complete, false)
  assert.equal(candles.at(-1).close_time, at(69))
  assert.equal(view('strategy').weighted, null)
  assert.equal(view('market').weighted, null)
})

test('an entry inside H4 includes its later close, excludes the entry reference and stops before the forming bar', () => {
  const { view, snapshot } = sample(true)
  const { weighted, candles } = view()
  assert.deepEqual(weighted.periods.map(p => [p.id, p.first, p.last, p.part.weight]), [
    ['earlier_trade', 1, 4, 25], ['latest', 5, 5, 30],
  ])
  assert.match(weighted.periods[0].detail, /opened before entry/)
  assert.deepEqual(candles.slice(weighted.first, weighted.last + 1), completed)
  assert.equal(view('strategy').weighted, null)
  assert.equal(view('market').weighted, null)
  snapshot.trade.entry_at = at(4)
  assert.equal(view().weighted, null)
  assert.equal(view().unmatched, true)
})

test('a latest-only custom range displays the actual redistributed weights without a phantom candle', () => {
  const { components, weighting, view, review } = sample(false, 1)
  Object.assign(components[0], { weight: 36.67, points: -7.33 })
  Object.assign(components[1], { weight: 0, points: null, net_score: null })
  components[2].weight = 18.33
  weighting.score = -7.33
  weighting.verdict = review.result.overall_assessment.verdict = 'neutral'
  const { weighted } = view()
  assert.deepEqual(weighted.empty, ['Earlier in custom range'])
  assert.deepEqual(weighted.periods.map(p => [p.id, p.part.weight, p.part.candle_count]),
    [['before_custom', 18.33, 4], ['latest', 36.67, 1]])
  components[1].end = at(64)
  assert.equal(view().weighted, null)
})

test('an incomplete average preserves its H4 span and allocation without presenting a zero score', () => {
  const { review, weighting, components, view } = sample(false)
  Object.assign(components[2], { net_score: null, points: null })
  weighting.coverage = 45
  review.score_context.full.complete = false
  const { weighted, candles } = view()
  assert.deepEqual(candles.slice(0, 5), completed)
  assert.equal(weighted.group.partial, true)
  assert.equal(weighted.periods[0].role, 'Unavailable')
  assert.equal(weighted.periods[0].part.weight, 10)
  assert.equal(weighted.periods[0].part.points, null)
  assert.deepEqual(weighted.empty, [])
})

test('mismatched bounds, counts, source closes and future bars cannot silently move a weighted period', () => {
  for (const change of [
    data => { data.components[2].end = at(60) },
    data => { data.components[1].start = at(60) },
    data => { data.components[1].candle_count = 1 },
    data => { data.review.score_context.custom.start = at(60) },
    data => { data.snapshot.full_setup_score.candles[1] = prices.at(-1) },
    data => { data.snapshot.source_candles = prices.filter(row => row !== completed[0]) },
  ]) {
    const data = sample(false)
    change(data)
    const model = data.view()
    assert.equal(model.weighted, null)
    assert.equal(model.unmatched, true)
  }
  const trade = sample(true)
  trade.snapshot.full_trade.candles[2] = prices.at(-1)
  assert.equal(trade.view().weighted, null)
})
