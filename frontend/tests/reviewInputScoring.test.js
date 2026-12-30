import assert from 'node:assert/strict'
import test from 'node:test'
import { inputScoring } from '../src/reviewInputScoring.js'
import { reviewInputGuide } from '../src/reviewInputGuide.js'

function inputScoringRows(...args) {
  const { title, detail, sections } = inputScoring(...args)
  return [[title, detail], ...sections.flatMap(s => s.rows)]
}

const review = { result: { assessment: 'mixed', independent_review: { check_id: 'W3' } } }
const text = (tab, snapshot, overall) => inputScoringRows(review, snapshot, tab, overall).flat().join(' ')

test('the unscored perspective and strategy use separate rules even when the review has an overall score', () => {
  const overall = { weighting: { score: 80 } }
  const market = text('market', {}, overall)
  assert.match(market, /AI Second Eye · Unscored.*Future check · W3/)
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
    score: 42, coverage: 97, verdict: 'supported', side: 'long', max_points: 5, components: [
      { key: 'latest', candle_count: 1, points: 22, weight: 55 },
      { key: 'earlier_trade', candle_count: 0, points: null, weight: 0 },
      { key: 'structure', weight: 15, points: 15 }, { key: 'persistence', weight: 5, points: 5 },
      { key: 'zones', weight: 15, points: 0, event: 'opposed' },
      { key: 'daily', weight: 7, points: 0 }, { key: 'weekly', weight: 3, points: null },
    ],
    overrides: { one_step: 'mixed', triggers: ['critical_zone'], severity: 'cap',
      recent: [], critical_zones: [{ id: 'Z1', status: 'broken' }] },
  } }
  const rows = text('overall', { trade: {} }, overall)
  assert.match(rows, /\+42\/100 · Supported/)
  assert.match(rows, /Unavailable · Weekly direction.*97%/)
  assert.match(rows, /Empty periods · Earlier in trade/)
  assert.match(rows, /Zone reactions · 0 pts.*canceled out/)
  assert.match(rows, /already includes momentum/)
  assert.match(rows, /Official verdict · Mixed evidence.*Critical zone broken/)
  const { sections } = inputScoring(review, { trade: {} }, 'overall', overall)
  assert.deepEqual(sections.map(s => s.role), ['Scoring inputs', 'Conditional overrides', 'Interpretive context', 'Event timing'])
  assert.equal(sections[0].tag, '97% coverage')
  assert.ok(sections[0].rows.some(([label]) => label === 'Daily & weekly · 0 pts · Partial'))
  assert.equal(sections[1].tag, '1 match')
  assert.match(sections[1].rows.find(([title]) => title === 'Critical zones')[2], /Matched · Critical zone broken/)
  assert.ok(!sections[0].rows.flat().some(text => text.includes('Critical zone')))
  const earlier = inputScoring(review, {}, 'overall', {
    verdict: 'supported', weighting: { ...overall.weighting, overrides: null },
  })
  assert.deepEqual(earlier.sections[1].rows, [])
  assert.match(earlier.sections[1].empty, /no saved override checks/)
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
  assert.deepEqual(inputScoring({ ...review, status: 'failed' }, {}, 'strategy', null).sections, [])
})

test('both readers follow only the active input guide and preserve its empty states', () => {
  for (const trade of [true, false]) {
    const snapshot = trade ? { trade: { direction: 'long' } } : {}
    const current = { result: { ...review.result, overall_assessment: { verdict: 'mixed' } } }
    const shared = { scope: 'all', category: 'primary_signal', use: 'signal' }
    const market = { scope: 'market', category: 'market_condition', use: 'context' }
    const groups = { strategy: shared, score_history: { ...shared, use: 'context' }, premise: { ...shared, use: 'context' },
      structure: market, volatility: market, news: market, challenge: market,
      forming: { scope: 'overall', category: 'provisional', use: 'context' } }
    const saved = { version: 1, groups }
    if (trade) snapshot.evidence_classification = saved
    else current.score_context = { evidence_classification: saved }
    const before = structuredClone({ current, snapshot })
    const overall = { label: 'Mixed evidence' }
    for (const type of ['overall', 'strategy', 'market']) {
      const { sections } = inputScoring(current, snapshot, type, overall)
      const layout = list => list.map(({ role, tone }) => [role, tone])
      assert.deepEqual(layout(sections), layout(reviewInputGuide(current, snapshot, type, overall).sections))
      assert.ok(sections.every(s => s.rows.length || s.empty))
      const content = sections.flatMap(s => s.rows).flat().join(' ')
      if (type === 'strategy') {
        assert.match(sections.at(-1).empty, /No event schedule/)
        assert.match(sections.find(s => s.role === (trade ? 'Price action' : 'Zone confirmation')).empty, /No zone evidence/)
        assert.doesNotMatch(content, /Future check|Official releases/)
      } else if (type === 'market') {
        assert.match(content, /Official releases.*Future check · W3/)
        assert.doesNotMatch(content, /Scheduled events|Forming H4 candle|Python baseline/)
      } else {
        assert.match(content, /Forming H4 candle/)
        assert.doesNotMatch(content, /\/100|Python baseline/)
      }
    }
    assert.deepEqual({ current, snapshot }, before)
  }
})

test('trade alignment with no eligible close never shows an earlier directional label', () => {
  const readout = { strategy_alignment: 'supported', hold_closes: 0, factor_history: [],
    price_action: { status: 'awaiting_close', matches: [] } }
  const snapshot = { trade: { direction: 'long' }, catalog: { readout } }
  const score = () => inputScoring(review, snapshot, 'strategy', null)
  assert.match(score().title, /No new H4 close since entry/)
  assert.match(score().sections.find(s => s.role === 'Price action').rows[0][0], /Awaiting/)
  readout.hold_closes = 3
  snapshot.covers_latest_close = false
  assert.match(score().title, /Insufficient evidence/)
  assert.doesNotMatch(JSON.stringify(score()), /Favors your long/)
  snapshot.covers_latest_close = true
  readout.price_action.status = 'mixed'
  assert.match(score().title, /Favors your long/)
  assert.match(score().sections.find(s => s.role === 'Price action').rows[0][0], /Mixed zone signals/)
})
