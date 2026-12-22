import assert from 'node:assert/strict'
import test from 'node:test'
import { setupRange, rangeChoices, savedRangeCandles } from '../src/setupRange.js'

const candles = ['2026-10-30T17:00Z','2026-11-01T22:00Z','2026-11-02T02:00Z','2026-11-02T06:00Z']
  .map(open_time => ({ open_time, close_time: new Date(Date.parse(open_time) + 14400000).toISOString() }))
const scores = Object.fromEntries(candles.map((c, i) => [c.open_time, { candle_count: candles.length-i }]))

const rows = candles.map((c, i) => ({
  ...c, bullish_points: i, bearish_points: 1, net_score: i - 1, direction: ['bearish', 'mixed', 'bullish', 'bullish'][i],
}))
const snapshot = {
  data_through: rows.at(-1).close_time, cutoff_at: '2026-11-02T11:00Z',
  full_setup_score: { candles: rows }, rule_evaluation: { candles: rows.slice(1) },
}
const context = {
  source: 'captured',
  custom: { complete: true, start: rows[0].open_time, end: snapshot.data_through, candle_count: 4, net_score: 0.5 },
}

test('saved range chart uses the selected review and skips the DST weekend gap', () => {
  const later = { ...context, custom: { ...context.custom, start: rows[1].open_time, candle_count: 3, net_score: 1 } }
  assert.deepEqual(savedRangeCandles(snapshot, context), rows)
  assert.deepEqual(savedRangeCandles(snapshot, later), rows.slice(1))
  assert.deepEqual(savedRangeCandles(snapshot, { ...later, source: 'session_only' }), rows.slice(1))
  assert.deepEqual(savedRangeCandles(snapshot, context).map(row => row.net_score), [-1, 0, 1, 2])
})

test('a reconstructed range never borrows chart history beyond saved session scores', () => {
  const reconstructed = { ...context, source: 'reconstructed' }
  assert.deepEqual(savedRangeCandles(snapshot, reconstructed), [])
  assert.deepEqual(savedRangeCandles(snapshot, null), [])
  assert.deepEqual(savedRangeCandles({ ...snapshot, full_setup_score: null }, context), [])
})

test('incorrect boundaries, incomplete averages and a late close cannot produce a score chart', () => {
  for (const change of [{ candle_count: 3 }, { start: rows[1].open_time }, { end: snapshot.cutoff_at },
    { complete: false }, { net_score: null }, { direction: 'insufficient_data' }]) {
    assert.deepEqual(savedRangeCandles(snapshot, { ...context, custom: { ...context.custom, ...change } }), [])
  }
  assert.deepEqual(savedRangeCandles({ ...snapshot, cutoff_at: rows.at(-1).open_time }, context), [])
})

test('a forming, overlapping, incomplete or non-H4 candle invalidates the chart', () => {
  for (const change of [{ complete: false }, { open_time: rows[0].open_time, close_time: rows[0].close_time },
    { close_time: '2026-11-02T01:00Z' }, { net_score: null }, { bearish_points: null },
    { direction: 'insufficient_data' }]) {
    const candles = rows.map((row, i) => i === 1 ? { ...row, ...change } : row)
    assert.deepEqual(savedRangeCandles({ ...snapshot, full_setup_score: { candles } }, context), [])
  }
})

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
