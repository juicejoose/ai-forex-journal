import assert from 'node:assert/strict'
import test from 'node:test'
import { setupEditForm, setupEditRequest, setupRequest, referencedItems, savedAssessmentEvidence, setupTime } from '../src/setupEvaluation.js'

const form = { title: ' Test ', direction: 'long', mode: 'live', includeQuote: true,
  asOf: '', observations: ' support ', zones: [{ label: ' Low ', kind: 'support', timeframe: 'H4', lower: '1.10000', upper: '1.11000' }] }

test('an assessment shows only its own saved scores and cited evidence', () => {
  const snapshot = { prior_session_context: true, catalog: {
    facts: [{ id: 'F1' }, { id: 'F2' }, { id: 'F3' }], conditions: [{ id: 'W1' }, { id: 'I1' }],
  } }
  const result = { supporting_facts: ['score_custom'], conflicting_facts: ['F2'], context_facts: ['F3'],
    watch_conditions: ['W1'], invalidation_conditions: ['I1'] }
  const review = net => ({ result, score_context: {
    full: null, custom: { net_score: net }, session: { complete: false }, latest: { net_score: 0 },
    facts: [{ id: 'score_custom', text: String(net) }],
  } })
  const earlier = savedAssessmentEvidence(review(1), snapshot)
  assert.deepEqual(earlier.windows, [['Full setup', null], ['Custom range', { net_score: 1 }],
    ['Prior session', { complete: false }], ['Latest H4', { net_score: 0 }]])
  assert.deepEqual(earlier.supporting, [{ id: 'score_custom', text: '1' }])
  assert.deepEqual(savedAssessmentEvidence(review(2), snapshot).supporting, [{ id: 'score_custom', text: '2' }])
  assert.deepEqual(earlier.conflicting, [{ id: 'F2' }])
  assert.deepEqual(earlier.context, [{ id: 'F3' }])
  assert.deepEqual(earlier.watch, [{ id: 'W1' }])
  assert.deepEqual(earlier.invalidations, [{ id: 'I1' }])
})

test('older assessments without saved ranges keep their cited facts and no inferred scores', () => {
  const saved = savedAssessmentEvidence({ result: { supporting_facts: ['F1'] } }, { catalog: { facts: [{ id: 'F1' }] } })
  assert.deepEqual(saved.windows, [])
  assert.deepEqual(saved.supporting, [{ id: 'F1' }])
  assert.deepEqual(saved.watch, [])
})

test('live capture leaves cutoff to server and preserves exact decimal input', () => {
  const body = setupRequest(form, 'uuid')
  assert.equal(body.as_of, null)
  assert.equal(body.include_quote, true)
  assert.equal(body.title, 'Test')
  assert.equal(body.zones[0].lower, '1.10000')
})
test('historical capture converts device time to explicit UTC and forbids current quote', () => {
  const body = setupRequest({ ...form, mode: 'historical', asOf: '2020-01-02T12:00' }, 'uuid')
  assert.equal(body.as_of, new Date('2020-01-02T12:00').toISOString())
  assert.equal(body.include_quote, false)
  assert.throws(() => setupRequest({ ...form, mode: 'historical', asOf: '' }, 'uuid'))
  assert.throws(() => setupRequest({ ...form, mode: 'historical', asOf: '2999-01-01T12:00' }, 'uuid'))
})
test('zone validation rejects inverted, malformed and overly precise prices', () => {
  for (const lower of ['NaN', '-1', 'Infinity', '1.123456', '1.2', '1e-1', '']) {
    assert.throws(() => setupRequest({ ...form, zones: [{ ...form.zones[0], lower }] }, 'uuid'))
  }
  assert.throws(() => setupRequest({ ...form, zones: [form.zones[0], { ...form.zones[0], label: 'low' }] }, 'uuid'))
  assert.equal(setupRequest({ ...form, zones: [{ ...form.zones[0], upper: '1.10000' }] }, 'uuid').zones.length, 1)
})
test('only stored server evidence with referenced IDs is rendered', () => {
  const facts = [{ id: 'F1', text: 'Calculated evidence' }, { id: 'F2', text: 'Other' }]
  assert.deepEqual(referencedItems(['F1', 'invented', 'F1'], facts), [facts[0]])
  assert.deepEqual(referencedItems([], facts), [])
  assert.equal(setupTime('invalid'), 'Unavailable')
})

test('saved setup pagination moves to the nearest remaining page after deletion', async () => {
  const { setupPageOffset } = await import('../src/setupEvaluation.js')
  assert.equal(setupPageOffset(10, 10), 0)
  assert.equal(setupPageOffset(20, 20), 10)
  assert.equal(setupPageOffset(10, 11), 10)
  assert.equal(setupPageOffset(0, 0), 0)
  assert.equal(setupPageOffset(20, 1), 0)
})

test('editing restores manual inputs and sends no market, cutoff or computed fields', () => {
  const zone = { label: 'Weekly low', kind: 'support', timeframe: 'W1', lower: '1.11900', upper: '1.12000',
    origin_at: '2026-11-01T06:30:24.123456Z', observed_at: '2026-11-02T09:00:00Z' }
  const plan = { entry_price: '1.12100', stop_loss: '1.11900', take_profit: '1.12500' }
  const saved = { cutoff_at: '2026-11-02T10:00:00Z', mode: 'live', rule_evaluation: {}, market_data: {},
    entry: { title: 'Test', direction: 'long', observations: 'Notes', zones: [zone], trade_plan: plan, preview_id: 'old' } }
  const draft = setupEditForm(saved)
  assert.equal(draft.assessmentMode, 'planned_trade')
  assert.ok(draft.zones[0].originAt)
  assert.deepEqual(setupEditRequest(draft, 'edit', saved.cutoff_at), {
    request_id: 'edit', title: 'Test', direction: 'long', observations: 'Notes', zones: [zone], trade_plan: plan,
  })
  draft.zones[0].originAt = '2026-11-05T10:00'
  assert.throws(() => setupEditRequest(draft, 'edit', saved.cutoff_at), /cutoff/)
  assert.equal(zone.origin_at, '2026-11-01T06:30:24.123456Z')
})

test('editing can clear a plan and zones or reverse direction with a valid new plan', () => {
  const draft = setupEditForm({ entry: { direction: 'short', zones: [] } })
  assert.equal(draft.assessmentMode, 'market_setup')
  const cutoff = '2026-11-02T10:00:00Z'
  assert.deepEqual(setupEditRequest(draft, 'edit', cutoff), {
    request_id: 'edit', title: '', direction: 'short', observations: '', zones: [],
  })
  draft.assessmentMode = 'planned_trade'
  draft.tradePlan = { entryPrice: '1.10000', stopLoss: '1.10100', takeProfit: '1.09800' }
  draft.direction = 'long'
  assert.throws(() => setupEditRequest(draft, 'edit', cutoff), /long plan/)
  draft.tradePlan = { entryPrice: '1.10000', stopLoss: '1.09800', takeProfit: '1.10400' }
  assert.equal(setupEditRequest(draft, 'edit', cutoff).trade_plan.take_profit, '1.10400')
})
