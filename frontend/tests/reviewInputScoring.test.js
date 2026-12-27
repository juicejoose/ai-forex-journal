import assert from 'node:assert/strict'
import test from 'node:test'
import { inputScoringRows } from '../src/reviewInputScoring.js'

const review = { result: { assessment: 'mixed', independent_review: { check_id: 'W3' } } }
const text = (tab, snapshot, overall) => inputScoringRows(review, snapshot, tab, overall).flat().join(' ')

test('the unscored perspective and strategy use separate rules even when the review has an overall score', () => {
  const overall = { weighting: { score: 80 } }
  const market = text('market', {}, overall)
  assert.match(market, /Unscored.*Future check · W3/)
  assert.doesNotMatch(market, /80|Mixed evidence/)
  const setup = text('strategy', {}, overall)
  assert.match(setup, /Mixed evidence/)
  assert.doesNotMatch(setup, /80|W3/)
  const trade = { trade: { direction: 'short' }, catalog: { readout: {
    strategy_alignment: 'supported', factor_history: [], hold_closes: 2, price_action: { matches: [], status: 'opposes' },
  } } }
  assert.match(text('strategy', trade, overall), /Favors your short.*Conflicts with your direction/)
})

test('saved baseline, unavailable readings, empty periods, zone ties and the override stay distinct', () => {
  const overall = { verdict: 'mixed', weighting: {
    score: 42, coverage: 97, verdict: 'supported', components: [
      { key: 'latest', candle_count: 1, points: 22, weight: 55 },
      { key: 'earlier_trade', candle_count: 0, points: null, weight: 0 },
      { key: 'structure', weight: 15, points: 15 }, { key: 'persistence', weight: 5, points: 5 },
      { key: 'zones', weight: 15, points: 0, event: 'opposed' },
      { key: 'daily', weight: 7, points: 0 }, { key: 'weekly', weight: 3, points: null },
    ],
    overrides: { one_step: 'mixed', triggers: ['critical_zone'], severity: 'cap' },
  } }
  const rows = text('overall', { trade: {} }, overall)
  assert.match(rows, /\+42\/100 · Supported/)
  assert.match(rows, /Unavailable · Weekly direction.*97%/)
  assert.match(rows, /Empty periods · Earlier in trade/)
  assert.match(rows, /Zone reactions · 0 pts.*canceled out/)
  assert.match(rows, /already includes momentum/)
  assert.match(rows, /Official verdict · Mixed evidence.*Critical zone broken/)
})

test('current strategy reviews explain why the extra inputs earn no factor points', () => {
  const current = { result: { ...review.result, overall_assessment: { verdict: 'mixed' } } }
  const rules = inputScoringRows(current, {}, 'strategy', null).flat().join(' ')
  assert.match(rules, /Only the four indicator rules earn strategy points/)
  assert.match(rules, /Only Overall can consider a forming candle/)
})

test('pending and earlier reviews never acquire a synthetic score', () => {
  assert.match(text('overall', {}, { weighting: { limitation: 'no_new_close' } }), /Awaiting H4 close/)
  assert.match(text('overall', {}, { label: 'Earlier' }), /no numerical weighting/)
  assert.match(text('overall', {}, null), /Earlier review format/)
  assert.equal(inputScoringRows({}, {}, 'strategy', null)[0][0], 'No completed assessment')
})
