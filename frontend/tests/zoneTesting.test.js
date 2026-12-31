import test from 'node:test'
import assert from 'node:assert/strict'
import { savedTesting, testLabel, overlapLabel, zoneTestsByCandle } from '../src/zoneTesting.js'

const at = i => new Date(Date.UTC(2026, 9, 19, 21 + 4 * i)).toISOString()
const candle = i => ({open_time:at(i), close_time:at(i+1), complete:true})
const rows = Array.from({length:5}, (_, i) => ({time:Date.parse(at(i))/1000, candle:candle(i)}))
const model = {rows, endIndex:3}
const zone = {label:'Floor', history:{coverage_start:at(0), coverage_end:at(4), testing:{
  version:'zone_testing_v1',
  candles:['touch','penetration','full_span','penetration'].map((kind,i) => ({
    ...candle(i), kind, index_in_visit:i+1, sustained:i>=2, overlap_pips:[0,2,10,1][i], overlap_percent:[0,20,100,10][i],
  })),
}}}

test('chart text uses the selected contact and never backdates sustained testing', () => {
  const original = structuredClone(zone)
  const notes = zoneTestsByCandle([zone], model)
  assert.equal(notes.size, 4)
  assert.match(notes.get(rows[0].time)[0], /Edge touch · 0.0 pips · 0%/)
  assert.match(notes.get(rows[1].time)[0], /Penetration · 2.0 pips · 20%/)
  assert.doesNotMatch(notes.get(rows[1].time)[0], /Sustained/)
  assert.match(notes.get(rows[2].time)[0], /Full span · 10.0 pips · 100% · Sustained testing H4 #3/)
  assert.match(notes.get(rows[3].time)[0], /Sustained testing H4 #4/)
  assert.deepEqual(zone, original)
})

test('one candle can test multiple zones without adding new markers or inferring a role', () => {
  const line = structuredClone(zone)
  line.label = 'Weekly level'
  const contact = line.history.testing.candles[0]
  Object.assign(contact, {kind:'line_cross', overlap_percent:null, overlap_pips:null})
  assert.equal(overlapLabel(contact), 'Single price')
  assert.equal(testLabel(contact), 'Line cross')
  const notes = zoneTestsByCandle([zone, line], model).get(rows[0].time)
  assert.equal(notes.length, 2)
  assert.match(notes[1], /Weekly level · Line cross · Single price/)
  assert.doesNotMatch(notes[1], /%|breakout/i)
})

test('ignore archived histories without tests, unavailable data, review-only and mismatched candles', () => {
  assert.equal(savedTesting(), null)
  assert.equal(savedTesting({testing:{version:'unknown', candles:[]}}), null)
  assert.equal(zoneTestsByCandle([{history:{visits:[]}}], model).size, 0)
  assert.equal(zoneTestsByCandle([zone], {...model, endIndex:-1}).size, 0)
  const clipped = {...zone, history:{...zone.history, coverage_start:at(1), coverage_end:at(3)}}
  assert.deepEqual([...zoneTestsByCandle([clipped], model).keys()], [rows[1].time, rows[2].time])
  const custom = structuredClone(model)
  Object.assign(custom.rows[0].candle, {complete:false})
  custom.rows[1].candle.timeline_phase = 'after_exit'
  custom.rows[2].candle.timeline_phase = 'after_review'
  custom.rows[3].candle.close_time = at(5)
  assert.equal(zoneTestsByCandle([zone], custom).size, 0)
})
