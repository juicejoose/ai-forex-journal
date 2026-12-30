import test from 'node:test'
import assert from 'node:assert/strict'
import { assessmentTimeline } from '../src/assessmentTimeline.js'
import { coachScoreHistory, entryCoordinate, entryPosition } from '../src/tradeCoachTimeline.js'
import { timelineView } from '../src/timelineRoles.js'

const at = hour => new Date(Date.UTC(2026, 9, 19, 1 + hour)).toISOString()
const price = { open: 1.124, high: 1.126, low: 1.122, close: 1.125 }
const bar = hour => ({ open_time: at(hour), close_time: at(hour + 4), ...price })
const closes = Array.from({ length: 9 }, (_, i) => bar(i * 4))
const entry = bar(-4)
const review = { result: { overall_assessment: {} } }
const snapshot = {
  trade: { entry_at: at(1), direction: 'long', entry_price: '1.12400' },
  entry_score: { candle: entry, data_through: at(0), covers_latest_scheduled_close: true },
  cutoff_at: at(37), data_through: at(36), covers_latest_close: true,
  latest: closes.at(-1), recent_candles: closes.slice(-6),
  full_trade: { candles: closes, summary: { candle_count: 9, complete: true }, data_through: at(36) },
  source_candles: [bar(-8), entry, ...closes, bar(36)],
  catalog: { facts: [], readout: { hold_closes: 9 } },
  forming_candle: { ...price, open_time: at(36), as_of: at(37), scheduled_close: at(40),
    complete: false, last: 1.123, indicators: {}, if_closed_now: {}, zone_reads: [] },
}

test('the entry line stays within its H4 candle when zoomed, including edge entries', () => {
  const position = hour => entryPosition([entry, ...closes], Date.parse(at(hour)) / 1000)
  for (const width of [10, 80]) {
    const scale = { logicalToCoordinate: i => {
      assert.ok(Number.isInteger(i))
      return 75 + i * width
    } }
    assert.equal(entryCoordinate(scale, position(-4)), 75 - 0.5 * width)
    assert.equal(entryCoordinate(scale, position(0)), 75 + 0.5 * width)
    assert.equal(entryCoordinate(scale, position(1)), 75 + 0.75 * width)
    assert.equal(entryCoordinate(scale, position(36)), 75 + 9.5 * width)
    assert.equal(entryCoordinate(scale, position(40)), null)
  }
  assert.equal(entryCoordinate({ logicalToCoordinate: () => null }, position(1)), null)
})

test('only a verified latest close sets trade alignment, even if other windows contain it', () => {
  const attempt = { result: { assessment: 'balanced' } }
  const readout = { hold_closes: 9, strategy_alignment: 'balanced', factor_history: [],
    price_action: { status: 'no_match', matches: [] } }
  const data = { ...snapshot, latest_summary: { net_score: 0 }, catalog: { readout, facts: [] } }
  const view = timelineView(attempt, data, 'strategy')
  assert.equal(view.preferred, 'latest')
  assert.deepEqual(view.rows.map(row => [row.id, row.role]), [
    ['entry', 'Reference'], ['hold', 'Reference'], ['recent', 'Context'], ['latest', 'Scored'],
  ])
  for (const change of [{ covers_latest_close: false }, { latest_summary: { net_score: null } },
    { latest_summary: {} }, { latest: closes[0] }, { catalog: { readout: { ...readout, strategy_alignment: 'supported' } } },
    { catalog: { facts: [] } }]) {
    const stale = timelineView(attempt, { ...data, ...change }, 'strategy')
    assert.ok(!stale.rows.some(row => row.role === 'Scored'))
    assert.match(stale.intro, /no verified/)
  }
  const waiting = timelineView({ result: { assessment: 'no_new_close' } }, {
    ...data, data_through: at(0), cutoff_at: at(2), catalog: { readout: { ...readout, hold_closes: 0 } },
  }, 'strategy')
  assert.equal(waiting.preferred, 'entry')
  assert.deepEqual(waiting.rows.map(row => row.role), ['Reference'])
})

test('trade timelines use entry and in-trade closes, excluding provisional and later prices from both individual views', () => {
  const market_context = { version: 'review_context_v1', through: at(36), structure: { bars: 6, highs: [], lows: [] },
    daily: { periods: [] }, weekly: { periods: [] } }
  const attempt = { result: { ...review.result, independent_review: { market_read: 'Saved read' } } }
  for (const type of ['strategy', 'market']) {
    const model = assessmentTimeline(attempt, { ...snapshot, market_context }, type)
    const ids = model.rows.map(item => item.id)
    assert.ok(ids.includes('entry') && ids.includes('hold'))
    assert.equal(ids.includes('structure'), type === 'market')
    assert.ok(!ids.includes('forming'))
    assert.equal(model.candles.at(-1).close_time, snapshot.data_through)
  }
})

function expanded(n) {
  const rows = Array.from({ length: n }, (_, i) => bar(i * 4))
  const through = rows.at(-1).close_time
  const blocks = n > 30 ? [{ first_close: rows[0].close_time, last_close: rows.at(-31).close_time, count: n - 30 }] : []
  return { ...snapshot, version: 'trade_coach_evidence_v8', data_through: through, cutoff_at: at(n*4 + 1),
    recent_candles: rows.slice(-30), latest: rows.at(-1), forming_candle: null, source_candles: [entry, ...rows, bar(n*4)],
    full_trade: { candles: rows, summary: { candle_count: n, complete: true }, data_through: through },
    catalog: { facts: [], readout: { hold_closes: n, earlier_score_blocks: blocks } } }
}

test('new reviews map up to 30 individual scores and the exact earlier prefix through the saved close', () => {
  for (const n of [1, 6, 7, 30, 31, 36]) {
    const data = expanded(n)
    const history = coachScoreHistory(data)
    assert.equal(history.recent.length, Math.min(n, 30))
    assert.equal(history.earlierCount, Math.max(n - 30, 0))
    const { rows } = assessmentTimeline(review, data)
    const recent = rows.find(row => row.id === 'recent')
    const earlier = rows.find(row => row.id === 'earlier')
    assert.deepEqual([recent.first, recent.last], [1 + history.earlierCount, n])
    if (n > 30) assert.deepEqual([earlier.first, earlier.last, earlier.context], [1, n - 30, true])
    else assert.equal(earlier, undefined)
  }
})

test('mismatched, overlapping or future score history never expands the saved timeline', () => {
  for (const change of [
    data => { data.catalog.readout.earlier_score_blocks[0].count++ },
    data => { data.catalog.readout.earlier_score_blocks[0].last_close = data.data_through },
    data => { data.recent_candles.pop() },
    data => { data.recent_candles[0] = bar(144) },
    data => { data.cutoff_at = at(137) },
  ]) {
    const data = expanded(36)
    change(data)
    assert.equal(coachScoreHistory(data), null)
    assert.ok(!assessmentTimeline(review, data)?.rows.some(row => ['earlier','recent'].includes(row.id)))
  }
  const old = { ...expanded(36), version: 'trade_coach_evidence_v7' }
  assert.equal(coachScoreHistory(old), null)
  assert.ok(!assessmentTimeline(review, old).rows.some(row => ['earlier','recent'].includes(row.id)))
})

test('the entry reading, trade average, recent six and latest score use distinct saved windows', () => {
  const model = assessmentTimeline(review, snapshot)
  assert.deepEqual(model.rows.map(row => [row.id, row.first, row.last, row.context]), [
    ['entry', 0, 0, false], ['hold', 1, 9, false], ['recent', 4, 9, true],
    ['latest', 9, 9, false], ['forming', 10, 10, true],
  ])
  assert.equal(model.entryPosition, 0.75)
  assert.match(model.rows[1].detail, /opened before entry/)
  assert.equal(model.candles.at(-1).close_time, at(37))
  assert.equal(model.candles.at(-1).close, 1.123)
  assert.equal(snapshot.source_candles.at(-1).close_time, at(40))
})

test('entry on a close uses that candle for entry only and one subsequent close counts once', () => {
  const data = { ...snapshot, trade: { entry_at: at(0) }, data_through: at(4), cutoff_at: at(5),
    latest: closes[0], recent_candles: [closes[0]], catalog: { readout: { hold_closes: 1 } },
    full_trade: { candles: [closes[0]], summary: { candle_count: 1, complete: true } } }
  const model = assessmentTimeline(review, data)
  assert.equal(model.entryPosition, 0.5)
  assert.deepEqual(model.rows.map(row => [row.first, row.last]), [[0, 0], [1, 1], [1, 1], [1, 1]])
  assert.doesNotMatch(model.rows[1].detail, /opened before entry/)
  assert.equal(model.candles.length, 2)
})

test('before the first in-trade close there is no new average, recent list or duplicate latest score', () => {
  const data = { ...snapshot, data_through: at(0), cutoff_at: at(2), recent_candles: [], latest: entry,
    full_trade: { candles: [], summary: { candle_count: 0, complete: false } },
    catalog: { readout: { hold_closes: 0 } },
    forming_candle: { ...snapshot.forming_candle, open_time: at(0), as_of: at(2), scheduled_close: at(4), overlaps_entry: true } }
  const model = assessmentTimeline(review, data)
  assert.deepEqual(model.rows.map(row => row.id), ['entry', 'forming'])
  assert.match(model.rows[1].detail, /before entry/)
  const legacy = assessmentTimeline({ result: {} }, data)
  assert.deepEqual(legacy.rows.map(row => row.id), ['entry'])
  assert.equal(legacy.entryPosition, null)
})

test('zone-only history can extend the time axis without affecting the scored candles', () => {
  const zone = { id: 'Z1', label: 'Floor', kind: 'support', provenance: 'trade_edit', patterns: { windows: {} },
    history: { coverage_start: at(-12), coverage_end: at(36), status: 'partial_history' } }
  const data = { ...snapshot, earlier_zone_candles: [bar(-12)], catalog: { ...snapshot.catalog,
    facts: [{ evidence: { zone } }] } }
  const model = assessmentTimeline(review, data)
  const history = model.rows.find(row => row.id === 'zone-Z1')
  assert.equal(history.first, 0)
  assert.equal(history.last, 11)
  assert.equal(history.context, true)
  assert.match(history.detail, /Partial history.*later/)
  assert.equal(model.rows.find(row => row.id === 'hold').first, 3)
})

test('trade timeline bands use the coach catalog and stop before the forming candle', () => {
  const zone = { id: 'Z', label: 'Low', kind: 'support', lower: '1.12000', upper: '1.12100',
    patterns: { windows: {} }, history: { coverage_start: at(4), coverage_end: at(36) } }
  const data = { ...snapshot, zones: [{ ...zone, upper: '1.15000' }],
    catalog: { ...snapshot.catalog, facts: [{ evidence: { zone } }] } }
  const model = assessmentTimeline(review, data)
  assert.deepEqual(model.rows.find(row => row.id === 'zone-Z').band,
    { kind: 'support', label: 'Low', lower: 1.12, upper: 1.121, start: 2, end: 9 })
  assert.equal(model.rows.at(-1).id, 'forming')
  assert.ok(model.rows.filter(row => row.id !== 'zone-Z').every(row => !row.band))
  zone.upper = '1.11000'
  assert.equal(assessmentTimeline(review, data).rows.find(row => row.id === 'zone-Z').band, null)
})

test('unmatched timestamps, stale observations and unavailable averages cannot become valid scores', () => {
  const data = { ...snapshot, recent_candles: [bar(36)], covers_latest_close: false,
    full_trade: { ...snapshot.full_trade, summary: { candle_count: 9, complete: false } },
    forming_candle: { ...snapshot.forming_candle, as_of: at(38) } }
  const model = assessmentTimeline(review, data)
  assert.deepEqual(model.missing, ['Recent closes'])
  assert.deepEqual(model.rows.map(row => [row.id, row.context]), [['entry', false], ['hold', true], ['latest', true]])
  assert.equal(model.candles.at(-1).close_time, at(36))
  assert.equal(assessmentTimeline(review, { ...snapshot, cutoff_at: at(35) }), null)
  assert.equal(assessmentTimeline(review, { ...snapshot, trade: { entry_at: at(38) } }), null)
  assert.equal(assessmentTimeline(review, { ...snapshot, source_candles: [] }), null)
})
