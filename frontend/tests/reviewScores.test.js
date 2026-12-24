import test from 'node:test'
import assert from 'node:assert/strict'
import { netScoreDisplay, tradeReviewWindows } from '../src/reviewScores.js'

const entry = { net_score: 3, direction: 'bullish' }
const average = { net_score: -0.5, direction: 'bearish', candle_count: 4 }
const latest = { net_score: -4, direction: 'bearish' }
const snapshot = {
  trade: { direction: 'short' },
  catalog: { readout: { hold_closes: 4 } },
  entry_score: { summary: entry },
  full_trade: { summary: average },
  latest_summary: latest,
}

test('the overview keeps saved market direction and separates entry, average and last close', () => {
  assert.deepEqual(tradeReviewWindows(snapshot), [
    ['Entry', entry], ['Trade to date', average], ['Latest H4', latest],
  ])
})

test('until the first in-trade close the coach only shows entry, even if latest repeats it', () => {
  const pending = { ...snapshot, catalog: { readout: { hold_closes: 0 } }, latest_summary: entry }
  assert.deepEqual(tradeReviewWindows(pending), [['Entry', entry]])
})

test('older reviews can use the saved candle count and flag stale data without inventing scores', () => {
  const older = { ...snapshot, catalog: {}, covers_latest_close: false }
  assert.deepEqual(tradeReviewWindows(older).at(-1), ['Last available H4', latest])
  assert.deepEqual(tradeReviewWindows({ catalog: {} }), [])
})

test('zero net is distinct from incomplete or missing evidence', () => {
  for (const score of [null, { net_score: null }, { ...entry, complete: false },
    { net_score: 0, direction: 'insufficient_data' }]) {
    assert.equal(netScoreDisplay(score, 5), null)
  }
  const zero = { net_score: 0, direction: 'neutral' }
  assert.deepEqual(netScoreDisplay(zero, 5), { net: 0, direction: 'neutral', width: 0 })
})

test('net bars extend from the midpoint and scale to the saved strategy maximum', () => {
  assert.deepEqual(netScoreDisplay(latest, 4), { net: -4, direction: 'bearish', width: 50 })
  assert.equal(netScoreDisplay(latest, 5).width, 40)
  assert.equal(netScoreDisplay(entry, 5).width, 30)
  for (const max of [undefined, 0, 2]) {
    assert.deepEqual(netScoreDisplay(entry, max), { net: 3, direction: 'bullish', width: null })
  }
})
