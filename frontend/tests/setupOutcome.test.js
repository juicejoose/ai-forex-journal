import test from 'node:test'
import assert from 'node:assert/strict'
import { validatedOutcome, outcomeTiming, referenceAge, signedPips } from '../src/assessmentOutcome.js'

const start = '2026-10-19T21:00:00Z'
const time = i => new Date(Date.parse(start) + i * 4 * 3600000).toISOString()
const reference = { basis: 'last_completed_close', time: start, value: 1.121 }
const snapshot = { mode: 'live', cutoff_at: start, reference_price: reference, entry: { direction: 'short' } }

function sample() {
  const following = [1, 2, 3, 4].map(i => ({
    open_time: time(i - 1), close_time: time(i), close: 1.12, complete: i !== 4,
  }))
  return { following, outcome: {
    version: 1, side: 'short', first_open: start, cutoff_at: start, reference: { ...reference },
    reference_age_seconds: 0,
    closes: following.slice(0, 3).map(row => ({ close_time: row.close_time, price: row.close, pips: 10 })),
    checkpoints: [
      { bars: 3, close_time: time(3), status: 'complete', favorable_pips: 11, adverse_pips: -2 },
      { bars: 6, close_time: time(6), status: 'pending' },
      { bars: 12, close_time: time(12), status: 'pending' },
    ],
  } }
}

test('future-candle visibility hides outcome data in both readers without changing the saved setup', () => {
  const context = sample()
  const original = structuredClone({ context, snapshot })
  assert.equal(validatedOutcome(context, snapshot, true), null)
  assert.equal(validatedOutcome(context, snapshot, false), context.outcome)
  assert.deepEqual({ context, snapshot }, original)
  assert.equal(validatedOutcome(null, snapshot, false), null)
})

test('outcomes stay tied to the saved side, cutoff, benchmark and completed chart closes', () => {
  for (const change of [
    c => { c.outcome.side = 'long' }, c => { c.outcome.cutoff_at = time(1) },
    c => { c.outcome.first_open = time(-1) }, c => { c.outcome.reference.value = 1.2 },
    c => { c.following[2].complete = false }, c => { c.following[1].close = 1.11 },
    c => { c.outcome.checkpoints[0].favorable_pips = 2 }, c => { c.outcome.checkpoints.pop() },
    c => { c.outcome.closes[0].pips = null }, c => { c.outcome.checkpoints[1].status = 'complete' },
  ]) {
    const c = sample()
    change(c)
    assert.equal(validatedOutcome(c, snapshot, false), null)
  }
})

test('a gap retains earlier completed checkpoints and withholds later closes', () => {
  const context = sample()
  context.outcome.missing_close = time(4)
  for (const row of context.outcome.checkpoints.slice(1)) row.status = 'gap'
  assert.equal(validatedOutcome(context, snapshot, false).closes.length, 3)
})

test('historical, edited, late and contemporaneous reviews are distinguishable', () => {
  const early = { completed_at: start }
  const late = { completed_at: time(3) }
  assert.match(outcomeTiming(snapshot, early, time(1)), /before/)
  assert.match(outcomeTiming(snapshot, late, time(1)), /after/)
  assert.match(outcomeTiming({ ...snapshot, finalized_at: time(2) }, null, time(1)), /Finalized/)
  assert.match(outcomeTiming({ ...snapshot, mode: 'historical' }, late, start), /Historical/)
  assert.match(outcomeTiming({ ...snapshot, edited_at: time(5) }, late, start), /Edited/)
  assert.equal(outcomeTiming(snapshot, null, start), 'Live capture')
})

test('quote precision, missing versus flat moves and stale reference ages remain visible', () => {
  assert.deepEqual([1.25, -2.4, 0, null].map(signedPips), ['+1.25', '−2.4', '0.0', '—'])
  assert.deepEqual([0, .4, 34, 240, 3600, 90060].map(referenceAge),
    ['', 'less than 1s', '34s', '4m', '1h', '25h 1m'])
})
