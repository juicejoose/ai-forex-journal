import test from 'node:test'
import assert from 'node:assert/strict'
import { timelineEvents } from '../src/timelineEvents.js'

const entry = '2026-12-08T12:00:00Z'
const through = '2026-12-09T18:00:00Z'
const cutoff = '2026-12-09T18:50:00Z'
const later = '2026-12-09T19:00:00Z'
const url = 'https://www.federalreserve.gov/calendar'
const past = { currency: 'USD', title: 'Fed decision', url, at: through }
const next = { ...past, title: 'Press conference', at: later }
const calendar = { as_of: cutoff, until: '2026-12-16T18:50:00Z', upcoming: [next], recent: [past],
  sources: [{ scope: 'schedule', source: url, in_window: true, status: 'current', checked_at: through }] }
const entryCalendar = { ...calendar, as_of: entry, upcoming: [past, next], recent: [],
  sources: [{ ...calendar.sources[0], checked_at: entry }] }
const report = { ...past, id: 'fed', observed_at: cutoff, result: 'Rate unchanged' }
const series = { id: 'cpi', title: 'CPI', currency: 'USD', result: '+0.2%', at: null, observed_at: cutoff,
  basis: 'observed_series_may_include_revisions', period_end: entry,
  url: 'https://api.bls.gov/publicAPI/v2/timeseries/data/CUSR0000SA0' }
const context = { version: 'review_context_v1', through, structure: { highs: [], lows: [] },
  daily: { periods: [] }, weekly: { periods: [] },
  news: { as_of: cutoff, reports: [report, series], coverage: { CPI: 'limited' } } }
const fact = { id: 'setup_calendar', role: 'context', evidence: { economic_calendar: calendar, archived: true } }
const review = { score_context: { facts: [fact], market_context: context },
  result: { context_facts: [fact.id], independent_review: { market_read: 'Mixed',
    news_read: { explanation: 'No change.', fact_ids: ['fed'] } } } }
const snapshot = { cutoff_at: cutoff, data_through: through }

test('setup schedule is frozen to this assessment and only the calendar group can be cited', () => {
  const { events, notes } = timelineEvents(review, { ...snapshot, economic_calendar: null }, 'strategy',
    [{ id: fact.id, summary: 'schedule' }])
  assert.deepEqual(events.map(event => event.title), [past.title, next.title])
  assert.ok(events.every(event => event.kind === 'schedule' && !event.cited && event.groupCited && !event.result))
  assert.deepEqual(events[0].origins, ['At capture'])
  assert.equal(events[0].at, Date.parse(through) / 1000)
  assert.deepEqual(events.map(event => event.upcoming), [false, true])
  assert.match(notes.join(' '), /archived/)
  const uncited = timelineEvents({ ...review, result: {} }, snapshot, 'strategy')
  assert.ok(uncited.events.every(event => !event.groupCited))
})

test('trade calendars merge identical times but keep distinct entry and review knowledge', () => {
  const tradeFact = { id: 'F9', role: 'context',
    evidence: { scope: 'economic_calendar', review: calendar, at_entry: entryCalendar } }
  const trade = { ...snapshot, trade: { entry_at: entry }, catalog: { facts: [tradeFact] } }
  const { events } = timelineEvents({}, trade, 'strategy', [{ id: 'F9', summary: 'schedule' }])
  assert.equal(events.length, 2)
  assert.deepEqual(events[0].origins, ['At review', 'At entry'])
  assert.ok(events.every(event => event.upcomingAtEntry && event.groupCited && !event.cited))
  assert.equal(events[0].upcoming, false)
  assert.equal(events[1].upcoming, true)
  const changed = { ...entryCalendar, upcoming: [{ ...next, at: cutoff }] }
  const saved = { ...snapshot, trade: trade.trade, review_calendar: calendar, entry_calendar: changed }
  const result = timelineEvents({}, saved, 'strategy')
  assert.equal(result.events.length, 3)
  assert.deepEqual(result.events[1].origins, ['At entry'])
  assert.equal(result.events[1].upcoming, true)
})

test('the market perspective cites individual releases and never dates a revised series on the chart', () => {
  const { events, notes } = timelineEvents(review, snapshot, 'market', [{ group: 'reports', id: 'fed' }])
  assert.deepEqual(events.map(event => [event.reportId, event.cited]), [['fed', true], ['cpi', false]])
  assert.ok(events.every(event => event.kind === 'report' && !event.groupCited && !event.upcoming))
  assert.equal(events[0].result, report.result)
  assert.equal(events[1].at, null)
  assert.match(notes.join(' '), /limited/)
  assert.match(notes.join(' '), /revisions/)
})

test('overall can cite the release summary without crediting every item or importing strategy citations', () => {
  const saved = { ...snapshot, trade: { entry_at: entry }, market_context: context,
    review_calendar: calendar, entry_calendar: entryCalendar }
  const { events } = timelineEvents(review, saved, 'overall', [{ summary: 'news' }])
  assert.equal(new Set(events.map(item => item.id)).size, 4)
  assert.ok(events.every(item => !item.cited && item.groupCited === (item.kind === 'report')))
  const uncited = timelineEvents(review, saved, 'overall')
  assert.ok(uncited.events.every(item => !item.groupCited && !item.cited))
})

test('calendar windows enforce each cutoff and exclude unverified links, results and schedules', () => {
  const saved = { ...snapshot, trade: { entry_at: entry }, review_calendar: calendar }
  for (const invalid of [
    { as_of: cutoff }, { sources: calendar.sources }, { upcoming: [{ ...next, release: report }] },
    { upcoming: [{ ...next, url: 'https://example.com/' }] },
    { upcoming: [{ ...next, at: entryCalendar.until }] },
  ]) {
    const entry_calendar = { ...entryCalendar, ...invalid }
    const { events } = timelineEvents({}, { ...saved, entry_calendar }, 'strategy')
    assert.ok(events.every(item => !item.origins.includes('At entry')))
  }
  const empty = timelineEvents({}, { ...snapshot, economic_calendar: { ...calendar, recent: [], upcoming: [] } }, 'strategy')
  assert.equal(empty.events.length, 0)
  assert.match(empty.notes.join(' '), /No events/)
})

test('later observations, unsafe links and ambiguous IDs cannot become release evidence', () => {
  for (const reports of [[{ ...report, observed_at: later }], [{ ...report, at: later }],
    [{ ...report, url: 'https://example.com/' }], [report, report]]) {
    const market_context = { ...context, news: { as_of: cutoff, reports } }
    const { events, notes } = timelineEvents({ ...review, score_context: { market_context } }, snapshot, 'market')
    assert.equal(events.length, 0)
    assert.match(notes.join(' '), /No verified/)
  }
})
