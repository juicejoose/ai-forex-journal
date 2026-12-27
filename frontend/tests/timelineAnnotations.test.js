import test from 'node:test'
import assert from 'node:assert/strict'
import { timelineView } from '../src/timelineRoles.js'
import { timelineAnnotations } from '../src/timelineAnnotations.js'
import { eventBar } from '../src/timelineEvents.js'

const at = hour => new Date(Date.UTC(2026, 9, 20, hour)).toISOString()
const seconds = hour => Date.parse(at(hour)) / 1000
const bar = hour => ({ open_time: at(hour), close_time: at(hour + 4),
  open: 1.1, high: 1.104, low: 1.098, close: 1.102 })
const candles = [bar(0), bar(4), bar(8)]
const cutoff = at(13)
const fact = (id, evidence) => ({ id, evidence, role: 'context', text: 'Evidence ' + id })
const release = { at: at(1), title: 'CPI', url: 'https://www.bls.gov/news.release/cpi.htm', currency: 'USD' }
const schedule = { as_of: cutoff, until: at(181), sources: [{ source: release.url, status: 'current' }],
  recent: [release], upcoming: [{ ...release, title: 'Payrolls', at: cutoff }] }

test('the event time has to be inside an actual saved H4, including partial bars and gaps', () => {
  const prices = [...candles, { ...bar(60), complete: false, close_time: at(62) }]
  assert.deepEqual([0, 4, 11, 12, 27, 60, 61, 62, 63].map(hour =>
    eventBar(prices, { at: seconds(hour) })), [0, 1, 2, -1, -1, 3, 3, -1, -1])
  assert.equal(eventBar(prices, { at: null }), -1)
  assert.equal(eventBar(prices, { at: seconds(4), upcoming: true }), -1)
})

test('an average names only its own window, even when another range has exactly the same candles', () => {
  const rows = ['full', 'custom', 'latest'].map(id => ({ id, first: 2, last: 2 }))
  const data = timelineAnnotations({ candles, rows }, { events: [] }, [
    { windowId: 'full' }, { summary: 'structure_detail' }, { windowId: 'missing' },
    { windowId: 'latest', bar: { ...bar(8), close_time: at(13) } },
  ])
  assert.deepEqual([...data.byWindow.keys()], ['full'])
  assert.deepEqual(data.citations.map(ref => ref.target), ['full', undefined, undefined, undefined])
  assert.deepEqual(data.markers, [])
})

test('a setup calendar can extend chart context without changing the initial zoom, scores or cutoff', () => {
  const scores = { start: at(4), end: at(12), complete: true, candle_count: 2 }
  const review = { score_context: { full: scores, facts: [fact('schedule', { economic_calendar: schedule })] },
    result: { context_facts: ['schedule', 'full'] } }
  const snapshot = { data_through: at(12), cutoff_at: cutoff, source_candles: [...candles, bar(12)],
    catalog: { facts: [fact('full', { score_window: 'full' })] } }
  const view = timelineView(review, snapshot, 'strategy')
  assert.deepEqual(view.candles, candles)
  assert.equal(view.initialFirst, 1)
  assert.equal(view.rows[0].first, 1)
  assert.equal(view.annotations.byWindow.get('full')[0].id, 'full')
  assert.deepEqual(view.annotations.events.map(e => [e.target, e.groupCited, e.cited]),
    [['marked-0', true, false], [undefined, true, false]])
  assert.deepEqual(view.annotations.markers.map(m => m.shape), ['circle'])
  const withoutPrices = timelineView(review, { ...snapshot, source_candles: [] }, 'strategy')
  assert.equal(withoutPrices.annotations.events.length, 2)
  assert.equal(withoutPrices.annotations.pins.length, 0)
  assert.ok(withoutPrices.annotations.citations.every(c => !c.target))
})

test('a trade groups facts and events by candle without inheriting citations from another tab', () => {
  const facts = [fact('entry', { scope: 'entry' }), fact('last', { scope: 'latest' }),
    fact('recent', { scope: 'recent', result: bar(8) }), fact('hold', { scope: 'full_trade' })]
  const review = { result: { context_facts: facts.map(f => f.id) } }
  const snapshot = { trade: { entry_at: at(5) }, entry_score: { candle: bar(0) },
    cutoff_at: cutoff, data_through: at(12), source_candles: candles, latest: bar(8),
    full_trade: { candles: candles.slice(1), summary: { complete: true, candle_count: 2 } },
    recent_candles: candles.slice(1), catalog: { facts },
    review_calendar: { ...schedule, recent: [{ ...release, at: at(8) }, { ...release, title: 'Inflation', at: at(9) }] } }
  const { annotations } = timelineView(review, snapshot, 'strategy')
  assert.deepEqual(annotations.markers.map(m => [m.time, m.shape]),
    [[seconds(0), 'square'], [seconds(8), 'circle'], [seconds(8), 'square']])
  const pin = annotations.byTime.get(seconds(8))
  assert.deepEqual(pin.citations.map(c => c.id), ['last', 'recent'])
  assert.equal(pin.events.length, 2)
  assert.equal(annotations.byWindow.get('hold')[0].id, 'hold')
  assert.equal(annotations.byWindow.has('recent'), false)
  assert.equal(timelineView(review, snapshot, 'overall', null).annotations.citations.length, 0)
})

test('only the explicitly cited published result gets a citation on a shared candle', () => {
  const reports = ['cpi', 'jobs'].map(id => ({ ...release, title: id, id, at: at(10), observed_at: at(11),
    result: 'Reported value' }))
  const data = { version: 'review_context_v1', through: at(12), structure: { highs: [], lows: [] },
    daily: { periods: [] }, weekly: { periods: [] }, news: { as_of: cutoff, reports } }
  const statement = { explanation: 'A comparison.', fact_ids: ['summary'] }
  const review = { score_context: { market_context: data, session: {
    start: at(0), end: at(12), candle_count: 3, complete: true } },
    result: { independent_review: { perspective: statement, counterargument: statement, blind_spots: [statement],
      check_id: null, market_read: 'Saved reading', news_read: { explanation: 'CPI', fact_ids: ['cpi'] } } } }
  const snapshot = { data_through: at(12), cutoff_at: cutoff, source_candles: candles,
    catalog: { facts: [fact('summary', { scope: 'summary' })] } }
  const { annotations } = timelineView(review, snapshot, 'market')
  assert.deepEqual(annotations.events.map(e => e.cited), [true, false])
  assert.deepEqual(annotations.pins[0].citations.map(ref => ref.id), ['cpi'])
  assert.equal(annotations.pins[0].citations[0].target, annotations.pins[0].id)
  assert.deepEqual(annotations.markers.map(m => m.shape), ['circle', 'square'])
})
