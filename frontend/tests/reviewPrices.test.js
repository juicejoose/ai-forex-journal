import assert from 'node:assert/strict'
import test from 'node:test'
import { evidenceSections } from '../src/reviewEvidenceSections.js'
import { inputRows } from '../src/reviewInputData.js'
import { reviewInputGuide } from '../src/reviewInputGuide.js'
import { inputScoring } from '../src/reviewInputScoring.js'
import { reviewPrices } from '../src/reviewPrices.js'

const review = { result: { overall_assessment: {}, independent_review: {}, context_facts: ['levels'] } }
const overall = { verdict: 'neutral', weighting: { components: [], score: 0, verdict: 'neutral' } }
const reference = { category: 'reference', scope: 'all', use: 'context' }
const missing = {
  initial_stop_loss: { price: null, distance_from_reference_pips: null },
  initial_take_profit: { price: null, distance_from_reference_pips: null },
}

test('the unrecorded level reference keeps its own topic and citation across all trade assessments', () => {
  const snapshot = {
    trade: { direction: 'long', initial_stop_loss: null, initial_take_profit: null },
    catalog: { facts: [
      { id: 'entry', text: 'Entry score', evidence: { scope: 'entry' } },
      { id: 'levels', text: 'Entry details', evidence: { initial_levels: missing } },
    ] },
    evidence_classification: { version: 1, groups: {
      strategy: { category: 'primary_signal', scope: 'all', use: 'signal' },
      entry: { ...reference, fact_ids: ['entry', 'levels'] },
      premise: { ...reference, category: 'premise_evaluation' },
    } },
  }
  const before = structuredClone(snapshot)
  for (const [tab, role] of [['strategy', 'Entry premise & levels'], ['market', 'Premise & risks'], ['overall', 'Interpretive context']]) {
    const pages = [{ type: tab, items: [{ sourceId: 'context', id: tab + '-context' }] }]
    const guide = reviewInputGuide(review, snapshot, tab, overall, pages)
    const item = guide.sections.flatMap(s => s.items).find(row => row.topic === 'Initial levels')
    assert.equal(item.role, role)
    assert.equal(item.category, 'Reference')
    assert.equal(item.page.id, tab + '-context')
    const rows = inputRows(snapshot.catalog, review.result, tab, overall)
    const facts = evidenceSections(rows, review, snapshot, tab, overall).flatMap(s => s.items)
    assert.equal(facts.length, 2)
    const levels = facts.find(f => f.id === 'levels')
    assert.equal(levels.topic, item.topic)
    assert.equal(levels.section, role)
    assert.equal(levels.here, tab === 'strategy')
    assert.equal(facts.find(f => f.id === 'entry').topic, 'Entry baseline')
    const scoring = inputScoring(review, snapshot, tab, overall).sections.find(s => s.role === role)
    assert.match(scoring.rows.find(([topic]) => topic === item.topic)[1], /cannot (check|judge) their placement/)
  }
  assert.deepEqual(snapshot, before)
})

test('levels distinguish an absent field from a saved but unrecorded stop or target', () => {
  const snapshot = { trade: { initial_take_profit: '1.10900', initial_stop_loss: null }, unrealized: { pips: 0 } }
  assert.deepEqual(reviewPrices(snapshot), [
    ['Estimated pips at review', 0], ['Initial stop', 'Not recorded'], ['Initial target', '1.10900'],
  ])
  assert.deepEqual(reviewPrices({ trade: {}, initial_levels: missing }), [
    ['Initial stop', 'Not recorded'], ['Initial target', 'Not recorded'],
  ])
  assert.deepEqual(reviewPrices({ trade: {} }), [])
})

test('a market setup never borrows a planned entry from a quote or a different plan', () => {
  const plan = { entry_price: '1.13200', stop_loss: '1.13100', take_profit: '1.13400', reward_to_risk_display: '2.00' }
  const saved = { reference_price: { value: 1.133 }, entry: { trade_plan: plan } }
  assert.deepEqual(reviewPrices(saved), [
    ['Reference price', '1.13300'], ['Planned entry', '1.13200'], ['Stop loss', '1.13100'],
    ['Take profit', '1.13400'], ['Reward / risk', '2.00 to 1'],
  ])
  assert.deepEqual(reviewPrices({ ...saved, trade_plan: null }), [['Reference price', '1.13300']])
})
