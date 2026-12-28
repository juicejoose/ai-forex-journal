import test from 'node:test'
import assert from 'node:assert/strict'
import { overrideResult, weightReading } from '../src/reviewWeightEvidence.js'

test('saved H4 readings distinguish measured zero, unavailable net, and empty periods', () => {
  assert.equal(weightReading({ candle_count: 1, net_score: 0 }), '1 close · Net 0')
  assert.equal(weightReading({ candle_count: 5, net_score: null }), '5 closes · Average net unavailable')
  assert.match(weightReading({ candle_count: 0, net_score: null }), /Empty period · Weight redistributed/)
  // For a short, the sign of the market net can differ from the contribution.
  assert.equal(weightReading({ candle_count: 16, net_score: 1.375, points: -6.88 }), '16 closes · Average net +1.375')
  assert.equal(weightReading({ candle_count: 6, net_score: 1 / 3 }), '6 closes · Average net +0.333')
})

test('the saved zone IDs explain a zero from a tie separately from a missing reading', () => {
  assert.equal(weightReading({ key: 'zones', points: null }), 'Unavailable')
  assert.equal(weightReading({ key: 'zones', points: 0, event: 'no_match' }), 'No rule match')
  assert.equal(weightReading({ key: 'zones', points: 0, event: 'opposed', fact_ids: ['F2', 'F4'] }),
    'Equally strong opposing matches · F2, F4')
})

test('rule matches, eligibility, and official effect remain separate', () => {
  const overrides = { triggers: [], one_step: null, severity: 'none' }
  assert.match(overrideResult({ overrides, limitation: 'no_new_close' }), /No weighted score/)
  assert.match(overrideResult({ overrides }), /No rule matched/)
  overrides.triggers = ['two_closes']
  overrides.severity = 'step'
  assert.match(overrideResult({ overrides }), /ineligible/)
  overrides.one_step = 'mixed'
  assert.match(overrideResult({ overrides }), /Lowered one level/)
  overrides.triggers.push('critical_zone')
  overrides.severity = 'cap'
  assert.match(overrideResult({ overrides }), /Capped.*strongest rule/)
})
