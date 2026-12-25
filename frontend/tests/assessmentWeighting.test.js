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

function comparison(trade) {
  const saved = example(trade)
  saved.review.prompt_version = 'review_v17_overrides'
  saved.weighting.overrides = {
    version: 1, one_step: 'supported', final_verdict: 'mixed', severity: 'cap', triggers: ['critical_zone'],
    recent: [{ close_time: close, net_score: 5 }],
    critical_zones: [{ id: 'Z1', status: 'broken', broken_at: close }],
  }
  Object.assign(saved.review.result.overall_assessment, { verdict: 'mixed', second_opinion: {
    would_downgrade: true, explanation: 'Support broke.', fact_ids: [], context_ids: [], rule_ids: ['critical_zone'],
  } })
  return saved
}

test('both readers keep the baseline, Python cap and hypothetical one-step label separate', () => {
  for (const trade of [false, true]) {
    const { review, snapshot } = comparison(trade)
    const result = overallEvidence(review, snapshot)
    assert.equal(result.verdict, 'mixed')
    assert.equal(result.tone, 'mixed')
    assert.equal(result.label, 'Mixed evidence · Adjusted')
    assert.equal(result.weighting.verdict, 'strongly_supported')
    assert.equal(result.weighting.score, 70)
    assert.equal(result.advisory.hypothetical, 'supported')
    Object.assign(review.result.overall_assessment.second_opinion, {
      would_downgrade: false, fact_ids: ['F1'], rule_ids: [],
    })
    const kept = overallEvidence(review, snapshot)
    assert.equal(kept.advisory.hypothetical, 'strongly_supported')
    assert.deepEqual(kept.advisory.facts, ['Latest H4'])
    assert.equal(kept.verdict, 'mixed')
    review.result.overall_assessment.second_opinion.rule_ids = ['two_closes']
    assert.equal(overallEvidence(review, snapshot).advisory, null)
    assert.equal(overallEvidence(review, snapshot).verdict, 'mixed')
  }
})

test('the reader rejects changed official verdicts, missing rules and post-cutoff evidence', () => {
  for (const alter of [
    r => { r.final_verdict = 'supported' }, r => { r.triggers = ['opposing_choch'] },
    r => { r.one_step = 'mixed' }, r => { r.version = 2 },
    r => { r.recent[0].close_time = '2027-01-01T00:00:00Z' },
    r => { r.critical_zones[0].broken_at = '2027-01-01T00:00:00Z' },
  ]) {
    const { review, snapshot, weighting } = comparison(true)
    alter(weighting.overrides)
    assert.equal(overallEvidence(review, snapshot), null)
  }
  const { review, snapshot, weighting } = comparison(false)
  delete weighting.overrides
  review.result.overall_assessment.verdict = weighting.verdict
  assert.equal(overallEvidence(review, snapshot), null)
})
