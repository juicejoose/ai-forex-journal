import assert from 'node:assert/strict'
import test from 'node:test'
import { assessmentInputs, guideTable, overallEvidence } from '../src/assessmentInputs.js'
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

test('Overall shows one role per input and keeps the strategy and market guides separate', () => {
  for (const trade of [false, true]) {
    const { review, snapshot } = sample(trade)
    const source = trade ? snapshot : review.score_context
    source.weighting = { version: 1 }
    const guide = assessment => guideTable(review, snapshot, assessment)
    const { rows, legend } = guide('overall')
    const roles = Object.fromEntries(rows.map(row => [row.topic, row.role]))
    assert.equal(roles['Weighted periods'], 'Signal')
    assert.equal(roles['Forming H4 candle'], 'Context')
    assert.equal(roles['Scheduled events'], 'Timing')
    assert.equal(roles['Change of character'], 'Context')
    assert.deepEqual(legend.map(([role]) => role), ['Signal', 'Context', 'Timing'])
    for (const tab of ['strategy', 'market']) {
      const topics = guide(tab).rows.map(row => row.topic)
      assert.ok(!topics.includes('Weighted periods') && !topics.includes('Forming H4 candle'))
      assert.equal(topics.includes('Scheduled events'), tab === 'strategy')
      assert.equal(topics.includes('Change of character'), tab === 'market')
    }
  }
})

test('Overall finds its own inputs in earlier reviews without an independent perspective', () => {
  const review = { result: { overall_assessment: {} } }
  for (const snapshot of [{}, { trade: {} }]) {
    const { rows } = guideTable(review, snapshot, 'overall')
    assert.equal(rows.find(row => row.topic === 'Scheduled events').role, 'Timing')
    assert.equal(guideTable(review, snapshot, 'market').rows.length, 0)
    assert.equal(guideTable({ result: {} }, snapshot, 'overall').rows.length, 0)
  }
})

test('trade and setup guides nest four saved rules and keep momentum’s own filtered role', () => {
  for (const trade of [false, true]) {
    const { review, snapshot, saved } = sample(trade)
    saved.groups.momentum = { category: 'supporting_evidence', scope: 'all', use: 'context' }
    const rules = { factors: [
      { id: 'momentum', name: 'Momentum direction and pace', points: 1 },
      { id: 'ema_sma', points: 2 },
      { id: 'rsi_extreme', name: 'Saved RSI', bullish: 'At or below 40.', bearish: 'At or above 60.', points: 1 },
      { id: 'two_closes_ema', points: 1 },
    ] }
    if (trade) snapshot.rule_set = rules
    else snapshot.rule_evaluation = { rule_set: rules }
    for (const selected of ['strategy', 'market', 'overall']) {
      const { rows } = guideTable(review, snapshot, selected)
      assert.ok(!rows.some(row => row.topic === 'Momentum'))
      const parent = rows.find(row => row.topic === 'Four factors')
      assert.equal(parent.role, 'Signal')
      assert.equal(parent.category, 'Primary signal')
      assert.deepEqual(parent.factors.map(f => f.id), ['two_closes_ema', 'ema_sma', 'rsi_extreme', 'momentum'])
      assert.deepEqual(parent.factors.map(f => f.points), [1, 2, 1, 1])
      assert.equal(parent.factors[2].name, 'Saved RSI')
      assert.equal(parent.factors[2].bullish, 'At or below 40.')
      assert.equal(parent.factors[2].bearish, 'At or above 60.')
      assert.equal(parent.factors[3].evidence.role, 'Context')
      assert.equal(parent.factors[3].evidence.category, 'Supporting evidence')
      assert.ok(parent.factors.slice(0, 3).every(f => !f.evidence))
    }
  }
})

test('the selected assessment controls whether the nested momentum evidence is available', () => {
  const { review, snapshot, saved } = sample(false)
  saved.groups.momentum = { category: 'supporting_evidence', scope: 'market', use: 'signal' }
  const evidence = selected => guideTable(review, snapshot, selected).rows[0].factors[3].evidence
  assert.equal(evidence('strategy'), undefined)
  assert.equal(evidence('market').role, 'Signal')
  assert.equal(evidence('overall').role, 'Signal')
})

test('older reviews show the four names without borrowing current rules or classifications', () => {
  for (const snapshot of [{}, { trade: {}, rule_set: { factors: [{ id: 'ema_sma', points: 1 }] } }]) {
    const { rows } = guideTable({ result: {} }, snapshot, 'strategy')
    const parent = rows.find(row => row.topic === 'Four factors')
    assert.deepEqual(parent.factors.map(f => f.name), ['Two closes vs EMA20', 'EMA20 vs SMA190', 'RSI14', 'Squeeze Momentum'])
    assert.equal(parent.factors[1].points, snapshot.trade ? 1 : undefined)
    assert.ok(parent.factors.every(f => !f.bullish && !f.bearish && !f.evidence))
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
