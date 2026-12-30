import test from 'node:test'
import assert from 'node:assert/strict'
import { inputReferences } from '../src/reviewInputReferences.js'

test('one saved fact can be cited by different assessments and by separate explanations', () => {
  const refs = inputReferences({
    supporting_facts: ['F1'], conflicting_facts: ['F2'], context_facts: ['F3'], change_facts: ['F4'],
    independent_review: {
      perspective: { fact_ids: ['F1'] }, counterargument: { fact_ids: ['F2'] },
      blind_spots: [{ fact_ids: ['F3'] }, { fact_ids: ['F2'] }],
    },
    overall_assessment: {
      fact_ids: ['F2'], context_ids: ['daily', 'forming'],
      second_opinion: { fact_ids: ['F2'], context_ids: ['daily'], rule_ids: ['two_closes'] },
    },
  })
  assert.deepEqual(refs.facts.get('F2'), [
    { assessment: 'strategy', label: 'Conflict' },
    { assessment: 'market', label: 'Counterargument' },
    { assessment: 'market', label: 'Blind spot 2' },
    { assessment: 'overall', label: 'Verdict explanation' },
    { assessment: 'overall', label: 'Second opinion' },
  ])
  assert.deepEqual(refs.facts.get('F1').map(r => r.assessment), ['strategy', 'market'])
  assert.deepEqual(refs.facts.get('F3').map(r => r.label), ['Context', 'Blind spot 1'])
  assert.deepEqual(refs.facts.get('F4'), [{ assessment: 'strategy', label: 'Change since entry' }])
  assert.deepEqual(refs.contexts.get('daily').map(r => r.label), ['Verdict explanation', 'Second opinion'])
  assert.deepEqual(refs.contexts.get('forming'), [{ assessment: 'overall', label: 'Verdict explanation' }])
  assert.deepEqual(refs.rules.get('two_closes'), [{ assessment: 'overall', label: 'Second opinion' }])
})

test('conditions, premise checks and published reports have their own ID spaces', () => {
  const refs = inputReferences({
    watch_conditions: ['W1'], invalidation_conditions: ['I1'],
    premise_checks: [{ evidence_ids: ['P1'] }, { evidence_ids: ['P1'] }],
    independent_review: { check_id: 'W1', news_read: { fact_ids: ['R1'] } },
    overall_assessment: { context_ids: ['news', 'counterargument'] },
  })
  assert.deepEqual(refs.conditions.get('W1').map(r => r.assessment), ['strategy', 'market'])
  assert.deepEqual(refs.conditions.get('I1'), [{ assessment: 'strategy', label: 'Invalidation' }])
  assert.deepEqual(refs.premise.get('P1').map(r => r.label), ['Premise check 1', 'Premise check 2'])
  assert.deepEqual(refs.reports.get('R1'), [{ assessment: 'market', label: 'Official releases' }])
  assert.deepEqual([...refs.contexts.keys()], ['news', 'counterargument'])
  assert.equal(refs.facts.size, 0)
})

test('only explicit response references count, even for partial or older reviews', () => {
  const refs = inputReferences({
    supporting_facts: ['F1', 'F1', null, ''], change_facts: 'F2',
    summary: 'See F3', independent_review: { market_read: 'Daily, weekly and ATR', check_id: null },
    weighting: { components: [{ fact_ids: ['F4'] }], overrides: { triggers: ['two_closes'] } },
  })
  assert.deepEqual([...refs.facts], [['F1', [{ assessment: 'strategy', label: 'Support' }]]])
  assert.equal(refs.contexts.size + refs.conditions.size + refs.rules.size, 0)
  for (const index of Object.values(inputReferences(null))) assert.equal(index.size, 0)
})
