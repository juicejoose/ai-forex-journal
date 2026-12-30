import test from 'node:test'
import assert from 'node:assert/strict'
import {eventsByCandle,reviewCalendars,setupCalendar,validCalendar} from '../src/tradeEvents.js'
const event = {at:'2026-12-09T19:00:00Z',currency:'USD',title:'FOMC rate decision',url:'https://www.federalreserve.gov/calendar'}
const conference = {...event,title:'FOMC press conference',at:'2026-12-09T19:30:00Z'}
const data = {as_of:'2026-12-09T18:50:00Z',until:'2026-12-16T18:50:00Z',upcoming:[event,conference],recent:[],
  sources:[{scope:'schedule',in_window:true,status:'current',source:event.url}]}

test('assessment schedules stay tied to their own cutoff, including archived setups', () => {
  const review = { score_context: { facts: [{ evidence: { economic_calendar: data, archived: true } }] } }
  const snapshot = { cutoff_at: data.as_of }
  const [item] = reviewCalendars(review, snapshot)
  assert.equal(item.calendar.data, data)
  assert.equal(item.calendar.archived, true)
  assert.deepEqual(reviewCalendars(review, { cutoff_at: conference.at }), [])
  assert.deepEqual(reviewCalendars({}, { ...snapshot, economic_calendar: null }), [])
  assert.deepEqual(reviewCalendars({}, { ...snapshot, economic_calendar: { ...data,
    sources: [{ ...data.sources[0], checked_at: event.at }] } }), [])
})

test('trade review and entry schedules are validated against different timestamps', () => {
  const entry = { ...data, as_of: '2026-12-09T12:00:00Z' }
  const snapshot = { trade: { entry_at: entry.as_of }, cutoff_at: data.as_of, entry_calendar: entry, review_calendar: data }
  const saved = reviewCalendars({}, snapshot)
  assert.deepEqual(saved.map(item => item.calendar.data), [data, entry])
  assert.deepEqual(reviewCalendars({}, { ...snapshot, entry_calendar: data }), [saved[0]])
  assert.deepEqual(reviewCalendars({}, { ...snapshot, review_calendar: null }), [])
})

test('only official events and release links enter a calendar view',()=>{
  assert.equal(validCalendar(data),true)
  assert.equal(validCalendar({...data,upcoming:[{...event,url:'https://example.org/'}]}),false)
  assert.equal(validCalendar({...data,recent:[{...event,release:{at:event.at,url:'https://example.org/'}}]}),false)
  const bls = {...event, title:'U.S. Consumer Price Index (CPI)', url:'https://www.bls.gov/schedule/news_release/cpi.htm'}
  assert.equal(validCalendar({...data,upcoming:[bls]}),true)
  assert.equal(validCalendar({...data,recent:[{...bls,url:'https://www.bls.gov.example.org/cpi'}]}),false)
  assert.equal(validCalendar(null),false)
})

test('events share their actual H4 candle including the forming candle and never move across a gap',()=>{
  const time=Date.parse('2026-12-09T18:00Z')/1000
  const row={time,candle:{close_time:'2026-12-09T22:00Z',complete:false}}
  const outside={...event,at:row.candle.close_time}
  const events=eventsByCandle({...data,upcoming:[event,conference,outside]},[row])
  assert.deepEqual([...events],[[time,[event,conference]]])
  assert.equal(eventsByCandle(null,[row]).size,0)
})

test('setups use frozen coverage first and archived data only for records without a saved calendar', () => {
  const snapshot = {cutoff_at:data.as_of}
  const legacy = {snapshot,archived_calendar:data}
  assert.deepEqual(setupCalendar(legacy), {cutoff:Date.parse(data.as_of)/1000,archived:true,data})
  assert.equal(setupCalendar({snapshot}).data, null)
  assert.equal(setupCalendar({...legacy,snapshot:{...snapshot,economic_calendar:null}}).data, null)
  const frozen = setupCalendar({snapshot:{...snapshot,economic_calendar:data}})
  assert.equal(frozen.archived,false)
  assert.equal(frozen.data,data)
  const time = Date.parse('2026-12-09T18:00Z')/1000
  assert.deepEqual(eventsByCandle(frozen.data,[{time,candle:{close_time:'2026-12-09T22:00Z'}}]).get(time),
    [event,conference])
})

test('setup charts reject a mismatched cutoff, new observations, unsafe links and later results', () => {
  const view = overrides => setupCalendar({snapshot:{cutoff_at:data.as_of,economic_calendar:{...data,...overrides}}})
  const earlier = '2026-12-09T16:00:00Z'
  const reported = {...event,at:earlier,release:{...event,at:earlier,observed_at:data.as_of}}
  assert.equal(view({recent:[reported]}).data.recent[0],reported)
  for (const invalid of [
    {as_of:event.at},
    {sources:[{...data.sources[0],checked_at:event.at}]},
    {recent:[{...reported,release:{...reported.release,observed_at:event.at}}]},
    {recent:[{...reported,release:{...reported.release,at:event.at}}]},
    {upcoming:[{...event,url:'https://example.org/'}]},
    {upcoming:[{...event,release:event}]},
  ]) assert.equal(view(invalid).data,null)
})
