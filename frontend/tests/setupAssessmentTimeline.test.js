import test from 'node:test'
import assert from 'node:assert/strict'
import { assessmentTimeline } from '../src/assessmentTimeline.js'
import { timelineView } from '../src/timelineRoles.js'

const price = { open: 1.121, high: 1.125, low: 1.119, close: 1.122 }
const at = hours => new Date(Date.UTC(2026, 9, 16, 17 + hours)).toISOString()
// Friday's last H4, then three closes after the market reopened on Sunday.
const candles = [0, 52, 56, 60].map(hour => ({ ...price, open_time: at(hour), close_time: at(hour + 4) }))
const snapshot = {
  mode: 'live', cutoff_at: at(65), data_through: at(64), source_candles: candles,
  rule_evaluation: { candles: candles.slice(1) },
  forming_candle: { ...price, complete: false, open_time: at(64), as_of: at(65), scheduled_close: at(68),
    last: 1.123, indicators: {}, if_closed_now: {}, zone_reads: [] },
}
const saved = first => ({ complete: true, start: candles[first].open_time, end: at(64), candle_count: candles.length - first })
const scores = { full: saved(0), custom: saved(2), session: saved(1), latest: saved(3) }
const review = { score_context: scores, result: { overall_assessment: {} } }

test('role bands are saved context in individual reviews only, with no mixing across snapshots', () => {
  const role = { version: 'zone_roles_v1', original_role: 'support', role: 'resistance', state: 'potential',
    status: 'covered', since: at(60), coverage_start: at(0), coverage_end: at(64) }
  const zone = { id: 'Z1', label: 'Floor', kind: 'support', lower: '1.124', upper: '1.125',
    history: { coverage_start: at(0), coverage_end: at(64) } }
  const saved = { ...zone, role_history: { ...role, events: [{ kind: 'break', close_time: at(60) }] } }
  const context = { ...zone, role_history: { ...role, event_count: 1 } }
  const attempt = { ...review, score_context: { ...scores, zone_reviews: { Z1: context } } }
  const row = (type, source) => assessmentTimeline(attempt, { ...snapshot, zones: [source] }, type)
    .rows.find(item => item.id === 'zone-Z1')
  assert.equal(row('strategy', saved).roleZone, saved)
  assert.equal(row('market', saved).roleZone, saved)
  assert.equal(row('overall', saved).roleZone, undefined)
  assert.equal(row('market', { ...saved, upper: '1.126' }).roleZone, undefined)
  assert.equal(row('strategy', zone).roleZone, undefined)
})

function expanded() {
  const rows = Array.from({ length: 163 }, (_, i) => ({
    ...price, open_time: at(4 * i), close_time: at(4 * i + 4),
  }))
  const end = rows.at(-1).close_time
  const full = { start: rows[0].open_time, end, complete: true, candle_count: rows.length }
  const history = {
    version: 1, alignment: { total: rows.length }, recent_candles: rows.slice(-30).map(row => ({ ...row })),
    earlier_score_blocks: [0, 27, 54, 81, 107].map((i, j) => {
      const count = j < 3 ? 27 : 26
      return { first_close: rows[i].close_time, last_close: rows[i + count - 1].close_time, count }
    }),
  }
  return { attempt: { score_context: { history, full } }, data: {
    source_candles: [...rows, { ...price, open_time: end, close_time: at(656) }],
    cutoff_at: at(654), data_through: end,
  } }
}

test('setup history maps the saved 133 earlier closes and 30 individual scores through capture', () => {
  const { attempt, data } = expanded()
  const model = assessmentTimeline(attempt, data)
  assert.deepEqual(model.rows.map(row => [row.id, row.first, row.last, row.context]), [
    ['full', 0, 162, false], ['earlier', 0, 132, true], ['recent', 133, 162, true],
  ])
  assert.equal(model.setupHistory.earlierCount, 133)
  assert.equal(model.candles.length, 163)
  assert.equal(model.setupHistory.recent.at(-1).close_time, data.data_through)
  delete attempt.score_context.history
  assert.equal(assessmentTimeline(attempt, data).setupHistory, null)
})

test('a session-only setup has individual closes and no invented earlier history', () => {
  const history = { version: 1, alignment: { total: 3 }, recent_candles: candles.slice(1), earlier_score_blocks: [] }
  const attempt = { score_context: { session: scores.session, history } }
  const model = assessmentTimeline(attempt, snapshot)
  assert.deepEqual(model.rows.map(row => row.id), ['session', 'recent'])
  assert.equal(model.setupHistory.earlierCount, 0)
})

test('an invalid history cannot shift the setup cutoff or change the score bands', () => {
  for (const change of [
    history => { history.earlier_score_blocks[0].count++ },
    history => { history.earlier_score_blocks.pop() },
    history => { history.alignment.total-- },
    history => { history.recent_candles.at(-1).complete = false },
    history => { history.recent_candles[0] = { open_time: at(652), close_time: at(656) } },
  ]) {
    const { attempt, data } = expanded()
    change(attempt.score_context.history)
    const model = assessmentTimeline(attempt, data)
    assert.equal(model.setupHistory, null)
    assert.deepEqual(model.rows.map(row => row.id), ['full'])
    assert.ok(model.missing.includes('Score history'))
  }
})

test('saved score windows share a close, skip weekends and use the selected assessment origin', () => {
  const { rows, candles: prices } = assessmentTimeline(review, snapshot)
  assert.deepEqual(rows.map(({ id, first, last }) => [id, first, last]), [
    ['full', 0, 3], ['custom', 2, 3], ['session', 1, 3], ['latest', 3, 3], ['forming', 4, 4],
  ])
  assert.equal(prices.at(-1).close_time, snapshot.cutoff_at)
  assert.equal(prices.at(-1).close, snapshot.forming_candle.last)
  const other = { ...review, score_context: { ...scores, custom: saved(0) } }
  assert.equal(assessmentTimeline(other, snapshot).rows[1].first, 0)
  assert.equal(rows[1].first, 2)
  assert.equal(candles.length, 4)
})

test('each assessment can target the exact custom range even when another window opens by default', () => {
  for (const type of ['overall', 'strategy', 'market']) {
    const model = timelineView(review, snapshot, type)
    const custom = model.rows.find(row => row.id === 'custom')
    assert.equal(model.candles[custom.first].open_time, scores.custom.start)
    assert.equal(model.candles[custom.last].close_time, scores.custom.end)
    assert.equal(custom.last - custom.first + 1, scores.custom.candle_count)
    const mismatch = { ...review, score_context: { ...scores, custom: { ...scores.custom, complete: false } } }
    assert.equal(timelineView(mismatch, snapshot, type).rows.some(row => row.id === 'custom'), false)
  }
})

test('later prices, mismatched live observations and historical forming candles stay out', () => {
  const future = { ...price, open_time: at(64), close_time: at(68) }
  const data = { ...snapshot, source_candles: [...candles, future], market_data: { chart_followup: { candles: [future] } } }
  for (const change of [
    { mode: 'historical' },
    { forming_candle: { ...snapshot.forming_candle, as_of: at(66) } },
    { forming_candle: { ...snapshot.forming_candle, last: 1.15 } },
    { forming_candle: null },
  ]) {
    assert.deepEqual(assessmentTimeline(review, { ...data, ...change }).candles, candles)
  }
  assert.equal(assessmentTimeline(review, { ...data, cutoff_at: at(62) }), null)
})

test('a missing close or incompatible saved window cannot silently shift a highlight', () => {
  const incomplete = { ...snapshot, source_candles: candles.map((c, i) => i === 3 ? { ...c, complete: false } : c) }
  assert.equal(assessmentTimeline(review, incomplete), null)
  const bad = { ...scores, full: { ...scores.full, complete: false },
    session: { ...scores.session, end: at(68) }, custom: { ...scores.custom, candle_count: 3 } }
  const model = assessmentTimeline({ ...review, score_context: bad }, snapshot)
  assert.deepEqual(model.missing, ['Full setup', 'Custom range', 'Session'])
  assert.deepEqual(model.rows.map(item => item.id), ['latest', 'forming'])
})

test('an older review can show prior session prices without inventing ranges or a live observation', () => {
  const old = { ...snapshot, prior_session_context: true, source_candles: undefined,
    market_data: { candles: candles.slice(1) } }
  const model = assessmentTimeline({ result: {} }, old)
  assert.deepEqual(model.rows.map(item => item.label), ['Prior session', 'Latest H4'])
  assert.deepEqual(model.candles, candles.slice(1))
})

test('zone coverage and confirmed structure are separate context with their own time limits', () => {
  const zone = { id: 'Z1', label: 'Floor', kind: 'support', history: { coverage_start: at(0), coverage_end: at(60) } }
  const market = { version: 'review_context_v1', through: at(64), structure: { bars: 2, highs: [], lows: [] },
    daily: { periods: [] }, weekly: { periods: [] } }
  const attempt = { result: { independent_review: { market_read: 'Saved read' } },
    score_context: { ...scores, full: null, zone_reviews: { Z1: zone }, market_context: market } }
  const model = assessmentTimeline(attempt, snapshot)
  assert.deepEqual(model.rows.filter(item => item.context).map(({ id, first, last }) => [id, first, last]),
    [['structure', 2, 3], ['zone-Z1', 0, 2]])
  assert.equal(model.rows.find(row => row.id === 'session').first, 1)
})

test('setup timelines keep strategy windows and zones, reserve structure for market and overall, and forming for overall', () => {
  const market = { version: 'review_context_v1', through: at(64), structure: { bars: 2, highs: [], lows: [] },
    daily: { periods: [] }, weekly: { periods: [] } }
  const zone = { id: 'Z1', label: 'Floor', kind: 'support', history: { coverage_start: at(0), coverage_end: at(60) } }
  const attempt = { result: { overall_assessment: {}, independent_review: { market_read: 'Saved read' } },
    score_context: { ...scores, zone_reviews: { Z1: zone }, market_context: market } }
  for (const type of ['strategy', 'market', 'overall']) {
    const model = timelineView(attempt, snapshot, type, null)
    const ids = model.rows.map(row => row.id)
    assert.ok(ids.includes('custom') && ids.includes('zone-Z1'))
    assert.equal(ids.includes('structure'), type !== 'strategy')
    assert.equal(ids.includes('forming'), type === 'overall')
    assert.equal(model.rows.find(row => row.id === 'forming')?.role, type === 'overall' ? 'Provisional' : undefined)
    assert.ok(!model.rows.some(row => row.role === 'Scored'))
    assert.equal(model.candles.at(-1).close_time, type === 'overall' ? at(65) : at(64))
  }
})

test('each setup zone uses its own saved prices and only its covered candles on the trimmed chart', () => {
  const history = { coverage_start: at(56), coverage_end: at(64) }
  const ceiling = { id: 'R', label: 'Ceiling', kind: 'resistance', lower: '1.12830', upper: '1.12890', history }
  const floor = { id: 'S', label: 'Floor', kind: 'support', lower: '1.12100', upper: '1.12100',
    history: { ...history, coverage_end: at(60) } }
  const attempt = { ...review, score_context: { ...scores, full: null, zone_reviews: { ceiling, floor } } }
  const { rows } = assessmentTimeline(attempt, { ...snapshot, zones: [{ ...ceiling, upper: '1.20000' }] })
  assert.deepEqual(rows.flatMap(row => row.band ? [row.band] : []), [
    { label: 'Ceiling', kind: 'resistance', lower: 1.1283, upper: 1.1289, start: 1, end: 2 },
    { label: 'Floor', kind: 'support', lower: 1.121, upper: 1.121, start: 1, end: 1 },
  ])
})
