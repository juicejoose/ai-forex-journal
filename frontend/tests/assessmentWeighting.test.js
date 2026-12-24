import test from 'node:test'
import assert from 'node:assert/strict'
import { overallEvidence } from '../src/assessmentInputs.js'
import { savedWeighting, signedPoints } from '../src/assessmentWeighting.js'

const close = '2026-10-20T21:00:00Z'
const open = '2026-10-20T17:00:00Z'

function example(trade = false) {
  const note = { explanation: 'The latest close is supportive.', fact_ids: ['F1'] }
  const review = { prompt_version: 'review_v16_weighting', result: {
    independent_review: { perspective: note, counterargument: note, blind_spots: [note], check_id: null },
    overall_assessment: { ...note, context_ids: ['counterargument'], verdict: 'strongly_supported' },
  } }
  const snapshot = { data_through: close, cutoff_at: close, catalog: { facts: [{ id: 'F1', text: 'Latest H4', role: 'supports' }] } }
  const weighting = { version: 1, through: close, side: 'long', max_points: 5, coverage: 75,
    score: 70, verdict: 'strongly_supported', limitation: null, components: [
      { key: 'latest', weight: 55, points: 55, candle_count: 1, start: open, end: close, net_score: 5 },
      ...(trade ? ['earlier_trade'] : ['earlier_custom', 'before_custom']).map(key => ({ key, weight: 0, points: null, candle_count: 0 })),
      { key: 'structure', weight: 15, points: 15, direction: 'rising' },
      { key: 'persistence', weight: 5, points: 0, strength: 'emerging', confirmed_bars_ago: 2 },
      { key: 'zones', weight: 15, points: null }, { key: 'daily', weight: 7, points: null },
      { key: 'weekly', weight: 3, points: null },
    ] }
  if (trade) Object.assign(snapshot, { trade: { direction: 'long' }, weighting })
  else {
    snapshot.entry = { direction: 'long' }
    review.score_context = { weighting }
  }
  return { review, snapshot, weighting }
}

test('setup and trade headlines use the frozen side-relative score and show partial coverage', () => {
  for (const trade of [true, false]) {
    const { review, snapshot, weighting } = example(trade)
    const result = overallEvidence(review, snapshot)
    assert.equal(result.label, 'Strongly supported · +70/100')
    assert.equal(result.tone, 'supported')
    assert.equal(result.weighting.coverage, 75)
    assert.equal(savedWeighting(review, snapshot), weighting)
    assert.equal(signedPoints(null), '—')
    assert.equal(signedPoints(0), '0')
  }
})

test('wrong side, version, verdict, totals and future closes never display as verified alignment', () => {
  for (const change of [
    w => { w.side = 'short' }, w => { w.score = 99 }, w => { w.version = 7 },
    w => { w.verdict = 'neutral' }, w => { w.components[0].end = '2027-02-01T00:00:00Z' },
    w => { w.components.pop() }, w => { w.coverage = 100 }, w => { w.components[0].points = null },
  ]) {
    const { review, snapshot, weighting } = example()
    change(weighting)
    assert.equal(overallEvidence(review, snapshot), null)
  }
})

test('pending trades and older qualitative reviews have no invented score', () => {
  const { review, snapshot, weighting } = example(true)
  Object.assign(weighting, { components: [], score: null, coverage: 0, verdict: 'insufficient_evidence', limitation: 'no_new_close' })
  snapshot.catalog.readout = { hold_closes: 0 }
  review.result.overall_assessment.verdict = weighting.verdict
  assert.equal(overallEvidence(review, snapshot).label, 'Awaiting H4 close')
  delete snapshot.weighting
  assert.equal(overallEvidence(review, snapshot), null)
  review.prompt_version = 'trade_coach_v15_classification'
  assert.equal(overallEvidence(review, snapshot).weighting, null)
})
