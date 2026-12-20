import test from 'node:test'
import assert from 'node:assert/strict'
import { savedMarketContext } from '../src/reviewMarketContext.js'
import { assessmentInputs } from '../src/assessmentInputs.js'

const cutoff = '2026-11-18T18:01:00Z'
const through = '2026-11-18T18:00:00Z'
const later = '2026-11-18T18:02:00Z'
const report = { id: 'cpi', at: through, observed_at: cutoff, title: 'US CPI', result: 'Monthly change +0.2%',
  url: 'https://www.bls.gov/news.release/cpi.nr0.htm' }
const context = { version: 'review_context_v1', through,
  structure: { direction: null, highs: [], lows: [] }, volatility: { atr_pips: 18 },
  daily: { periods: [{ end: through, close: 1.2 }] }, weekly: { periods: [] },
  news: { as_of: cutoff, reports: [report] } }
const snapshot = { cutoff_at: cutoff, data_through: through }
const review = { score_context: { market_context: context }, result: { independent_review: {
  market_read: 'The daily series is incomplete.', news_read: { explanation: 'No reaction can be inferred.', fact_ids: ['cpi'] },
} } }

test('setups use the saved assessment, trades use the review snapshot and older records stay unchanged', () => {
  assert.equal(savedMarketContext(review, snapshot).volatility.atr_pips, 18)
  const trade = { ...snapshot, trade: {}, market_context: { ...context, volatility: { atr_pips: 25 } } }
  assert.equal(savedMarketContext(review, trade).volatility.atr_pips, 25)
  assert.equal(savedMarketContext({ result: { independent_review: {} } }, trade), null)
  assert.equal(savedMarketContext(review, { ...snapshot, trade: {} }), null)
  assert.ok(assessmentInputs(review, trade).flat().join(' ').includes('ATR14'))
  assert.ok(!assessmentInputs({}, trade).flat().join(' ').includes('ATR14'))
})

test('missing, future and untrusted releases cannot justify news commentary', () => {
  assert.equal(savedMarketContext(review, snapshot).newsRead.explanation, 'No reaction can be inferred.')
  for (const change of [{ reports: [] }, { as_of: later }, { reports: [{ ...report, id: 'jobs' }] },
    ...[{ at: later }, { observed_at: later }, { observed_at: 'invalid' }, { url: 'https://www.bls.gov.invalid/cpi' },
      { url: 'javascript:alert(1)' }].map(fields => ({ reports: [{ ...report, ...fields }] }))]) {
    const market_context = { ...context, news: { ...context.news, ...change } }
    const result = savedMarketContext({ ...review, score_context: { market_context } }, snapshot)
    assert.equal(result.newsRead, null)
    assert.equal(result.volatility.atr_pips, 18)
  }
})

test('later closes or unconfirmed swings are excluded from historical reviews', () => {
  for (const change of [{ through: later }, { daily: { periods: [{ close: 1.2, end: cutoff }] } },
    { structure: { highs: [{ price: 1.1, candle_close: through, confirmed_at: later }], lows: [] } }]) {
    const score_context = { market_context: { ...context, ...change } }
    assert.equal(savedMarketContext({ ...review, score_context }, snapshot), null)
  }
})

test('an observed BLS series needs a known source, month and observation cutoff', () => {
  const observation = { ...report, at: null, basis: 'observed_series_may_include_revisions',
    period_end: through, url: 'https://api.bls.gov/publicAPI/v2/timeseries/data/CUSR0000SA0' }
  function read(change) {
    const news = { as_of: cutoff, reports: [{ ...observation, ...change }] }
    return savedMarketContext({ ...review, score_context: { market_context: { ...context, news } } }, snapshot)
  }
  assert.ok(read({}).newsRead)
  for (const change of [{ period_end: later }, { observed_at: later }, { url: report.url }, { basis: null }]) {
    assert.equal(read(change).newsRead, null)
  }
})
