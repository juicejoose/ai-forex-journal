import test from 'node:test'
import assert from 'node:assert/strict'
import { factorGroups, factorNames, reading } from '../src/factorPerformance.js'
import { samples, breakdown, horizons } from '../src/performance.js'

function review(id, pips, factors, extra = {}) {
  return {
    review_id: id, group_id: id, side: 'long', strategy_version: 8, timing: 'forward', method: 'weighted',
    factors, checkpoints: horizons.map(bars => ({ bars, status: 'complete', pips,
      favorable_pips: Math.max(pips, 0), adverse_pips: Math.min(pips, 0) })), ...extra,
  }
}

const options = { method: 'weighted', side: 'both', every: false }
const group = (items, key) => factorGroups(items, true).find(row => row.key === key)

test('short signals and pips are already relative to the side, including opposed and flat observations', () => {
  const reviews = [
    review('a', 12, { ema_sma: 2, rsi_extreme: -.5 }, { side: 'short' }),
    review('b', 0, { ema_sma: 1, rsi_extreme: 0 }),
    review('c', -6, { ema_sma: -1, rsi_extreme: .5 }, { side: 'short' }),
  ]
  const { items } = breakdown(reviews, 6)
  const row = group(items, 'ema_sma')
  const [aligned, opposed, neutral] = row.cells
  assert.equal(aligned.n, 2)
  assert.equal(aligned.rate, .5)
  assert.equal(aligned.mean, 6)
  assert.equal(aligned.flat, 1)
  assert.equal(opposed.mean, -6)
  assert.equal(opposed.rate, 0)
  assert.equal(neutral.rate, null)
  assert.deepEqual(row.children.map(r => r.label), ['2 points', '1 point'])
  assert.deepEqual(group(items, 'rsi_extreme').cells.map(c => c.n), [1, 1, 1])
})

test('pace, point magnitude and strongest saved zone match lead to the exact contributing reviews', () => {
  const { items } = breakdown([
    review('a', 6, { momentum: .5, pace: 'slowing', net: 2.5, zones: 12, event: 'rejection' }),
    review('b', -4, { momentum: -.5, pace: 'slowing', net: -2.5, zones: 0, event: 'opposed' }),
    review('c', 12, { momentum: 1, pace: 'accelerating', net: 1, zones: 0, event: 'no_match' }),
    review('d', -8, { momentum: 1, net: 0 }),
  ], 6)
  const momentum = group(items, 'momentum')
  assert.equal(momentum.cells[0].n, 3)
  const slow = momentum.children.find(r => r.label === 'Slowing')
  assert.deepEqual(slow.cells[0].matches, [items[0]])
  assert.deepEqual(slow.cells[1].matches, [items[1]])
  assert.equal(momentum.children.find(r => r.label === 'Pace unavailable').cells[0].n, 1)
  const net = group(items, 'net')
  assert.deepEqual(net.children[0].cells.map(c => c.n), [1, 1, 0])
  assert.equal(net.children[0].label, '2.5 points')
  const zones = group(items, 'zones')
  assert.equal(zones.missing, 1)
  assert.deepEqual(zones.cells.map(c => c.n), [1, 0, 2])
  assert.deepEqual(zones.children.find(r => r.label === 'Rejection').cells[0].matches, [items[0]])
  assert.match(reading('zones', items[1].row.factors), /Neutral.*Opposing matches/)
})

test('missing evidence is never a neutral reading or a reason to substitute another assessment', () => {
  const reviews = [review('a', -7, undefined, { strategy_version: 7 }),
    review('b', 20, { weekly: 3 }, { group_id: 'a' }), review('c', 2, { weekly: null, daily: 0 })]
  const rows = samples(reviews, options).forward
  const { items } = breakdown(rows, 6)
  assert.equal(group(items, 'weekly').missing, 2)
  assert.equal(group(items, 'weekly').cells[2].n, 0)
  assert.equal(group(items, 'daily').cells[2].n, 1)
  assert.deepEqual(samples(reviews, { ...options, version: '8' }).forward, [reviews[2]])
  assert.deepEqual(samples(reviews, { ...options, version: '8', every: true }).forward, reviews.slice(1))
  assert.equal(reading('weekly', null), 'Unavailable')
})

test('each horizon respects the overview exclusions for missing prices and post-exit checkpoints', () => {
  const rows = ['complete', 'pending', 'gap', 'unavailable'].map((status, i) => {
    const row = review(status, i, { structure: 15 })
    row.checkpoints[1].status = status
    row.checkpoints[2].after_exit = true
    return row
  })
  const counts = held => horizons.map(h => group(breakdown(rows, h, held).items, 'structure').cells[0].n)
  assert.deepEqual(counts(false), [4, 1, 4])
  assert.deepEqual(counts(true), [4, 1, 0])
  assert.equal(group(breakdown(rows, 6).items, 'structure').missing, 0)
})

test('legacy reviews use their own RSI source and never imply missing weighted signals', () => {
  const older = { row: { strategy_version: 5 } }
  const newer = { row: { strategy_version: 8 } }
  assert.equal(factorNames([older], false).rsi_extreme, 'RSI14')
  assert.equal(factorNames([newer], true).rsi_extreme, 'RSI-based MA')
  assert.match(factorNames([older, newer], false).rsi_extreme, /version dependent/)
  assert.equal(factorNames([older], false).structure, undefined)
})
