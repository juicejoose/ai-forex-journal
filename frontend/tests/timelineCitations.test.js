import assert from 'node:assert/strict'
import test from 'node:test'
import { overallEvidence } from '../src/assessmentInputs.js'
import { timelineCitations } from '../src/timelineCitations.js'

const first = { open_time: '2026-11-18T10:00:00Z', close_time: '2026-11-18T14:00:00Z' }
const last = { open_time: first.close_time, close_time: '2026-11-18T18:00:00Z' }
const through = last.close_time
const cutoff = '2026-11-18T18:01:00Z'
const fact = (id, role, evidence) => ({ id, role, evidence, text: 'Saved ' + id })
const saved = facts => ({ catalog: { facts }, data_through: through, cutoff_at: cutoff })

test('setup citations respect roles, exact factors and selected range, without implying individual calendar events', () => {
  const snapshot = saved([
    fact('session', 'supports', { scope: 'summary' }),
    fact('factor', 'conflicts', { candle_id: 'C1', factor_id: 'ema_sma' }),
    fact('uncited', 'supports', { scope: 'latest' }),
    fact('wrong', 'conflicts', { scope: 'latest' }),
    fact('level', 'context', { zone: { id: 'Z1' } }),
  ])
  snapshot.rule_evaluation = { candles: [{ ...first, candle_id: 'C1', factors: [{ factor_id: 'ema_sma' }] }, last] }
  snapshot.catalog.conditions = [{ id: 'watch', kind: 'watch', text: 'Check the next close.' }]
  const review = { result: {
    supporting_facts: ['session', 'wrong', 'missing'], conflicting_facts: ['factor', 'score_custom'],
    context_facts: ['level', 'calendar'], watch_conditions: ['watch'], invalidation_conditions: ['watch'],
  }, score_context: { facts: [
    fact('score_custom', 'conflicts', { score_window: 'custom' }),
    fact('calendar', 'context', { economic_calendar: {} }),
  ] } }
  const rows = timelineCitations(review, snapshot, 'strategy')
  assert.deepEqual(rows.map(c => c.id), ['session', 'factor', 'level', 'score_custom', 'calendar', 'watch'])
  assert.deepEqual(rows.map(c => c.windowId), ['session', undefined, 'zone-Z1', 'custom', undefined, undefined])
  assert.deepEqual(rows.filter(c => c.bar).map(c => c.bar), [first])
  assert.equal(rows[4].summary, 'schedule')
  assert.deepEqual(rows[5].uses, ['Watch'])
  assert.deepEqual(timelineCitations(review, snapshot, 'market'), [])
  assert.deepEqual(timelineCitations({ ...review, status: 'failed' }, snapshot, 'strategy'), [])
})

test('trade history and entry comparisons are separate from directly referenced H4 closes', () => {
  const snapshot = saved([
    fact('base', 'context', { scope: 'entry' }), fact('now', 'context', { scope: 'latest' }),
    fact('hold', 'context', { scope: 'full_trade' }), fact('bar', 'context', { scope: 'recent', result: last }),
    fact('change', 'change', { result: last }), fact('calendar', 'context', { scope: 'economic_calendar' }),
  ])
  Object.assign(snapshot, { trade: { entry_at: first.close_time }, entry_score: { candle: first },
    latest: last, recent_candles: [last], premise_evidence: [
      { id: 'P1', window: 'at_entry', through: first.close_time, text: 'Close near support.' },
      { id: 'P2', window: 'since_entry', through, text: 'Later close.' },
    ] })
  const review = { result: { context_facts: ['base', 'now', 'hold', 'bar', 'calendar'], change_facts: ['change'],
    premise_checks: [{ window: 'at_entry', evidence_ids: ['P1', 'P2'] }] } }
  const rows = timelineCitations(review, snapshot, 'strategy')
  assert.deepEqual(rows.filter(c => c.bar).map(c => [c.id, c.bar]), [['base', first], ['now', last], ['bar', last]])
  assert.deepEqual(rows.filter(c => c.windowId).map(c => c.windowId), ['entry', 'latest', 'hold'])
  assert.equal(rows.find(c => c.id === 'calendar').summary, 'schedule')
  assert.deepEqual(rows.filter(c => c.group === 'premise').map(c => c.id), ['P1'])
  snapshot.data_through = first.close_time
  assert.deepEqual(timelineCitations(review, snapshot, 'strategy').filter(c => c.bar).map(c => c.id), ['base'])
})

function marketReview() {
  const observation = { explanation: 'Check support.', fact_ids: ['F1'] }
  const report = { id: 'cpi', at: through, observed_at: cutoff, title: 'US CPI', result: 'Monthly change',
    url: 'https://www.bls.gov/news.release/cpi.nr0.htm' }
  return { score_context: { market_context: { version: 'review_context_v1', through,
    structure: { direction: 'rising', highs: [], lows: [] }, daily: { periods: [] }, weekly: { periods: [] },
    news: { as_of: cutoff, reports: [report] } } }, result: {
    supporting_facts: ['F1'], independent_review: {
      perspective: observation, counterargument: observation, blind_spots: [observation], check_id: null,
      market_read: 'H4 is rising.', news_read: { explanation: 'Inflation was reported.', fact_ids: ['cpi'] },
    },
    overall_assessment: { ...observation, context_ids: ['news', 'structure', 'counterargument'], verdict: 'supported' },
  } }
}

test('market release IDs cannot cite catalog facts, and Overall never inherits individual release or market citations', () => {
  const review = marketReview()
  const snapshot = saved([fact('F1', 'supports', { scope: 'summary' }), fact('cpi', 'context', {})])
  const market = timelineCitations(review, snapshot, 'market')
  assert.deepEqual(market.map(c => c.group), ['facts', 'reports'])
  assert.deepEqual(market[0].uses, ['Perspective', 'Counterargument', 'Blind spot 1'])
  assert.equal(market[1].id, 'cpi')
  const overall = timelineCitations(review, snapshot, 'overall', overallEvidence(review, snapshot))
  assert.deepEqual(overall.map(c => c.id), ['F1', 'structure', 'news', 'counterargument'])
  assert.deepEqual(overall[0].uses, ['Verdict explanation'])
  assert.equal(overall[1].windowId, 'structure')
  assert.equal(overall[2].summary, 'news')
  assert.deepEqual(timelineCitations(review, snapshot, 'overall', null), [])
  review.score_context.market_context.news.reports[0].observed_at = '2026-11-18T18:02:00Z'
  assert.deepEqual(timelineCitations(review, snapshot, 'market').map(c => c.id), ['F1'])
})

test('only validated second opinions reference triggered rules, independently of the verdict explanation', () => {
  const review = marketReview()
  const snapshot = saved([fact('F1', 'supports', { scope: 'summary' }), fact('F2', 'conflicts', {})])
  const triggers = ['three_closes', 'two_closes', 'critical_zone']
  const opinion = { would_downgrade: true, explanation: 'Opposition.', fact_ids: ['F2'],
    context_ids: ['structure'], rule_ids: ['three_closes', 'critical_zone'] }
  review.result.overall_assessment.second_opinion = opinion
  const verified = overallEvidence(review, snapshot)
  review.score_context.weighting = { overrides: { triggers } }
  assert.equal(verified.advisory, null)
  assert.ok(!timelineCitations(review, snapshot, 'overall', verified).some(c => c.uses.includes('Second opinion')))
  const rows = timelineCitations(review, snapshot, 'overall', { ...verified, advisory: opinion })
  assert.deepEqual(rows.find(c => c.id === 'structure').uses, ['Verdict explanation', 'Second opinion'])
  assert.deepEqual(rows.find(c => c.id === 'F2').uses, ['Second opinion'])
  assert.deepEqual(rows.filter(c => c.group === 'rules').map(c => c.windowId ?? c.summary),
    ['override-three_closes', 'critical_zone'])
})

test('a specific latest reaction is distinct from past context and duplicate IDs cannot identify a source', () => {
  const event = { kind: 'breakout', direction: 'bullish', close_time: through }
  const snapshot = saved([
    fact('latest', 'supports', { pattern_event: event, pattern_zone_id: 'Z1' }),
    fact('earlier', 'context', { pattern_event: { ...event, close_time: first.close_time }, pattern_zone_id: 'Z1' }),
    fact('duplicate', 'supports', { scope: 'summary' }),
    fact('missing-text', 'supports', {}),
  ])
  snapshot.zones = [{ id: 'Z1' }]
  snapshot.catalog.facts.at(-1).text = null
  const review = { score_context: { facts: [fact('duplicate', 'supports', { score_window: 'custom' })] },
    result: { supporting_facts: ['latest', 'duplicate', 'missing-text'], context_facts: ['earlier'] } }
  const rows = timelineCitations(review, snapshot, 'strategy')
  assert.deepEqual(rows.map(c => [c.id, c.windowId]), [['latest', 'reaction-latest'], ['earlier', undefined]])
  assert.deepEqual(timelineCitations(review, {}, 'strategy'), [])
})
