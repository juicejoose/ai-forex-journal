import assert from 'node:assert/strict'
import test from 'node:test'
import { assessmentInputs } from '../src/assessmentInputs.js'

const rules = { factors: [{ id: 'rsi_extreme', source: 'rsi14_sma14' }, { id: 'momentum', slowdown: {} }] }
const describe = (review, snapshot) => assessmentInputs(review, snapshot).flat().join(' ')

test('trade inputs distinguish current alignment from recent closes and the whole trade', () => {
  const trade = { entry_reason: 'Private reason', entry_price: '1.23456' }
  const text = describe({}, { trade, rule_set: rules })
  for (const input of ['EMA20', 'SMA190', 'RSI14 smoothed with SMA14', 'Squeeze Momentum direction and pace', 'latest H4',
    'six recent closes', 'trade-to-date average', 'support and resistance', 'timing context only']) {
    assert.ok(text.includes(input), input)
  }
  assert.doesNotMatch(text, /Private reason|1\.23456|custom range/)
  const entry = describe({}, { trade, rule_set: rules, catalog: { readout: { hold_closes: 0 } } })
  assert.match(entry, /entry score/)
  assert.doesNotMatch(entry, /recent closes|trade-to-date average/)
})

test('setup inputs use the selected assessment’s score windows and saved RSI method', () => {
  const snapshot = { rule_evaluation: { rule_set: rules }, prior_session_context: true }
  const text = describe({ score_context: { full: {}, custom: {} } }, snapshot)
  assert.match(text, /full setup, custom range, prior session, and latest completed H4/)
  assert.match(text, /RSI14 smoothed with SMA14/)
  assert.doesNotMatch(text, /entry reasoning|trade-to-date/)
  assert.doesNotMatch(describe({ score_context: { full: null, custom: {} } }, snapshot), /full setup/)
  const older = describe({}, { rule_evaluation: { rule_set: { factors: [{ id: 'rsi_extreme' }] } } })
  assert.match(older, /RSI14/)
  assert.doesNotMatch(older, /smoothed|custom range|full setup/)
})
