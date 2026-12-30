import test from 'node:test'
import assert from 'node:assert/strict'
import { closeTiming, matchesCoachOutcome, outcomeTiming, validatedOutcome } from '../src/assessmentOutcome.js'

const cutoff = '2026-11-10T16:00:00Z'
const first = '2026-11-10T18:00:00Z'
const entry = { direction: 'short', entry_price: '1.10000', entry_at: '2026-11-10T11:00:00Z' }
const reference = { basis: 'quote_midpoint', value: 1.101, time: cutoff }
const record = { id: 't1', entry, revision: 3, exit: { exit_at: '2026-11-11T03:00:00Z', exit_price: '1.09950' },
  result: { pips: '+5.0' } }
const review = { id: 'a', status: 'completed', trade_id: 't1', updated_at: '2026-11-10T16:01:00Z',
  snapshot: { trade: entry, trade_revision: 2, cutoff_at: cutoff, reference_price: reference } }
const execution = { ...record.exit, same_entry: true, actual_pips: '+5.0', review_to_exit_pips: 15, trade_revision: 3 }
const context = { trade_id: 't1', review_id: 'a', review_revision: 2, execution, following: [],
  outcome: { side: 'short', version: 1, reference, reference_age_seconds: 0, cutoff_at: cutoff,
    first_open: first, closes: [], checkpoints: [3, 6, 12].map(bars => ({
      status: 'pending', bars, close_time: new Date(Date.parse(first) + bars * 14400000).toISOString(),
    })) } }

test('validated coach outcome uses the selected snapshot side, price and actual review completion time', () => {
  assert.equal(matchesCoachOutcome(context, review, record), true)
  assert.equal(validatedOutcome(context, review.snapshot), context.outcome)
  assert.match(outcomeTiming(review.snapshot, review, first), /before/)
  assert.match(outcomeTiming(review.snapshot, { ...review, updated_at: record.exit.exit_at }, first), /after/)
  for (const change of [{ side: 'long' }, { cutoff_at: first }, { reference: { ...reference, value: 1.2 } }]) {
    assert.equal(validatedOutcome({ ...context, outcome: { ...context.outcome, ...change } }, review.snapshot), null)
  }
})

test('review identity, current revision and exit data must all match, even when closing does not bump revision', () => {
  for (const patch of [{ trade_id: 't2' }, { review_id: 'b' }, { review_revision: 1 }]) {
    assert.equal(matchesCoachOutcome({ ...context, ...patch }, review, record), false)
  }
  for (const patch of [{ trade_revision: 2 }, { exit_at: null }, { exit_price: '1.10000' }, { actual_pips: '+2.0' }]) {
    assert.equal(matchesCoachOutcome({ ...context, execution: { ...execution, ...patch } }, review, record), false)
  }
  const open = { ...record, exit: null, result: null }
  const live = { ...context, execution: { ...execution, actual_pips: null, exit_at: null, exit_price: null, review_to_exit_pips: null } }
  assert.equal(matchesCoachOutcome(live, review, open), true)
  assert.equal(matchesCoachOutcome(live, review, record), false)
  assert.equal(matchesCoachOutcome(context, { ...review, status: 'failed' }, record), false)
})

test('exit timing distinguishes a full held candle, the exact exit, a straddling bar and later context', () => {
  assert.equal(closeTiming(first, execution), 'While open')
  assert.equal(closeTiming(record.exit.exit_at, execution), 'At exit')
  assert.match(closeTiming('2026-11-11T06:00:00Z', execution), /includes post-exit/)
  assert.equal(closeTiming('2026-11-11T07:00:00Z', execution), 'After exit')
  assert.equal(closeTiming('2026-11-11T10:00:00Z', execution), 'After exit')
  assert.equal(closeTiming(first, { exit_at: null, same_entry: true }), 'While open')
  assert.equal(closeTiming(first, null), '')
})

test('an entry correction or backdated exit prevents comparing an incompatible review to the recorded fill', () => {
  const revised = { ...record, entry: { ...entry, direction: 'long' } }
  const edited = { ...execution, same_entry: false }
  assert.equal(matchesCoachOutcome({ ...context, execution: edited }, review, revised), false)
  assert.equal(matchesCoachOutcome({ ...context, execution: { ...edited, review_to_exit_pips: null } }, review, revised), true)
  assert.equal(closeTiming(first, edited), 'Earlier trade version')
  const backdated = { ...record, exit: { ...record.exit, exit_at: cutoff } }
  const old = { ...execution, exit_at: cutoff }
  assert.equal(matchesCoachOutcome({ ...context, execution: old }, review, backdated), false)
  assert.equal(matchesCoachOutcome({ ...context, execution: { ...old, review_to_exit_pips: null } }, review, backdated), true)
})
