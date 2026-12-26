import test from 'node:test'
import assert from 'node:assert/strict'
import { breakdown, horizons, samples } from '../src/performance.js'
import { contributions, weightAnalysis, overrideAnalysis } from '../src/weightPerformance.js'

function weights(values, coverage = 100) {
  return { version: 1, coverage, components: Object.entries(values).map(([key, [weight, points]]) => ({ key, weight, points })) }
}
function item(pips, patch = {}) {
  return { row: { method: 'weighted', side: 'long', ...patch }, status: 'complete',
    point: { pips, favorable_pips: Math.max(pips, 0), adverse_pips: Math.min(pips, 0) } }
}
const find = (rows, key) => rows.find(row => row.key === key)
const override = (severity, ...triggers) => ({ version: 1, severity, triggers })

test('the 55 points use all allocated windows once and signed totals already reflect trade side', () => {
  const setup = weights({
    latest: [36.67, 14.67], earlier_custom: [0, null], before_custom: [18.33, 7.33],
    structure: [15, -15], persistence: [5, -5], zones: [15, -15], daily: [7, -7], weekly: [3, -3],
  })
  const trade = weights({ latest: [30, -6], earlier_trade: [25, -5], structure: [15, 15], persistence: [5, 5],
    zones: [15, 0], daily: [7, 7], weekly: [3, -3] })
  const rows = [item(-9, { weights: setup }), item(12, { weights: trade, side: 'short' })]
  assert.deepEqual(contributions(rows[0].row), { strategy: 22, structure: -20, zones: -15, higher: -10, other: -45 })
  assert.deepEqual(contributions(rows[1].row), { strategy: -11, structure: 20, zones: 0, higher: 4, other: 24 })
  const report = weightAnalysis(rows)
  assert.equal(report.conflicting, 2)
  assert.equal(find(report.conflicts, 'otherNegative').mean, -9)
  assert.deepEqual(find(report.conflicts, 'otherPositive').matches, rows.slice(1))
  assert.equal(find(report.rows, 'strategy').average, 22)
  assert.equal(find(weightAnalysis(rows, 'opposed').rows, 'strategy').average, -11)
  assert.equal(find(weightAnalysis(rows, 'neutral').rows, 'zones').mean, 12)
})

test('partial coverage never turns an unavailable component into a neutral group or a false conflict', () => {
  const rows = [item(1, { weights: weights({ latest: [55, 22], zones: [15, null] }, 55) }),
    item(3, { weights: weights({ latest: [30, 6], earlier_trade: [25, null], structure: [15, -15] }, 45) }),
    item(0, { weights: null }), item(99, { method: 'legacy' })]
  const analysis = weightAnalysis(rows)
  assert.equal(analysis.comparable, 1)
  assert.equal(analysis.partial, 2)
  assert.equal(analysis.missing, 1)
  assert.equal(find(analysis.rows, 'strategy').average, 14)
  assert.equal(find(weightAnalysis(rows, 'neutral').rows, 'zones').n, 0)
  assert.equal(weightAnalysis(rows, 'aligned', true).n, 0)
})

test('conflicts separate both directions, exact hundredth ties, and agreement', () => {
  const reviews = [[2.2, 1.1, -3.3], [3, 3, -2], [-8, 2, 1], [2, 1, 1], [0, 0, 0]].map(
    ([a, b, c]) => item(0, { weights: weights({ latest: [30, a], earlier_trade: [25, b], structure: [15, c] }, 70) }))
  const { conflicts, comparable, conflicting } = weightAnalysis(reviews)
  assert.deepEqual(conflicts.map(c => c.n), [1, 1, 0, 0, 1])
  assert.equal(comparable, 5)
  assert.equal(conflicting, 3)
  assert.equal(find(conflicts, 'tie').flat, 1)
})

function decisions() {
  return [
    item(10, { baseline: 'strongly_supported', verdict: 'supported', advisory: 'strongly_supported',
      override: override('step', 'two_closes') }),
    item(-7, { baseline: 'strongly_supported', verdict: 'mixed', advisory: 'supported',
      override: override('cap', 'two_closes', 'critical_zone') }),
    item(0, { baseline: 'supported', verdict: 'mixed', advisory: 'supported',
      override: override('cap', 'three_closes') }),
    item(-2, { baseline: 'supported', verdict: 'supported', advisory: null, override: override('none') }),
    item(80, { baseline: 'supported', verdict: 'supported', override: null }),
    item(90, { baseline: 'mixed', verdict: 'mixed', override: override('step', 'opposing_choch') }),
  ]
}

test('recorded rule checks, changes and threshold crossings count distinct eligible reviews', () => {
  const rows = decisions()
  const report = overrideAnalysis(rows)
  assert.equal(report.missing, 1)
  assert.equal(report.lowered, 3)
  assert.equal(report.multiple, 1)
  assert.deepEqual(report.impact.map(r => r.n), [4, 2, 2])
  assert.equal(report.impact[0].rate, .25)
  assert.deepEqual(report.severity.map(r => r.n), [1, 1, 2])
  assert.deepEqual(report.changes.map(r => r.n), [0, 1, 1, 1, 1])
  assert.equal(find(report.triggers, 'two_closes').n, 2)
  assert.equal(find(report.triggers, 'opposing_choch').n, 0)
  assert.deepEqual(find(report.triggers, 'critical_zone').matches, [rows[1]])
  assert.equal(find(report.impact, 'removed').mean, -3.5)
})

test('paired comparisons start with the same reviews and distinguish a cap from a single step', () => {
  const rows = decisions()
  const paired = overrideAnalysis(rows, false, true)
  assert.deepEqual(paired.impact.map(r => r.n), [3, 1, 2, 3, 0])
  assert.equal(paired.impact[0].mean, 1)
  assert.equal(find(paired.impact, 'aiRemoved').rate, null)
  const strong = overrideAnalysis(rows, true, true)
  assert.deepEqual(strong.impact.map(r => r.n), [2, 0, 2, 1, 1])
  assert.deepEqual(find(strong.impact, 'aiRemoved').matches, [rows[1]])
  assert.equal(strong.changes.length, 3)
})

test('selection by timing, review order, checkpoint and while-open restrictions precedes both analyses', () => {
  const base = { ...decisions()[0].row, weights: weights({ latest: [55, 11] }, 55), timing: 'forward',
    checkpoints: horizons.map(bars => ({ bars, pips: 3, favorable_pips: 4, adverse_pips: 0, status: 'complete' })) }
  const rows = ['pending', 'gap', 'unavailable', 'complete'].map((status, i) => ({
    ...base, group_id: i, checkpoints: base.checkpoints.map(c => c.bars === 6 ? { ...c, status, after_exit: true } : c),
  }))
  rows.push({ ...base, group_id: 0 }, { ...base, timing: 'revised', group_id: 4 })
  const picked = samples(rows, { method: 'weighted', side: 'both', every: false }).forward
  for (const [bars, heldOnly, count] of [[3, true, 4], [6, false, 1], [6, true, 0]]) {
    const { items } = breakdown(picked, bars, heldOnly)
    assert.equal(weightAnalysis(items).n, count)
    assert.equal(overrideAnalysis(items).n, count)
  }
})
