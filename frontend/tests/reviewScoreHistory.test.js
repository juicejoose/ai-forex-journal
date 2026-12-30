import assert from 'node:assert/strict'
import test from 'node:test'
import { historyFactors } from '../src/reviewScoreHistory.js'

const time = n => new Date(Date.UTC(2026, 9, 18, 21 + 4 * n)).toISOString()
const reading = n => ({ candle_id: 'C' + n, open_time: time(n - 1), close_time: time(n), values: { momentum: n / 1000 } })
const state = { factor_id: 'momentum', outcome: 'bullish', bullish_points: 0.5, bearish_points: 0 }
const row = { candle_id: 'C3', open_time: time(2), close_time: time(3), factors: [state] }
const result = { ...state, name: 'Momentum', reason: 'Saved explanation', evidence: [reading(1), reading(2), reading(3)],
  momentum_change: { pace: 'slowing' } }
const fact = { id: 'F4', evidence: { candle_id: row.candle_id, factor_id: state.factor_id, result } }

test('individual scores show their frozen factor readings or the exact setup catalog match', () => {
  const before = structuredClone({ row, fact })
  assert.deepEqual(historyFactors({ ...row, factors: [result] }), [result])
  assert.deepEqual(historyFactors(row, [fact]), [result])
  assert.deepEqual(historyFactors(row), [state])
  assert.deepEqual(historyFactors({ ...row, complete: false }, [fact]), [])
  assert.deepEqual(historyFactors({}), [])
  assert.deepEqual({ row, fact }, before)
})

test('ambiguous IDs, mismatched factors and revised points cannot supply setup indicator detail', () => {
  assert.deepEqual(historyFactors(row, [fact, fact]), [state])
  for (const change of [{ candle_id: 'C2' }, { factor_id: 'rsi_extreme' },
    { result: { ...result, bullish_points: 1 } }, { result: { ...result, outcome: 'neutral' } },
    { result: { ...result, factor_id: 'ema_sma' } }]) {
    assert.deepEqual(historyFactors(row, [{ ...fact, evidence: { ...fact.evidence, ...change } }]), [state])
  }
})

test('later, incomplete or unrelated readings fall back to the original factor points', () => {
  for (const readings of [[reading(4), reading(3)], [reading(3), reading(4)], [reading(2)],
    [{ ...reading(2), complete: false }, reading(3)], [{ ...reading(3), candle_id: 'other' }],
    [{ ...reading(3), close_time: time(4) }], []]) {
    const invalid = { ...result, evidence: readings }
    assert.deepEqual(historyFactors({ ...row, factors: [invalid] }), [state])
    assert.deepEqual(historyFactors(row, [{ ...fact, evidence: { ...fact.evidence, result: invalid } }]), [state])
  }
})
