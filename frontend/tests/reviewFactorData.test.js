import test from 'node:test'
import assert from 'node:assert/strict'
import { factorBadge, factorData, hasFactorData } from '../src/reviewFactorData.js'

const entry = '2026-10-20T13:00:00Z'
const close = '2026-10-20T17:00:00Z'
const later = '2026-10-20T21:00:00Z'
const factor = { name: 'Momentum', outcome: 'bearish', bearish_points: 0.5,
  evidence: [{ close_time: close, values: { momentum: -0.00032 } }] }
const latest = { close_time: close, net_score: -0.5, factors: [factor] }
const first = { close_time: entry, net_score: 1, factors: [{ name: 'Momentum', outcome: 'bullish', bullish_points: 1 }] }
const setup = { cutoff_at: close, rule_evaluation: { candles: [first, latest], rule_set: { version: 4 } } }
const trade = { trade: { entry_at: entry }, latest, entry_score: { candle: first }, cutoff_at: close,
  catalog: { readout: { hold_closes: 1 } } }

test('setup uses the saved session close even when later chart data exists', () => {
  const model = factorData({}, { ...setup, prior_session_context: true, forming_candle: { close_time: later } })
  assert.equal(model.row, latest)
  assert.match(model.label, /prior session/)
  assert.equal(model.rules.version, 4)
})

test('trade uses saved H4 evidence and identifies entry-only or stale reviews', () => {
  assert.equal(factorData({}, trade).row, latest)
  assert.match(factorData({}, { ...trade, covers_latest_close: false }).label, /available/)
  const pending = factorData({}, { ...trade, catalog: { readout: { hold_closes: 0 } } })
  assert.equal(pending.row, first)
  assert.equal(pending.baseline, true)
})

test('future or unfinished observations and missing evidence cannot supply a breakdown', () => {
  assert.equal(hasFactorData({}, {}), false)
  assert.equal(hasFactorData({}, trade), true)
  assert.equal(hasFactorData({}, { ...trade, cutoff_at: entry }), false)
  assert.equal(hasFactorData({}, { ...trade, cutoff_at: later, data_through: later }), false)
  assert.equal(hasFactorData({ score_context: { latest: { end: entry } } }, setup), false)
  assert.equal(hasFactorData({}, { ...trade, latest: { ...latest, complete: false } }), false)
  const future = { ...factor, evidence: [{ close_time: later }] }
  assert.equal(hasFactorData({}, { ...trade, latest: { ...latest, factors: [future] } }), false)
})

test('badges respect reduced points and distinguish neutral from unavailable', () => {
  assert.equal(factorBadge(factor), 'Bearish · 0.5 pts')
  assert.equal(factorBadge(first.factors[0]), 'Bullish · 1 pt')
  assert.equal(factorBadge({ outcome: 'neutral' }), 'Neutral · 0 pts')
  assert.equal(factorBadge({ outcome: 'unavailable' }), 'Unavailable')
})
