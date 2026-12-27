import assert from 'node:assert/strict'
import test from 'node:test'
import { strategyTree } from '../src/strategyTree.js'

const close = '2026-10-20T17:00:00Z'
const row = { close_time: close, net_score: 1, bullish_points: 1, bearish_points: 0,
  factors: [{ name: 'RSI14', outcome: 'bullish', bullish_points: 1, reason: 'Below the saved threshold.',
    evidence: [{ close_time: close, values: { rsi14: 28 } }] }] }
const rules = { version: 1, max_points: 4, factors: [{ name: 'RSI14', bullish: 'At most 30.', bearish: 'At least 70.' }] }
const base = { cutoff_at: close, data_through: close }
const setup = { ...base, entry: { direction: 'short' }, rule_evaluation: { rule_set: rules, candles: [row] } }
const review = { result: { assessment: 'mixed', explanation: 'The time windows differ.' } }
const find = (nodes, id) => nodes.find(node => node.id === id)

test('setup strategy uses its saved rules, ranges and citations, separate from the overall verdict', () => {
  const snapshot = { ...setup, catalog: { facts: [{ id: 'F1', role: 'conflicts', text: 'RSI opposed the short.' }],
    conditions: [{ id: 'W1', text: 'Watch resistance.' }] } }
  const { summary, calculation, interpretation, guide } = strategyTree({ snapshot,
    review: { result: { ...review.result, overall_assessment: 'supported', supporting_facts: ['S1'],
      conflicting_facts: ['F1'], watch_conditions: ['W1'] },
    score_context: { facts: [{ id: 'S1', role: 'supports', text: 'The custom range favored the short.' }] } },
    windows: [['Custom range', { net_score: -1.5, candle_count: 3 }]] })
  assert.equal(summary, 'Mixed evidence')
  assert.match(guide.interpretation, /setup label/)
  assert.equal(find(calculation, 'factor-rules').target, 'inputs')
  assert.equal(find(calculation, 'factor-rules').subsection, 'guide')
  assert.deepEqual(find(calculation, 'factor-rules').rows, [['RSI14', 'Bullish · At most 30.\nBearish · At least 70.']])
  assert.match(find(calculation, 'factor-net').rows[0][1], /RSI14 28.00/)
  assert.deepEqual(find(calculation, 'score-windows').rows[0], ['Custom range', '-1.50 · 3 H4 closes'])
  assert.deepEqual(find(interpretation, 'citations').rows, [
    ['Support · S1', 'The custom range favored the short.'], ['Conflict · F1', 'RSI opposed the short.']])
  assert.deepEqual(find(interpretation, 'watch-checks').rows, [['Watch · W1', 'Watch resistance.']])
})

test('trade strategy distinguishes a positive market net from alignment with a short and checks its premise', () => {
  const readout = { hold_closes: 2, strategy_alignment: 'contradicted', factor_history: [],
    price_action: { status: 'no_zones', matches: [] } }
  const snapshot = { ...base, trade: { direction: 'short', entry_at: '2026-10-20T08:00:00Z' },
    covers_latest_close: true, latest: row, rule_set: rules, catalog: { readout } }
  const tree = strategyTree({ snapshot, review: { result: { assessment: 'contradicted', summary: 'Against the short.',
    premise_checks: [{ window: 'at_entry', status: 'challenged', excerpt: 'RSI high', explanation: 'RSI was low.' }] } } })
  assert.equal(tree.summary, 'Opposes your short')
  assert.match(tree.guide.calculation, /negative net supports your short/)
  assert.equal(find(tree.calculation, 'factor-net').value, '+1.00')
  assert.deepEqual(find(tree.interpretation, 'premise-checks').rows, [['Challenged · At entry', '“RSI high” RSI was low.']])

  const pending = strategyTree({ review, snapshot: { ...snapshot, trade: { direction: 'short', entry_at: close },
    entry_score: { candle: row }, catalog: { readout: { ...readout, hold_closes: 0 } } } })
  assert.equal(pending.summary, 'No new H4 close since entry')
  assert.match(pending.guide.calculation, /entry score is the reference/)
  assert.equal(find(pending.calculation, 'factor-net').title, 'Entry baseline')
})

test('strategy only presents verified readings and reactions at the saved cutoff', () => {
  const event = time => ({ role: 'supports', id: time, evidence: { pattern_zone_id: 'Z1',
    pattern_event: { close_time: time, direction: 'bearish', kind: 'rejection' } } })
  const future = '2026-10-20T21:00:00Z'
  const snapshot = { ...setup, zones: [{ id: 'Z1', label: 'Ceiling', patterns: { status: 'covered' } }],
    catalog: { facts: [event(close), event(future)] },
    rule_evaluation: { candles: [{ ...row, close_time: future }] } }
  const { calculation } = strategyTree({ review, snapshot })
  assert.equal(find(calculation, 'factor-net').value, 'Unavailable')
  assert.equal(find(calculation, 'factor-net').target, 'inputs')
  assert.equal(find(calculation, 'factor-rules'), undefined)
  assert.equal(find(calculation, 'zone-action').summary, '1 current reaction')
  assert.deepEqual(find(calculation, 'zone-action').rows[0], ['Ceiling', 'Bearish rejection · rule met · supports'])
})

test('each zone comparison uses the saved assessment windows and keeps unavailable history distinct from no matches', () => {
  for (const trade of [true, false]) {
    const [before, after] = trade ? ['through_entry', 'since_entry'] : ['before_range', 'in_range']
    const zone = { id: 'Z1', label: 'Ceiling', kind: 'resistance', history: { visit_count: 2 },
      patterns: { windows: { [before]: { eligible_closes: 0, counts: null },
        [after]: { eligible_closes: 4, counts: { breakout: 1 } } } } }
    const snapshot = trade ? { ...base, trade: { direction: 'long' },
      catalog: { facts: [{ id: 'F1', evidence: { zone } }] } } : setup
    const data = trade ? review : { ...review, score_context: { zone_reviews: { Z1: zone } } }
    const node = find(strategyTree({ review: data, snapshot }).calculation, 'zone-history')
    assert.equal(node.target, 'zones')
    assert.deepEqual(node.rows[1], [trade ? 'Through entry' : 'Before range', 'No eligible closes'])
    assert.deepEqual(node.rows[2], [trade ? 'Since entry' : 'In range', '4 eligible closes · Breakouts 1'])
  }
})
