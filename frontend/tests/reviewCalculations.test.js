import assert from 'node:assert/strict'
import test from 'node:test'
import { capturedHistory } from '../src/reviewCalculations.js'
import { evidenceSections } from '../src/reviewEvidenceSections.js'
import { earlierEvidence, filterInputs, inputRows, readInputArchive } from '../src/reviewInputData.js'

const start = '2026-10-20T17:00:00Z'
const end = '2026-10-20T21:00:00Z'
const row = { candle_id: 'C1', open_time: start, close_time: end, complete: true, net_score: 0 }
const later = { ...row, open_time: end, close_time: '2026-10-21T01:00:00Z', net_score: 5 }
const period = { start, end, complete: true, candle_count: 1, net_score: 0 }
const history = { version: 1, alignment: { total: 1 }, recent_candles: [row], earlier_score_blocks: [] }
const weighting = {
  side: 'short', through: end, score: 0, verdict: 'neutral',
  components: [{ ...period, key: 'latest', base_weight: 20, weight: 55, points: 0 }],
  overrides: { recent: [row], triggers: [], critical_zones: [] },
}
const rule_set = { name: 'Saved rules', factors: [{ id: 'momentum', name: 'Momentum' }] }
const times = { cutoff_at: '2026-10-20T21:05:00Z', data_through: end }
const setup = { ...times, entry: { direction: 'short' }, rule_evaluation: { rule_set }, source_candles: [row, later] }
const result = { overall_assessment: { fact_ids: ['score_custom'] }, independent_review: {} }
const review = {
  requested_model: 'saved-model', result,
  score_context: { history, full: period, custom: period, session: period, latest: period, weighting,
    reconstruction_key: 'internal', facts: [{ id: 'score_custom', text: 'Saved custom score' }] },
}
const trade = {
  ...times, trade: { direction: 'long', entry_at: start }, rule_set, trade_revision: 3, full_trade: { candles: [row] },
  catalog: { facts: [{ id: 'F1', text: 'Close', evidence: { scope: 'recent', result: row } }],
    readout: { hold_closes: 1, strategy_alignment: 'neutral', market_net_score: 0, hold_alignment: { total: 1 },
      price_action: { status: 'no_zones', matches: [] }, earlier_score_blocks: [], factor_history: [] } },
}

function read(snapshot, data) {
  const input = JSON.stringify({ ...times, facts: [], conditions: [], ...data })
  return readInputArchive({ request: { model: review.requested_model, instructions: 'Saved', input } }, review, snapshot)
}

test('the selected setup supplies score windows and searchable calculations without inventing citations', () => {
  const data = earlierEvidence(review, setup)
  assert.equal(data.score_windows.custom.net_score, 0)
  assert.equal(data.score_windows.reconstruction_key, undefined)
  const rows = inputRows(data, result, 'overall', { weighting })
  const select = query => filterInputs(rows, query, 'calculations', 'uncited').map(item => item.calc)
  assert.deepEqual(select(''), ['weighting', 'checks', 'ruleset', 'windows', 'history'])
  assert.deepEqual(select('Custom Oct 20'), ['windows'])
  assert.deepEqual(select('C1 2026-10-20T21'), ['history'])
  assert.deepEqual(select('base weight'), ['weighting'])
  assert.deepEqual(select('Momentum'), ['ruleset'])
  assert.deepEqual(filterInputs(rows, '', 'all', 'here').map(item => item.id), ['score_custom'])
  assert.equal(rows.filter(item => item.calc).every(item => item.id === null), true)
  assert.equal(rows.some(item => item.group === 'rules'), false)
})

test('the Overall contribution and check records are separate from individual assessment signals', () => {
  const data = earlierEvidence(review, setup)
  const overall = { weighting, verdict: 'neutral' }
  for (const type of ['overall', 'strategy', 'market']) {
    const rows = inputRows(data, result, type, overall)
    const items = evidenceSections(rows, review, setup, type, overall).flatMap(s => s.items)
    const find = calc => items.find(item => item.calc === calc)
    assert.equal(items.length, rows.length)
    assert.equal(find('weighting').section, type === 'overall' ? 'Scoring inputs' : 'Additional evidence')
    assert.equal(find('checks').section, type === 'overall' ? 'Conditional overrides' : 'Additional evidence')
    if (type !== 'overall') assert.equal(find('weighting').topic, 'Overall only')
  }
})

test('an archived request must agree with the selected attempt even if it shares a cutoff', () => {
  const data = earlierEvidence(review, setup)
  const reordered = Object.fromEntries(Object.entries(data.weighting).reverse())
  assert.deepEqual(read(setup, { ...data, weighting: reordered }).data.weighting, weighting)
  assert.throws(() => read(setup, { ...data, weighting: { ...weighting, score: 1 } }))
  assert.throws(() => read(setup, { ...data, score_windows: { ...data.score_windows, custom: { ...period, start: end } } }))
  const saved = earlierEvidence(review, trade)
  assert.throws(() => read(trade, { ...saved, trade_revision: 2 }))
  assert.throws(() => read(trade, { ...saved, readout: { ...saved.readout, hold_closes: 2 } }))
  assert.throws(() => read(trade, { ...saved, trade: { ...trade.trade, direction: 'short' } }))
})

test('history is tied to completed candles by the cutoff and cannot be filled from chart prices', () => {
  const data = earlierEvidence(review, setup)
  assert.deepEqual(capturedHistory(data, setup).recent, [row])
  assert.equal(capturedHistory(data, { ...setup, cutoff_at: start }), null)
  assert.equal(capturedHistory(data, { ...setup, source_candles: [{ ...row, complete: false }, later] }), null)
  const other = { ...history, recent_candles: [later] }
  assert.equal(capturedHistory({ score_windows: { full: period, history: other } }, setup), null)
  const saved = earlierEvidence(review, trade)
  assert.deepEqual(capturedHistory(saved, trade).recent, [row])
  assert.equal(capturedHistory({ ...saved, facts: [] }, trade), null)
  assert.equal(capturedHistory(saved, { ...trade, trade: { ...trade.trade, entry_at: end } }), null)
})

test('trade price action remains visible without zones and older or failed reviews get no invented totals', () => {
  const data = earlierEvidence(review, trade)
  for (const [type, label] of [['strategy', 'Price action'], ['market', 'Strategy & zones']]) {
    const rows = inputRows(data, result, type)
    assert.equal(rows.find(r => r.calc === 'alignment').detail.market_net_score, 0)
    const items = evidenceSections(rows, { result }, trade, type).flatMap(s => s.items)
    assert.equal(items.find(r => r.calc === 'price').section, label)
    assert.equal(items.filter(r => r.calc === 'history').length, 1)
  }
  assert.equal(inputRows(data, null, 'strategy').some(r => r.calc), false)
  assert.deepEqual(inputRows(earlierEvidence({}, times), {}, 'overall'), [])
  assert.equal(inputRows({ weighting }, result, 'overall').some(r => r.calc), false)
})
