import test from 'node:test'
import assert from 'node:assert/strict'
import { freshTodayView, latestTodayScore, summaryIsBehind, validTodayEvidence, validTodayView } from '../src/todaySession.js'
import { withChartContext } from '../src/chartContext.js'
import { buildChartData, chartTime } from '../src/marketChartData.js'
import { eventsByCandle } from '../src/tradeEvents.js'
import { isShortSummary, journalSections } from '../src/journalPresentation.js'

function view(count = 3) {
  const market_data = count ? { analysis_kind: 'intraday', candles: Array(count).fill({}), journal_date: '2026-10-23',
    data_key: 'same-evidence', data_through: '2026-10-23T09:00:00Z', session: { complete: count === 6, candle_count: count } } : null
  const rule_evaluation = count ? { analysis_kind: 'intraday', candles: Array(count).fill({}), rule_set: { id: 'four_factor_v8' },
    summary: { method: count === 6 ? 'session_average' : 'session_to_date' } } : null
  return { schema_version: 1, journal_date: '2026-10-23', as_of: '2026-10-23T10:00:00Z', snapshot_id: count ? 'snapshot' : null,
    session: { candle_count: count, expected_candle_count: 6, complete: count === 6 }, slots: Array(6).fill({}), market_data, rule_evaluation }
}
test('empty, partial and finished Today snapshots have distinct valid states', () => {
  for (let count = 0; count <= 6; count++) assert.equal(validTodayView(view(count)), true)
  const incomplete = view(); incomplete.market_data.session.complete = true
  assert.equal(validTodayView(incomplete), false)
})
test('missing or inconsistent scoring evidence is not displayed as a valid snapshot', () => {
  const bad = view(); bad.rule_evaluation.candles.pop()
  assert.equal(validTodayView(bad), false)
  assert.equal(validTodayEvidence(null, null), false)
  const wrong = view(); wrong.rule_evaluation.summary.method = 'session_average'
  assert.equal(validTodayView(wrong), false)
})
test('Today shows the last completed H4 net independently of the session average', () => {
  for (const count of [1, 3, 6]) {
    const current = view(count)
    const score = { candle_id: `C${count}`, net_score: count === 6 ? 0 : -1.5, direction: count === 6 ? 'mixed' : 'bearish' }
    current.slots[count - 1] = { candle_id: score.candle_id, status: 'completed' }
    current.rule_evaluation.summary.net_score = count === 1 ? -1.5 : 0.5
    current.rule_evaluation.session_end = score
    assert.deepEqual(latestTodayScore(current), score)
  }
})
test('Today excludes forming, mismatched and incomplete scores from the latest close', () => {
  assert.equal(latestTodayScore(null), null)
  assert.equal(latestTodayScore(view(0)), null)
  const current = view()
  current.slots[2] = { candle_id: 'C3', status: 'completed' }
  const score = { candle_id: 'C3', direction: 'bullish', net_score: 2 }
  for (const change of [{candle_id:'C2'}, {direction:'insufficient_data'}, {net_score:null}]) {
    current.rule_evaluation.session_end = { ...score, ...change }
    assert.equal(latestTodayScore(current), null)
  }
  current.rule_evaluation.session_end = score
  current.slots[2].status = 'forming'
  assert.equal(latestTodayScore(current), null)
})
test('freshness distinguishes recent data from delayed or future-clock responses', () => {
  const current = view(); const now = Date.parse(current.as_of)
  assert.equal(freshTodayView(current, now + 119999), true)
  assert.equal(freshTodayView(current, now + 120000), false)
  assert.equal(freshTodayView(current, now - 6000), false)
  assert.equal(freshTodayView(null, now), false)
})
test('new poll alone does not make summary stale; changed candles and rollover do', () => {
  const current = view(); const preview = { market_data: structuredClone(current.market_data) }
  current.snapshot_id = 'new-poll'
  assert.equal(summaryIsBehind(preview, current), false)
  current.market_data.data_key = 'changed-evidence'
  assert.equal(summaryIsBehind(preview, current), true)
  assert.equal(summaryIsBehind(preview, view(0)), true)
  assert.equal(summaryIsBehind(null, current), false)
})
test('partial summary uses compact presentation and preserves editable text', () => {
  const text = '## Session so far\nOriginal review.\n\n## Agreement and conflict\nMixed.\n\n## Directional consensus\nProvisional.\n\n## Concerns\nPending candles.'
  const sections = journalSections(text)
  assert.equal(isShortSummary(sections), true)
  assert.equal(sections[0].body.trim(), 'Original review.')
  assert.equal(text.includes('Pending candles.'), true)
})

test('saved v4 Today evidence remains readable but the live view requires current rules', () => {
  const old = view(); old.rule_evaluation.rule_set.id = 'four_factor_v4'
  assert.equal(validTodayEvidence(old.market_data, old.rule_evaluation), true)
  assert.equal(validTodayView(old), false)
  old.rule_evaluation.rule_set.id = 'four_factor_v3'
  assert.equal(validTodayEvidence(old.market_data, old.rule_evaluation), false)
})

test('saved v5 Today evidence remains readable after the current MA upgrade', () => {
  const old = view()
  old.rule_evaluation.rule_set.id = 'four_factor_v5'
  assert.equal(validTodayEvidence(old.market_data, old.rule_evaluation), true)
  assert.equal(validTodayView(old), false)
})

test('saved v6 and v7 evidence remains readable while the live view uses v8', () => {
  for (const version of ['four_factor_v6', 'four_factor_v7']) {
    const old = view()
    old.rule_evaluation.rule_set.id = version
    assert.equal(validTodayEvidence(old.market_data, old.rule_evaluation), true)
    assert.equal(validTodayView(old), false)
  }
})

test('Today shows event timing on a forming candle before any scores without adding future candles', () => {
  const start = '2026-10-22T21:00:00Z'
  const forming = { open_time: start, close_time: '2026-10-23T01:00:00Z', complete: false,
    open: 1.12, high: 1.13, low: 1.11, close: 1.125 }
  const snapshot = { analysis_kind: 'intraday', session: { start_utc: start }, candles: [] }
  const { rows } = buildChartData(withChartContext(snapshot, { forming_candle: forming }))
  const scheduled = { at: '2026-10-22T22:30:00Z', currency: 'USD', title: 'FOMC minutes' }
  const later = { ...scheduled, at: forming.close_time }
  const byCandle = eventsByCandle({ recent: [], upcoming: [scheduled, later] }, rows)
  assert.deepEqual([...byCandle], [[chartTime(start), [scheduled]]])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].score, null)
  assert.equal(snapshot.candles.length, 0)
})
