import assert from 'node:assert/strict'
import test from 'node:test'
import { independentEvidence, overallEvidence } from '../src/assessmentInputs.js'
import { verdictGroups } from '../src/verdictGroups.js'

const readings = [
  ['H4 swing structure', 'rising', 'structure'],
  ['Daily closes', 'falling', 'daily'],
  ['Weekly closes', 'mixed', 'weekly'],
]

test('cited market direction is relative to the saved long or short', () => {
  const overall = { readings, cited: [] }
  const long = verdictGroups(overall, 'long')
  const short = verdictGroups(overall, 'short')
  assert.deepEqual(long.supports, short.conflicts)
  assert.deepEqual(long.conflicts, short.supports)
  assert.equal(long.supports[0].key, 'structure')
  assert.equal(short.supports[0].key, 'daily')
  assert.equal(short.supports[0].section, 'higher')
  assert.equal(short.context[0].section, 'higher')
  assert.deepEqual(short.context.map(item => item.key), ['weekly'])
  assert.equal(verdictGroups(overall, undefined).context.length, 3)
})

test('saved fact roles take precedence over phrasing and changes carry no extra vote', () => {
  const cited = [
    { id: 'A', text: 'Bearish score.', role: 'supports' },
    { id: 'B', text: 'Bullish score.', role: 'conflicts' },
    { id: 'C', text: 'Bearish pressure eased.', role: 'change' },
    { id: 'D', text: 'No history.', role: 'missing' },
    { id: 'E', text: 'Older assessment.' },
  ]
  const groups = verdictGroups({ cited, readings: [] }, 'short')
  assert.deepEqual(groups.supports.map(item => item.text), ['Bearish score.'])
  assert.deepEqual(groups.conflicts.map(item => item.text), ['Bullish score.'])
  assert.deepEqual(groups.context.map(item => item.label), ['Since entry', 'Missing data', 'Saved fact'])
})

test('only directional market data can add support or conflict and other readings open their own sections', () => {
  const overall = { cited: [], readings: [
    ['H4 ATR14', '15 pips', 'volatility'],
    ['Official releases', 'Inflation rose.', 'news'],
    ['Forming H4', 'Possible break below support · Unconfirmed', 'forming'],
    ['Counterargument', 'Pressure may be fading.', 'counterargument'],
    ['Blind spots', 'Limited observations.', 'blind_spots'],
  ] }
  const groups = verdictGroups(overall, 'long')
  assert.deepEqual(groups.supports, [])
  assert.deepEqual(groups.conflicts, [])
  assert.deepEqual(groups.context.map(item => item.section), ['volatility', 'releases', 'forming', 'challenge', 'challenge'])
  assert.match(groups.context[2].text, /Unconfirmed/)
})

test('the overall verdict excludes facts cited only by the independent opinion', () => {
  const observation = { explanation: 'A different reading.', fact_ids: ['F1'] }
  const snapshot = { catalog: { facts: [{ id: 'F1', role: 'conflicts', text: 'Momentum is falling.' }] } }
  const review = {
    score_context: { facts: [{ id: 'score_custom', role: 'supports', text: 'Saved range.' }] },
    result: {
      independent_review: { perspective: observation, counterargument: observation, blind_spots: [observation], check_id: null },
      overall_assessment: { verdict: 'supported', explanation: 'The range supports the long.',
        fact_ids: ['score_custom'], context_ids: ['counterargument'] },
    },
  }
  const groups = verdictGroups(overallEvidence(review, snapshot), 'long')
  assert.equal(groups.supports[0].text, 'Saved range.')
  assert.deepEqual(groups.conflicts, [])
  assert.equal(groups.context[0].section, 'challenge')
})

test('Overall and AI Second Eye retain only their verified fact details for each saved review', () => {
  for (const trade of [true, false]) {
    const facts = [
      { id: 'F1', role: 'supports', text: 'Latest factor.', evidence: { result: { net_score: 0 } } },
      { id: 'F2', role: 'conflicts', text: 'Older text-only fact.' },
      { id: 'F3', role: 'context', text: 'Saved zone.', evidence: { zone: { id: 'Z1', label: 'At capture' } } },
    ]
    const snapshot = { catalog: { facts }, ...(trade && { trade: { direction: 'long' } }) }
    const observation = id => ({ explanation: 'Explanation.', fact_ids: [id] })
    const review = { result: {
      independent_review: { perspective: observation('F1'), counterargument: observation('F2'),
        blind_spots: [observation('F3')], check_id: null },
      overall_assessment: { verdict: 'mixed', explanation: 'Mixed evidence.', fact_ids: ['F1', 'F2', 'F3'],
        context_ids: ['counterargument'] },
    } }
    const before = structuredClone(snapshot)
    for (const label of ['First range', 'Second range']) {
      const zone = { id: 'Z1', label }
      if (!trade) review.score_context = { zone_reviews: { Z1: zone } }
      const market = independentEvidence(review, snapshot)
      const { supports, conflicts, context } = verdictGroups(overallEvidence(review, snapshot), 'long')
      assert.equal(supports[0].fact, market.perspective.cited[0])
      assert.equal(supports[0].fact.evidence.result.net_score, 0)
      assert.equal(conflicts[0].fact, market.counterargument.cited[0])
      assert.equal(conflicts[0].fact.evidence, undefined)
      assert.deepEqual(context[0].fact, market.blindSpots[0].cited[0])
      assert.equal(context[0].fact.evidence.zone, trade ? facts[2].evidence.zone : zone)
      assert.equal(context[1].fact, undefined)
      assert.equal(context[1].section, 'challenge')
    }
    assert.deepEqual(snapshot, before)
  }
})
