import assert from 'node:assert/strict'
import test from 'node:test'
import { assessmentInputs, formingEvidence, independentEvidence, overallEvidence } from '../src/assessmentInputs.js'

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

test('setup score history is context only for reviews with the new evidence', () => {
  const score_context = { full: {}, custom: {} }
  const attempt = { score_context, result: { independent_review: {}, overall_assessment: {} } }
  assert.doesNotMatch(describe(attempt, {}), /30 individual/)
  score_context.history = { version: 1, earlier_score_blocks: [{}] }
  const history = assessmentInputs(attempt, {}).find(row => row[0] === 'Score history')
  assert.match(history[1], /30 individual.*five summaries/)
  assert.deepEqual(history[2], ['Context', 'Context', 'Context'])
  score_context.full = null
  score_context.history.earlier_score_blocks = []
  assert.doesNotMatch(describe(attempt, {}), /five summaries|full setup/)
})

test('trade history coverage follows the captured version and excludes pending closes', () => {
  const data = { trade: {}, version: 'trade_coach_evidence_v8', catalog: { readout: { hold_closes: 37 } } }
  const review = { result: { independent_review: {}, overall_assessment: {} } }
  const history = assessmentInputs(review, data).find(row => row[0] === 'Score history')
  assert.match(history[1], /30 individual H4 scores/)
  assert.match(history[1], /streaks/)
  assert.deepEqual(history[2], ['Context', 'Context', 'Context'])
  assert.match(describe(review, { ...data, version: 'trade_coach_evidence_v7' }), /six recent closes/)
  data.catalog.readout.hold_closes = 0
  assert.doesNotMatch(describe(review, data), /Score history|recent closes/)
})

const snapshot = { catalog: {
  facts: [{ id: 'F1', text: 'Momentum is falling.' }],
  conditions: [{ id: 'I1', kind: 'invalidation', text: 'A later close below support would challenge this premise.' }],
} }
const live = {
  ...snapshot, mode: 'live', cutoff_at: '2026-11-10T16:00:00Z',
  forming_candle: {
    as_of: '2026-11-10T16:00:00Z', open_time: '2026-11-10T14:00:00Z', scheduled_close: '2026-11-10T18:00:00Z',
    complete: false, low: 1.125, high: 1.127, open: 1.1268, last: 1.1256, indicators: {}, if_closed_now: {},
    zone_reads: [{ kind: 'support', state: 'possible_break' }],
  },
}

test('forming alerts separate live breaks, wicks and previously broken levels on either side', () => {
  const read = (state, kind) => formingEvidence({ ...live, forming_candle: { ...live.forming_candle,
    zone_reads: [{ state, kind }] } })
  assert.equal(read('possible_break', 'support').headline, 'Possible break below support')
  assert.equal(read('possible_break', 'resistance').headline, 'Possible break above resistance')
  assert.match(read('wick_back', 'support').headline, /retraced/)
  for (const state of ['testing', 'no_test', 'already_beyond', 'opened_beyond', 'moved_away']) {
    assert.equal(read(state, 'support').hasAlert, false)
  }
  assert.equal(formingEvidence({ ...live, mode: 'historical' }), null)
  assert.equal(formingEvidence({ ...live, cutoff_at: '2026-11-10T15:00:00Z' }), null)
  assert.equal(formingEvidence({ ...live, forming_candle: { ...live.forming_candle, complete: true } }), null)
})
const independent = {
  perspective: { explanation: 'Support may be weakening.', fact_ids: ['F1'] },
  counterargument: { explanation: 'A brief pause could explain the slowdown.', fact_ids: ['F1'] },
  blind_spots: [{ explanation: 'Persistence remains uncertain.', fact_ids: ['F1'] }],
  check_id: 'I1',
}

test('a trade interpretation resolves saved facts and a separate optional condition', () => {
  const trade = { ...snapshot, trade: {} }
  const review = { result: { independent_review: independent } }
  const evidence = independentEvidence(review, trade)
  assert.equal(evidence.perspective.cited[0], snapshot.catalog.facts[0])
  assert.equal(evidence.check, snapshot.catalog.conditions[0])
  assert.match(describe(review, trade), /general trading principles/)
  const noCheck = { result: { independent_review: { ...independent, check_id: null } } }
  assert.equal(independentEvidence(noCheck, trade).check, undefined)
})

test('live trade and setup verdicts can cite the frozen candle as context only', () => {
  const result = { independent_review: independent, overall_assessment: {
    verdict: 'supported', explanation: 'A move below support remains unconfirmed.',
    fact_ids: ['F1'], context_ids: ['forming'],
  } }
  for (const snap of [live, { ...live, mode: undefined, trade: {} }]) {
    const rows = assessmentInputs({ result }, snap)
    assert.deepEqual(rows.find(row => row[0] === 'Forming H4 candle')[2], ['—', '—', 'Context'])
    assert.match(overallEvidence({ result }, snap).readings[0][1], /Possible break below support · Unconfirmed/)
  }
  assert.equal(overallEvidence({ result }, snapshot), null)
  assert.doesNotMatch(describe({ result }, snapshot), /Forming H4/)
})

test('two assessments of the same setup resolve their own custom range', () => {
  const perspective = { ...independent.perspective, fact_ids: ['score_custom', 'F1'] }
  const result = { independent_review: { ...independent, perspective } }
  for (const text of ['Longer saved window', 'Shorter saved window']) {
    const review = { result, score_context: { facts: [{ id: 'score_custom', text }] } }
    const evidence = independentEvidence(review, snapshot)
    assert.deepEqual(evidence.perspective.cited.map(f => f.text), [text, 'Momentum is falling.'])
  }
  assert.equal(independentEvidence({ result }, snapshot), null)
})

test('older, failed and incomplete reviews cannot display a new opinion without its evidence', () => {
  for (const result of [null, {}]) {
    assert.equal(independentEvidence({ result }, snapshot), null)
    assert.doesNotMatch(describe({ result }, snapshot), /Independent perspective/)
  }
  for (const change of [{ check_id: 'F1' }, { blind_spots: [] }, { counterargument: null },
    { perspective: { explanation: 'Unverified', fact_ids: ['F1', 'F2'] } }]) {
    const review = { result: { independent_review: { ...independent, ...change } } }
    assert.equal(independentEvidence(review, snapshot), null)
  }
})

test('the guide compares the three methods and limits a legacy guide to its saved methods', () => {
  const result = { independent_review: { ...independent, market_read: 'A broader view.' }, overall_assessment: {} }
  const roles = (record, context) => Object.fromEntries(
    assessmentInputs({ result: record }, context).map(([name, , cells]) => [name, cells]))
  for (const context of [snapshot, { ...snapshot, trade: {} }]) {
    const matrix = roles(result, context)
    assert.deepEqual(matrix['Four factors'], ['Signal', 'Signal', 'Signal'])
    assert.deepEqual(matrix['H4 structure'], ['—', 'Signal', 'Signal'])
    assert.deepEqual(matrix['Daily & weekly'], ['—', 'Signal', 'Signal'])
    assert.deepEqual(matrix['Scheduled events'], ['Timing', '—', 'Timing'])
    assert.deepEqual(matrix.Volatility, ['—', 'Context', 'Context'])
    assert.deepEqual(matrix['Official releases'], ['—', 'Context', 'Context'])
    assert.deepEqual(roles({ independent_review: independent }, context)['Price action'], ['Signal', 'Signal'])
    assert.deepEqual(roles({}, context)['Price action'], ['Signal'])
    assert.equal(roles({}, context)['Official releases'], undefined)
  }
})

test('overall setup evidence follows the selected assessment and keeps the primary verdict', () => {
  const result = {
    assessment: 'supported', independent_review: independent,
    overall_assessment: { verdict: 'mixed', explanation: 'The latest momentum conflicts with the range.',
      fact_ids: ['score_custom', 'F1'], context_ids: ['counterargument'] },
  }
  for (const text of ['First assessment', 'Changed range']) {
    const evidence = overallEvidence({ result, score_context: { facts: [{ id: 'score_custom', text }] } }, snapshot)
    assert.equal(evidence.label, 'Mixed evidence')
    assert.deepEqual(evidence.cited.map(f => f.text), [text, 'Momentum is falling.'])
    assert.equal(evidence.readings[0][1], independent.counterargument.explanation)
    assert.equal(result.assessment, 'supported')
  }
  assert.equal(overallEvidence({ result }, snapshot), null)
  assert.equal(overallEvidence({ result: { independent_review: independent } }, snapshot), null)
})

test('pending trade reviews preserve their status and cannot display missing or unknown citations', () => {
  const trade = { ...snapshot, trade: {}, catalog: { ...snapshot.catalog, readout: { hold_closes: 0 } } }
  const overall = { verdict: 'insufficient_evidence', explanation: 'There has been no close since entry.',
    fact_ids: ['F1'], context_ids: ['blind_spots'] }
  const result = { assessment: 'no_new_close', independent_review: independent, overall_assessment: overall }
  assert.equal(overallEvidence({ result }, trade).label, 'Awaiting H4 close')
  for (const fields of [{ fact_ids: ['missing'] }, { context_ids: ['weekly'] }, { context_ids: ['news'] },
    { context_ids: ['invalid'] }, { explanation: '' }, { verdict: 'buy' }]) {
    const review = { result: { ...result, overall_assessment: { ...overall, ...fields } } }
    assert.equal(overallEvidence(review, trade), null)
  }
})
