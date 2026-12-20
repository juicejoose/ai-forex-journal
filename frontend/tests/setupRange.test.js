import assert from 'node:assert/strict'
import test from 'node:test'
import { setupRange, rangeChoices } from '../src/setupRange.js'

const candles = ['2026-10-30T17:00Z','2026-11-01T22:00Z','2026-11-02T02:00Z','2026-11-02T06:00Z']
  .map(open_time => ({ open_time, close_time: new Date(Date.parse(open_time) + 14400000).toISOString() }))
const scores = Object.fromEntries(candles.map((c, i) => [c.open_time, { candle_count: candles.length-i }]))

test('the origin selector groups actual H4 opens by New York day across the DST weekend', () => {
  const choices = rangeChoices(candles)
  assert.deepEqual([...choices.keys()], ['Oct 30, 2026','Nov 1, 2026','Nov 2, 2026'])
  assert.deepEqual(choices.get('Nov 1, 2026'), [candles[1].open_time, candles[2].open_time])
})

test('the chosen H4 opens the range, the last captured close ends it and Python owns the summary', () => {
  for (let index = 0; index < candles.length; index++) {
    const start = candles[index].open_time
    const range = setupRange(candles, scores, start)
    assert.equal(range.start, start)
    assert.equal(range.end, candles.at(-1).close_time)
    assert.deepEqual(range.candles, candles.slice(index))
    assert.equal(range.summary, scores[start])
  }
})

test('defaults and expired preferences select the latest candle, mismatched evidence fails closed', () => {
  for (const origin of [null, '2027-01-01T00:00Z']) {
    assert.deepEqual(setupRange(candles, scores, origin).candles, [candles.at(-1)])
  }
  assert.equal(setupRange(candles, {}, candles[0].open_time), null)
  assert.equal(setupRange(candles.slice(0, -1), scores, candles[0].open_time), null)
  assert.equal(setupRange([], scores), null)
})

test('AI requests contain a selected open, never client scores, and retries are scoped to the range', async () => {
  const { assessmentRequest } = await import('../src/setupRange.js')
  const first = assessmentRequest(null, candles[1].open_time)
  assert.deepEqual(Object.keys(first).sort(), ['range_start','request_id'])
  assert.equal(first.range_start, candles[1].open_time)
  assert.equal(assessmentRequest(first, first.range_start), first)
  const other = assessmentRequest(first, candles[0].open_time)
  assert.notEqual(first.request_id, other.request_id)
  const rebuilt = assessmentRequest(other, other.range_start, 'a'.repeat(64))
  assert.notEqual(rebuilt.request_id, other.request_id)
  assert.equal(assessmentRequest(rebuilt, rebuilt.range_start, rebuilt.reconstruction_key), rebuilt)
})
