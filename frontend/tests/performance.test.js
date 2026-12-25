import test from 'node:test'
import assert from 'node:assert/strict'
import { samples, comparison, statistics, breakdown, validReport, horizons } from '../src/performance.js'

const defaults = { method: 'weighted', side: 'both', every: false }
const date = '2026-10-19T21:00:00Z'
function row(id, pips, extra = {}) {
  return {
    group_id: id, review_id: id, method: 'weighted', timing: 'forward', side: 'long',
    assessed_at: date, cutoff_at: date, reference: { value: 1.12 }, baseline: 'supported',
    verdict: 'mixed', advisory: 'supported',
    checkpoints: horizons.map(bars => ({ bars, pips, status: 'complete',
      favorable_pips: Math.max(pips, 0) + 1, adverse_pips: Math.min(pips, 0) - 2 })),
    ...extra,
  }
}

test('first eligible review is chosen before prices, including setup revisions and pending trades', () => {
  const first = row('a', -5)
  first.checkpoints[2].status = 'pending'
  const second = row('b', 50, { group_id: 'a' })
  const edit = row('c', 7, { group_id: 'a', timing: 'revised' })
  const late = row('d', -10, { group_id: 'a', timing: 'late' })
  const rows = [first, second, edit, late]
  const groups = samples(rows, defaults)
  assert.deepEqual(groups, { forward: [first], retrospective: [edit] })
  assert.equal(breakdown(groups.forward, 6).totals.mean, -5)
  assert.equal(breakdown(groups.forward, 12).totals.n, 0)
  assert.deepEqual(samples(rows, { ...defaults, every: true }), { forward: [first, second], retrospective: [edit, late] })
})

test('source method, direction and timing are never pooled', () => {
  const old = row('old', 1, { method: 'legacy' })
  const short = row('short', 3, { side: 'short' })
  const past = row('past', 5, { timing: 'historical' })
  const exited = row('closed', 9, { timing: 'already_exited' })
  const rows = [old, short, past, exited]
  assert.deepEqual(samples(rows, { ...defaults, side: 'long' }), { forward: [], retrospective: [past, exited] })
  assert.deepEqual(samples(rows, defaults).forward, [short])
  assert.deepEqual(samples(rows, { ...defaults, method: 'legacy' }).forward, [old])
})

test('flat stays in the denominator and pending, missing or unavailable prices are never zeroes', () => {
  const rows = [row('a', 9), row('b', -3), row('c', 0)]
  for (const status of ['pending', 'gap', 'unavailable']) {
    const next = row(status, 500)
    next.checkpoints[1] = { bars: 6, status }
    rows.push(next)
  }
  const view = breakdown(rows, 6)
  assert.deepEqual(view.totals, { n: 3, favorable: 1, flat: 1, adverse: 1, rate: 1/3, mean: 2, high: 4, low: -3 })
  assert.equal(view.counts.gap, 1)
  assert.equal(view.counts.pending, 1)
  assert.equal(view.counts.unavailable, 1)
  assert.equal(breakdown(rows, 3).totals.n, 6)
  assert.equal(statistics([]).mean, null)
  assert.equal(statistics([]).rate, null)
})

test('checkpoint filters exclude exits and incompatible corrected entries from while-open data', () => {
  const closed = row('a', 5)
  closed.checkpoints[1].after_exit = true
  const corrected = row('b', -4, { timing: 'revised' })
  assert.equal(breakdown([closed, corrected], 6).afterExit, 1)
  assert.equal(breakdown([closed, corrected], 6, true).totals.n, 0)
  assert.equal(breakdown([closed, corrected], 3, true).totals.n, 1)
})

test('pair the same eligible reviews and separate official cap, AI step, agreement and missing opinions', () => {
  const changes = [
    {}, { verdict: 'supported' }, { verdict: 'supported', advisory: 'mixed' },
    { baseline: 'strongly_supported', advisory: 'supported' }, { advisory: null },
    { baseline: 'mixed', advisory: 'mixed' },
  ]
  const rows = changes.map((patch, i) => row('r' + i, i, patch))
  assert.deepEqual(rows.map(comparison), ['python', 'neither', 'ai', 'both', null, null])
  const official = breakdown(rows, 6)
  assert.equal(official.paired, 4)
  assert.deepEqual(official.comparisons.map(stat => stat.n), [1, 1, 1, 1])
  assert.equal(official.verdicts.find(stat => stat.key === 'mixed').n, 4)
  const baseline = breakdown(rows, 6, false, true)
  assert.equal(baseline.verdicts.find(stat => stat.key === 'mixed').n, 1)
  assert.equal(baseline.items[3].group, 'strongly_supported')
  assert.deepEqual(official.totals, baseline.totals)
  rows[0].checkpoints[1].status = 'pending'
  assert.equal(breakdown(rows, 6).paired, 3)
})

test('report validation refuses a wrong source, missing horizon and invalid numeric outcome', () => {
  const report = { source: 'setup', version: 1, as_of: date, skipped: {}, rows: [row('abc', 1)] }
  assert.equal(validReport(report, 'setup'), true)
  assert.equal(validReport(report, 'trade'), false)
  report.rows[0].checkpoints[1].pips = null
  assert.equal(validReport(report, 'setup'), false)
  report.rows[0].checkpoints.pop()
  assert.equal(validReport(report, 'setup'), false)
})
