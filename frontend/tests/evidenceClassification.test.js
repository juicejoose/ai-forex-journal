import assert from 'node:assert/strict'
import test from 'node:test'
import { assessmentInputs, overallEvidence } from '../src/assessmentInputs.js'
import { savedClassification } from '../src/evidenceClassification.js'
import { guideRows } from '../src/reviewDetails.js'
import { verdictGroups } from '../src/verdictGroups.js'

function sample(trade) {
  const saved = { version: 1, groups: {
    strategy: { category: 'primary_signal', scope: 'all', use: 'signal', fact_ids: ['score'] },
    score_history: { category: 'primary_signal', scope: 'all', use: 'context' },
    zone_reaction: { category: 'confirmation', scope: 'all', use: 'signal', fact_ids: ['zone'] },
    choch: { category: 'warning', scope: 'market', use: 'context' },
    calendar: { category: 'timing_risk', scope: 'schedule', use: 'timing', fact_ids: ['event'] },
    forming: { category: 'provisional', scope: 'overall', use: 'context', context_ids: ['forming'] },
    challenge: { category: 'limitations', scope: 'market', use: 'context', context_ids: ['counterargument'] },
  } }
  const facts = [{ id: 'score', role: 'supports', text: 'Rising score.' },
    { id: 'zone', role: 'conflicts', text: 'Rejection at resistance.' },
    { id: 'event', role: 'context', text: 'Calendar at cutoff.' }]
  const snapshot = { catalog: { facts } }
  const item = { explanation: 'The level challenged the setup.', fact_ids: ['zone'] }
  const review = { result: {
    overall_assessment: { verdict: 'mixed', explanation: 'Readings disagree.', fact_ids: ['score', 'zone'], context_ids: ['counterargument'] },
    independent_review: { perspective: item, counterargument: item, blind_spots: [item], check_id: null },
  } }
  if (trade) Object.assign(snapshot, { trade: { direction: 'long' }, evidence_classification: saved })
  else review.score_context = { evidence_classification: saved, full: {}, custom: {} }
  return { review, snapshot, saved }
}

test('both assessment guides show saved purposes separately from use and keep classes when filtered', () => {
  for (const trade of [false, true]) {
    const { review, snapshot } = sample(trade)
    const rows = assessmentInputs(review, snapshot)
    const find = topic => rows.find(row => row[0] === topic).slice(2)
    assert.deepEqual(find('Score history'), [['Context', 'Context', 'Context'], 'Primary signal'])
    assert.deepEqual(find('Change of character'), [['—', 'Context', 'Context'], 'Warning'])
    assert.deepEqual(find('Scheduled events'), [['Timing', '—', 'Timing'], 'Timing risk'])
    assert.deepEqual(find('Forming H4 candle'), [['—', '—', 'Context'], 'Provisional'])
    assert.ok(!rows.some(([title]) => title === 'Trade plan' || title === 'Break of structure'))
    assert.ok(guideRows(rows, 1).every(row => row[3] && !['Timing risk', 'Provisional'].includes(row[3])))
    assert.ok(guideRows(rows, 2).some(row => row[3] === 'Provisional'))
  }
})

test('confirmation can oppose a long and only cited evidence gets a verdict label', () => {
  for (const trade of [false, true]) {
    const { review, snapshot } = sample(trade)
    const groups = verdictGroups(overallEvidence(review, snapshot), 'long')
    assert.equal(groups.supports[0].category, 'Primary signal')
    assert.equal(groups.conflicts[0].category, 'Confirmation')
    assert.deepEqual(groups.context.map(row => row.category), ['Limitations'])
  }
})

test('IDs stay local to the selected review and legacy or malformed records get no invented class', () => {
  const { review, snapshot, saved } = sample(false)
  const other = structuredClone(review)
  other.score_context.evidence_classification.groups.zone_reaction.category = 'supporting_evidence'
  assert.equal(savedClassification(other, snapshot).facts.get('zone'), 'Supporting evidence')
  assert.equal(savedClassification(review, snapshot).facts.get('zone'), 'Confirmation')
  saved.groups.strategy.fact_ids.push('zone')
  assert.equal(savedClassification(review, snapshot), null)
  delete review.score_context.evidence_classification
  assert.ok(assessmentInputs(review, snapshot).every(row => row.length === 3))
  assert.equal(verdictGroups(overallEvidence(review, snapshot), 'long').conflicts[0].category, undefined)
})
