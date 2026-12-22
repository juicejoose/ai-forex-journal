import assert from 'node:assert/strict'
import test from 'node:test'
import { formingEvidence } from '../src/assessmentInputs.js'
import { candleDiagram, captureTiming, factorReading, zoneObservation } from '../src/formingCandleView.js'

const bar = {
  complete: false, open_time: '2026-10-19T21:00:00Z', as_of: '2026-10-19T22:30:00Z',
  scheduled_close: '2026-10-20T01:00:00Z', high: 1.1269, open: 1.1268, last: 1.1256, low: 1.1252,
  indicators: {}, if_closed_now: {}, zone_reads: [],
}

test('timing stays anchored to the captured instant, including near the scheduled close', () => {
  assert.deepEqual(captureTiming(bar), { percent: 37.5, timeLeft: '2h 30m' })
  assert.deepEqual(captureTiming({ ...bar, as_of: bar.open_time }), { percent: 0, timeLeft: '4h' })
  assert.equal(captureTiming({ ...bar, as_of: '2026-10-20T00:59:56Z' }).timeLeft, '<1 min')
})

test('open and last labels follow price order and a flat candle stays centered', () => {
  assert.deepEqual(candleDiagram(bar).levels.map(level => level.key), ['high', 'open', 'last', 'low'])
  const up = { ...bar, open: bar.last, last: bar.open }
  assert.deepEqual(candleDiagram(up).levels.map(level => level.key), ['high', 'last', 'open', 'low'])
  const flat = candleDiagram({ high: 1.1, low: 1.1, open: 1.1, last: 1.1 })
  assert.ok(flat.levels.every(level => level.y === 60))
  assert.equal(flat.band, null)
})

test('shading is limited to the intersection of the saved candle and selected zone', () => {
  const zone = { lower: '1.1260', upper: '1.1280' }
  const { band } = candleDiagram(bar, zone)
  assert.equal(band.y, 15)
  assert.ok(band.height > 0 && band.height < 90)
  assert.equal(candleDiagram(bar, { lower: '1.1280', upper: '1.1290' }).band, null)
  assert.equal(candleDiagram(bar, { lower: bar.high, upper: 1.13 }).band.height, 1)
})

test('initial zone prioritizes possible breaks, then wicks, and omits untouched levels', () => {
  const read = zones => formingEvidence({ mode: 'live', cutoff_at: bar.as_of, forming_candle: { ...bar, zone_reads: zones } })
  const untouched = { state: 'no_test' }
  const test = { state: 'testing' }
  const wick = { state: 'wick_back', kind: 'resistance' }
  const pending = { state: 'possible_break', label: 'Morning low', kind: 'support', beyond_pips: 4 }
  const saved = read([untouched, test, wick, pending])
  assert.deepEqual(saved.zones, [test, wick, pending])
  assert.equal(saved.focus, pending)
  assert.equal(saved.alertZone, 'Morning low')
  assert.equal(read([pending, { ...pending, label: 'Prior week' }]).alertZone, null)
  assert.equal(read([test, wick]).focus, wick)
  assert.equal(read([untouched]).focus, undefined)
  assert.match(zoneObservation(pending), /4 pips below support · Waiting for an H4 close/)
  assert.match(zoneObservation(wick), /Wick above resistance/)
})

test('provisional factor values preserve half points, weighting, neutral and unavailable readings', () => {
  assert.equal(factorReading({ outcome: 'bearish', bearish_points: 0.5 }), 'Bearish · 0.5 pt')
  assert.equal(factorReading({ outcome: 'bullish', bullish_points: 2 }), 'Bullish · 2 pts')
  assert.equal(factorReading({ outcome: 'neutral', bullish_points: 0, bearish_points: 0 }), 'Neutral · 0 pts')
  assert.equal(factorReading({ outcome: 'unavailable', bullish_points: 0, bearish_points: 0 }), 'Unavailable')
})
