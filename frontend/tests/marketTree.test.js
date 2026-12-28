import test from 'node:test'
import assert from 'node:assert/strict'
import { marketTree } from '../src/marketTree.js'
import { savedMarketContext } from '../src/reviewMarketContext.js'
import { independentEvidence } from '../src/assessmentInputs.js'

function sample(trade) {
  const through = '2026-10-20T21:00:00Z'
  const context = {
    version: 'review_context_v2', through,
    structure: { bars: 60, highs: [], lows: [], direction: null, persistence: null,
      break_count: 1, breaks: [{ kind: 'choch', direction: 'down', prior_direction: 'rising',
        swing_close: '2026-10-20T05:00:00Z', confirmed_at: '2026-10-20T13:00:00Z',
        break_close: through, bars_ago: 0, level: 1.1, close: 1.09995 }], range_check: null },
    daily: { periods: [] }, weekly: { periods: [] }, volatility: { atr_pips: 15.2, ratio: 1.2 },
    news: { as_of: through, reports: [{ id: 'fed', title: 'Rate decision', result: 'Sample release',
      at: through, observed_at: through, url: 'https://www.federalreserve.gov/' }] },
  }
  const observation = { fact_ids: ['F1'], explanation: 'The price signals may overlap.' }
  const review = { result: { independent_review: {
    perspective: observation, counterargument: observation, blind_spots: [observation], check_id: 'W1',
    market_read: 'Momentum faces a test.', news_read: { explanation: 'Limited coverage.', fact_ids: ['fed'] },
  } } }
  const snapshot = { cutoff_at: through, data_through: through, catalog: {
    facts: [{ id: 'F1', text: 'Momentum increased.' }], conditions: [{ id: 'W1', text: 'Watch the next close.' }],
  } }
  if (trade) Object.assign(snapshot, { trade: {}, market_context: context })
  else review.score_context = { market_context: context }
  return { snapshot, review, context, tree: () => marketTree({ snapshot, review,
    windows: [['Latest H4', { net_score: 1.5 }]], market: savedMarketContext(review, snapshot),
    independent: independentEvidence(review, snapshot) }) }
}

test('both perspectives show saved cross-checks, market evidence, validated explanations and a future condition', () => {
  for (const trade of [true, false]) {
    const { tree } = sample(trade)
    const { calculation, interpretation, summary, guide, title } = tree()
    assert.equal(title, 'AI Second Eye')
    assert.equal(interpretation.find(item => item.id === 'perspective').title, title)
    assert.match(guide.calculation, /last completed close/)
    assert.match(guide.interpretation, /adds no points/)
    assert.match(summary, /Unscored/)
    assert.equal(calculation[0].rows[0][1], '+1.50')
    assert.match(calculation.find(n => n.id === 'breaks').summary, /Downward CHoCH at the latest close/)
    const nodes = [...calculation, ...interpretation]
    assert.equal(new Set(nodes.map(n => n.id)).size, nodes.length)
    assert.ok(nodes.every(n => n.rows.every(row => row.length === 2 && row.every(value => typeof value === 'string'))))
    const details = nodes.flatMap(n => n.rows).flat()
    for (const text of ['Momentum increased.', 'Watch the next close.', 'Sample release', 'Limited coverage.']) {
      assert.ok(details.includes(text))
    }
  }
})

test('both independent trees open cited facts on the Market overview and keep challenges separate', () => {
  for (const trade of [true, false]) {
    const { interpretation } = sample(trade).tree()
    const perspective = interpretation.find(node => node.id === 'perspective')
    assert.equal(perspective.target, 'market')
    assert.equal(perspective.subsection, 'evidence')
    assert.equal(interpretation.find(node => node.id === 'challenge').target, 'challenge')
  }
})

test('both AI Second Eye trees present future checks in New York time without changing the saved condition', () => {
  for (const trade of [true, false]) {
    const { snapshot, tree } = sample(trade)
    const original = 'Watch the close at 2026-10-21T01:00:00Z.'
    snapshot.catalog.conditions[0].text = original
    const row = tree().interpretation.flatMap(node => node.rows).find(([name]) => name === 'Future check')
    assert.match(row[1], /Oct 20, 2026.*9:00 PM EDT/)
    assert.equal(snapshot.catalog.conditions[0].text, original)
  }
})

test('the independent view uses only its own citations from the selected setup range', () => {
  const { review, snapshot, tree } = sample(false)
  review.result.independent_review.perspective = { explanation: 'The range matters.', fact_ids: ['score_custom'] }
  for (const text of ['First saved range', 'Second saved range']) {
    review.score_context.facts = [{ id: 'score_custom', text }]
    const independent = independentEvidence(review, snapshot)
    assert.deepEqual(independent.perspective.cited, [{ id: 'score_custom', text }])
    assert.deepEqual(independent.counterargument.cited, snapshot.catalog.facts)
    assert.deepEqual(tree().interpretation[0].rows[1], ['score_custom', text])
  }
  review.score_context.facts = []
  assert.equal(independentEvidence(review, snapshot), null)
  assert.equal(tree().interpretation[0].target, 'record')
})

test('legacy, late and unverified records never supply a fresh market reading', () => {
  const { review, snapshot, context, tree } = sample(true)
  context.version = 'review_context_v1'
  context.news.reports[0].observed_at = '2026-10-21T01:00:00Z'
  assert.doesNotMatch(JSON.stringify(tree()), /Sample release|Limited coverage|CHoCH/)
  snapshot.cutoff_at = '2026-10-20T20:00:00Z'
  assert.match(tree().guide.calculation, /lacks verified market readings/)
  assert.doesNotMatch(JSON.stringify(tree()), /Momentum faces a test|15.2 pips/)
  review.result.independent_review.perspective = { explanation: 'Invalid claim', fact_ids: ['unknown'] }
  assert.equal(tree().interpretation[0].id, 'missing-review')
})
