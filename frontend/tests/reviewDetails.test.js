import assert from 'node:assert/strict'
import test from 'node:test'
import { citedItems, displayFact, guideLegend, guideRows, holdDistribution, reviewRecord, reviewStamp } from '../src/reviewDetails.js'
import { assessmentInputs } from '../src/assessmentInputs.js'

const source = [
  { id: 'F1', role: 'supports', text: 'Support held.' },
  { id: 'F2', role: 'conflicts', text: 'Momentum decreased at 2026-10-23T09:00:00+00:00.' },
]

test('the displayed citation sequence comes from the selected review and preserves missing IDs', () => {
  assert.deepEqual(citedItems(['F2', 'W3', 'F1'], source), [
    source[1], { id: 'W3', text: 'Evidence unavailable' }, source[0],
  ])
  assert.deepEqual(citedItems(undefined, undefined), [])
  const earlier = { id: 'F1', text: 'Earlier version' }
  assert.deepEqual(citedItems(['F1'], [earlier]), [earlier])
})

test('saved times use New York daylight and standard time and missing times stay unavailable', () => {
  assert.match(displayFact(source[1].text), /Oct 23, 2026.*5:00 AM/)
  assert.match(reviewStamp('2026-12-03T09:00:00Z'), /Dec 3, 2026.*4:00 AM/)
  assert.equal(reviewStamp(null), 'Not recorded')
  assert.equal(displayFact('C1 · 1.12100'), 'C1 · 1.12100')
  assert.equal(displayFact(undefined), 'Evidence unavailable')
})

test('the same New York clock reading on both sides of fall-back retains its offset label', () => {
  const first = '2026-11-01T05:30:00.000000+00:00'
  const second = '2026-11-01T06:30:00Z'
  assert.match(reviewStamp(first), /Nov 1, 2026.*1:30 AM EDT/)
  assert.match(reviewStamp(second), /Nov 1, 2026.*1:30 AM EST/)
  assert.equal(displayFact('From ' + first + ' to ' + second), 'From ' + reviewStamp(first) + ' to ' + reviewStamp(second))
  assert.equal(reviewStamp('2026-11-01T01:30:00-04:00'), reviewStamp(first))
  assert.equal(reviewStamp('2026-11-01T01:30:00-05:00'), reviewStamp(second))
})

test('assessment filters exclude unused inputs and preserve the original matrix', () => {
  const rows = [
    ['Score', 'First', ['Signal', 'Signal', 'Signal']],
    ['Calendar', 'Second', ['Timing', '—', 'Timing']],
    ['Forming', 'Third', ['—', '—', 'Context']],
  ]
  assert.deepEqual(guideRows(rows, 1), [['Score', 'First', ['Signal']]])
  assert.equal(guideRows(rows, 0).length, 2)
  assert.deepEqual(guideRows(rows, 2)[2], ['Forming', 'Third', ['Context']])
  assert.equal(guideRows(rows, null), rows)
  assert.equal(rows[1][2].length, 3)
})

test('the legend defines each visible role once across setup and trade assessment filters', () => {
  const review = { result: { independent_review: { market_read: true }, overall_assessment: {} } }
  for (const snapshot of [{}, { trade: {} }, { trade: {}, catalog: { readout: { hold_closes: 0 } } }]) {
    const inputs = assessmentInputs(review, snapshot)
    for (const filter of [null, 0, 1, 2]) {
      const rows = guideRows(inputs, filter)
      const roles = new Set(rows.flatMap(row => row[2]))
      const legend = guideLegend(rows)
      assert.deepEqual(new Set(legend.map(([role]) => role)), roles)
      assert.equal(legend.length, roles.size)
      assert.ok(legend.every(([, meaning]) => meaning.trim().length > 0))
      assert.equal(roles.has('—'), filter === null)
      assert.equal(roles.has('Timing'), filter !== 1)
    }
  }
})

test('trade close distribution excludes invalid summaries and preserves unavailable closes', () => {
  const counts = { supportive: 2, opposing: 1, balanced: 0, unavailable: 1 }
  assert.deepEqual(holdDistribution({ total: 4, counts }).map(s => [s.key, s.count, s.percent]), [
    ['supportive', 2, 50], ['opposing', 1, 25], ['unavailable', 1, 25],
  ])
  for (const invalid of [null, { total: 0 }, { total: 4 }, { total: 3, counts },
    { total: 2, counts: { ...counts, opposing: -1 } }]) {
    assert.deepEqual(holdDistribution(invalid), [])
  }
})

test('setup record uses its own completion time, strategy and actual provider model', () => {
  const record = reviewRecord({ status: 'completed', completed_at: 'setup-finish', updated_at: 'later',
    requested_model: 'alias', provider_model: 'model', prompt_version: 'p' },
  { cutoff_at: 'cutoff', data_through: 'last', rule_evaluation: { rule_set: { version: 8, revision: 1 } } })
  assert.deepEqual(record.timing, [['Last completed H4', 'last'], ['Evidence cutoff', 'cutoff'], ['Assessed', 'setup-finish']])
  assert.deepEqual(record.versions, [['Model', 'model'], ['Requested model', 'alias'], ['Four factors', 'v8 · Revision 1'], ['Prompt', 'p']])
})

test('completed trade reviews, failed requests and older records have distinct labels', () => {
  const trade = reviewRecord({ status: 'completed', updated_at: 'trade-finish',
    provider_model: 'model', requested_model: 'model' }, { rule_set: { version: 5 } })
  assert.deepEqual(trade.timing.at(-1), ['Assessed', 'trade-finish'])
  assert.deepEqual(trade.versions, [['Model', 'model'], ['Four factors', 'v5'], ['Prompt', 'Not recorded']])
  const failed = reviewRecord({ status: 'failed', created_at: 'requested', updated_at: 'later' }, {})
  assert.deepEqual(failed.timing.at(-1), ['Requested', 'requested'])
  assert.deepEqual(failed.versions, [['Requested model', 'Not recorded'], ['Prompt', 'Not recorded']])
})
