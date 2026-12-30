import assert from 'node:assert/strict'
import test from 'node:test'
import { assessmentInfo } from '../src/assessmentInfoData.js'

const review = { result: { assessment: 'supported', independent_review: {}, overall_assessment: { verdict: 'mixed' } } }
const overall = { verdict: 'mixed', weighting: {
  score: 37, verdict: 'supported', components: [],
  overrides: { one_step: 'mixed', triggers: ['two_closes'], severity: 'step' },
} }
function trade(hold_closes) {
  const readout = { hold_closes, strategy_alignment: 'supported', factor_history: [], price_action: { status: 'no_zones', matches: [] } }
  return { trade: { direction: 'long' }, catalog: { readout } }
}

test('setup and trade guides keep the official verdict, saved score and individual methods distinct', () => {
  const setup = assessmentInfo(review, { entry: { direction: 'long' } }, overall)
  const coach = assessmentInfo(review, trade(2), overall)
  for (const guide of [setup, coach]) {
    assert.equal(guide.cards[0].result, 'Mixed evidence · +37/100')
    assert.equal(guide.cards[1].target, 'strategy')
    assert.equal(guide.cards[2].name, 'AI Second Eye')
    assert.equal(guide.cards[2].result, 'Unscored')
    assert.equal(guide.hasAdvisory, true)
  }
  assert.equal(setup.cards[1].source, 'AI assessment')
  assert.equal(setup.cards[1].result, 'Supported')
  assert.equal(coach.cards[1].source, 'Python alignment')
  assert.equal(coach.cards[1].result, 'Favors your long')
})

test('a pending trade has no weighted score or downgrade comparison', () => {
  const guide = assessmentInfo(review, trade(0), { weighting: { limitation: 'no_new_close' } })
  assert.equal(guide.cards[0].result, 'Awaiting H4 close')
  assert.equal(guide.cards[1].result, 'No new H4 close since entry')
  assert.equal(guide.hasAdvisory, false)
})

test('older reviews and unavailable results do not acquire modern scores', () => {
  const early = assessmentInfo({ result: { independent_review: {} } }, {}, null)
  assert.deepEqual(early.cards.map(c => c.id), ['strategy', 'market'])
  assert.equal(early.cards[0].target, 'overview')
  const unweighted = assessmentInfo(review, {}, { label: 'Mixed evidence' })
  assert.equal(unweighted.cards[0].source, 'Earlier AI verdict')
  assert.equal(unweighted.hasAdvisory, false)
  assert.equal(assessmentInfo(review, {}, null).cards[0].result, 'Decision unavailable')
})
