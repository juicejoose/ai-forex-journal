import assert from 'node:assert/strict'
import test from 'node:test'
import { filterInputs, inputPath, inputRows, inputViews, readInputArchive } from '../src/reviewInputData.js'
import { evidenceSections } from '../src/reviewEvidenceSections.js'

const review = { id: 'a', snapshot_id: 's', requested_model: 'saved-model' }
const snapshot = { cutoff_at: '2026-10-20T21:10:00Z', data_through: '2026-10-20T21:00:00Z' }
const facts = [
  { id: 'F1', text: 'Weekly resistance', role: 'context', evidence: { zone: { id: 'Z1' } } },
  { id: 'F2', text: 'Price above EMA20', role: 'supports' },
]
const data = { ...snapshot, facts, conditions: [{ id: 'W1', text: 'Monitor the next H4 close.' }],
  overall_basis: { context_roles: { daily: 'conflicts', blind_spots: 'context' } },
  market_context: { daily: { direction: 'falling' } } }
const request = { model: 'saved-model', instructions: 'Original rules', input: JSON.stringify(data) }

test('completed reviews start on the guide and preserve explicit shortcuts with or without an archive', () => {
  for (const archive of [null, request]) {
    const { view, available } = inputViews(true, archive)
    assert.equal(view, 'guide')
    assert.equal(available[0][0], 'guide')
    assert.equal(inputViews(true, archive, 'evidence').view, 'evidence')
    assert.equal(inputViews(true, archive, 'scoring').view, 'scoring')
    assert.equal(inputViews(true, archive, 'request').view, archive ? 'request' : 'guide')
    assert.equal(inputViews(true, archive, 'instructions').view, archive ? 'instructions' : 'guide')
  }
  assert.deepEqual(inputViews(false, null, 'guide'), { view: 'evidence', available: [['evidence', 'Evidence']] })
})

test('each request path includes both its parent and the selected attempt', () => {
  assert.equal(inputPath(review), '/setup-snapshots/s/evaluations/a/inputs')
  assert.equal(inputPath({ id: 'b', trade_id: 't' }), '/trades/t/coach-reviews/b/inputs')
  assert.equal(inputPath({ id: 'a' }), null)
})

test('a saved request is independent of the current chart, and invalid responses cannot fall back silently', () => {
  const exact = readInputArchive({ request }, review, { ...snapshot, source_candles: ['later'] })
  assert.equal(exact.request, request)
  assert.deepEqual(exact.data, data)
  for (const update of [{ model: 'different' }, { instructions: null }, { input: 'broken' },
    { input: JSON.stringify({ ...data, cutoff_at: 'later' }) }, { input: JSON.stringify({ ...data, trade: {} }) }]) {
    assert.throws(() => readInputArchive({ request: { ...request, ...update } }, review, snapshot))
  }
  assert.throws(() => readInputArchive({}, review, snapshot))
})

test('legacy setup evidence retains the chosen range and zone details without inventing a prompt', () => {
  const captured = { ...snapshot, catalog: { facts, conditions: data.conditions }, source_candles: ['chart'] }
  const zone = { id: 'Z1', visits: 2 }
  const score = { id: 'score_custom', text: 'Custom score' }
  const past = readInputArchive({ request: null }, { ...review,
    score_context: { facts: [score], zone_reviews: { Z1: zone } } }, captured)
  assert.equal(past.request, null)
  assert.equal(past.data.facts[0].evidence.zone, zone)
  assert.equal(past.data.facts.at(-1), score)
  assert.deepEqual(past.data.conditions, data.conditions)
  assert.equal(past.data.source_candles, undefined)
  assert.equal(captured.catalog.facts[0].evidence.zone.visits, undefined)
})

test('older reviews group only recognizable fields and failed reviews keep their original record types', () => {
  const rows = inputRows(data, null, 'strategy')
  const sections = evidenceSections(rows, { result: {} }, snapshot, 'strategy', null)
  const find = id => sections.flatMap(section => section.items).find(row => row.id === id).section
  assert.equal(find('F1'), 'Zone confirmation')
  assert.equal(find('F2'), 'Additional evidence')
  assert.equal(find('daily'), 'Additional evidence')
  const failed = evidenceSections(rows, { status: 'failed', result: null }, snapshot, 'strategy', null)
  assert.deepEqual(failed.map(section => section.role), ['Facts', 'Conditions', 'Supporting context'])
  assert.equal(failed.flatMap(section => section.items).length, rows.length)
})

test('citation filters separate active references, other tabs and uncited evidence', () => {
  const result = { overall_assessment: { fact_ids: ['F2'], context_ids: ['daily'] },
    watch_conditions: ['W1'] }
  const rows = inputRows(data, result, 'overall')
  const find = (scope, group = 'all', query = '') => filterInputs(rows, query, group, scope).map(r => r.id)
  assert.deepEqual(find('here'), ['F2', 'daily'])
  assert.deepEqual(find('uncited'), ['F1'])
  assert.deepEqual(find('all', 'conditions', 'next w1'), ['W1'])
  assert.deepEqual(find('all', 'facts'), ['F2', 'F1'])
  assert.deepEqual(find('all', 'all', 'EMA20'), ['F2'])
  const other = inputRows(data, result, 'strategy')
  assert.deepEqual(filterInputs(other, '', 'all', 'here').map(r => r.id), ['W1'])
})

test('the merged search accepts captured IDs, roles, kinds, raw timestamps and New York dates', () => {
  const fact = { id: 'F2', role: 'conflicts', kind: 'momentum_change',
    text: 'Momentum decreased at 2026-10-23T09:00:00+00:00.' }
  const rows = inputRows({ facts: [facts[0], fact] }, null, 'strategy')
  for (const query of ['f2', '  conFlicts    MOMENTUM ', '2026-10-23T09', 'Oct 23', 'decreased', 'momentum_change']) {
    assert.deepEqual(filterInputs(rows, query, 'all', 'all').map(r => r.id), ['F2'])
  }
  assert.deepEqual(filterInputs(rows, 'F1 decreased', 'all', 'all'), [])
  assert.deepEqual(filterInputs(rows, ' ', 'all', 'all'), rows)
  assert.equal(fact.text, 'Momentum decreased at 2026-10-23T09:00:00+00:00.')
})

test('saved limitations show New York time and remain searchable by their original UTC timestamp', () => {
  const text = 'Coverage began at 2026-12-23T02:00:00+00:00.'
  const rows = inputRows({ limitations: [text] }, {}, 'strategy')
  assert.match(rows[0].text, /Dec 22, 2026.*9:00 PM EST/)
  for (const term of ['2026-12-23T02:00', 'Dec 22']) {
    assert.equal(filterInputs(rows, term, 'limitations', 'all').length, 1)
  }
})

test('entry proximity has one searchable record and retains premise citations and review timestamps', () => {
  const zone = { id: 'P1', kind: 'entry_zone_proximity', text: 'Support was nearby.', through: snapshot.data_through }
  const evidence = { premise_evidence: [zone], facts: [facts[0]], conditions: data.conditions, limitations: ['Quote unavailable'] }
  const result = { premise_checks: [{ evidence_ids: ['P1'] }] }
  const rows = inputRows(evidence, result, 'strategy')
  assert.equal(rows.filter(row => row.id === 'P1').length, 1)
  const [distance] = filterInputs(rows, 'nearby Oct 20', 'proximity', 'here')
  assert.equal(distance.detail, zone)
  assert.equal(distance.citations[0].label, 'Premise check 1')
  assert.equal(filterInputs(inputRows(evidence, result, 'market'), '', 'proximity', 'here').length, 0)
  assert.deepEqual(filterInputs(rows, '', 'limitations', 'all').map(row => row.text), ['Quote unavailable'])
})

test('generated cross-references stay separate from captured facts and market data', () => {
  const result = { overall_assessment: { context_ids: ['blind_spots'] },
    independent_review: { blind_spots: [{ explanation: 'A missing confirmation.' }] } }
  const rows = inputRows(data, result, 'overall')
  assert.equal(rows.find(r => r.id === 'blind_spots').group, 'related')
  assert.equal(rows.find(r => r.id === 'daily').here, false)
})
