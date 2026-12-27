import test from 'node:test'
import assert from 'node:assert/strict'
import { ChartMarkerRows } from '../src/ChartMarkerRows.js'
import { chartMarkerDisplay } from '../src/marketChartData.js'

const event = { time: 10, position: 'paneBottom', shape: 'circle', color: '#ff4500' }
const zone = { time: 10, position: 'paneBottom', shape: 'square', color: '#d8a64b' }

function chartRows(events, zones, scale) {
  const rows = new ChartMarkerRows()
  rows.attached({ chart: { timeScale: () => scale }, requestUpdate() {} })
  rows.setMarkers(chartMarkerDisplay([...events, ...zones]).bottom)
  return rows
}

test('events and zone history starts stack below the same candle and follow the pane height and pan', () => {
  let x = 80
  const rows = chartRows([event], [zone], { width: () => 200, timeToCoordinate: t => t === 10 ? x : null })
  const marks = []
  const context = {
    save() {}, restore() {}, beginPath() {}, fill() {},
    arc(x, y) { marks.push([this.fillStyle, x, y]) },
    fillRect(x, y, width, height) { marks.push([this.fillStyle, x + width / 2, y + height / 2]) },
  }
  const draw = height => rows.draw({ useMediaCoordinateSpace: render => render({ context, mediaSize: { height } }) })
  draw(300)
  x = 126.5
  draw(350)
  assert.deepEqual(marks, [
    [event.color, 80, 290], [zone.color, 80, 278],
    [event.color, 126.5, 340], [zone.color, 126.5, 328],
  ])
})

test('adjacent candles can share a row again after zooming in, with no sideways shifts', () => {
  let spacing = 5
  const scale = { width: () => 300, timeToCoordinate: time => time * spacing }
  const rows = chartRows([event], [{ ...zone, time: 11 }, zone], scale)
  const positions = () => rows.layout().points.map(({ x, row }) => [x, row])
  assert.deepEqual(positions(), [[50, 0], [50, 1], [55, 2]])
  spacing = 20
  assert.deepEqual(positions(), [[200, 0], [200, 1], [220, 0]])
})

test('a tap follows the rendered marker row when several candles fit under the same symbol', () => {
  const scale = { width: () => 300, timeToCoordinate: time => 270 + time }
  const rows = chartRows([event], [{ ...zone, time: 11 }], scale)
  assert.equal(rows.markerAt({ x: 282, y: 290 }, 300).time, 10)
  assert.equal(rows.markerAt({ x: 280, y: 278 }, 300).time, 11)
  assert.equal(rows.markerAt({ x: 280, y: 100 }, 300), undefined)
  assert.equal(rows.markerAt(undefined, 300), undefined)
})

test('different types share the lowest row when separated and stack only on collision', () => {
  const scale = { width: () => 300, timeToCoordinate: time => time }
  const rows = chartRows([event, { ...event, time: 80 }], [{ ...zone, time: 19 }, { ...zone, time: 85 }], scale)
  assert.deepEqual(rows.layout().points.map(({ x, row }) => [x, row]), [[10, 0], [19, 0], [80, 0], [85, 1]])
})

test('only visible marks add bottom padding and the price range and native margins survive', () => {
  const info = { priceRange: { minValue: 1, maxValue: 2 }, margins: { above: 21, below: 14 } }
  const scale = { width: () => 120, timeToCoordinate: time => time === 10 ? 60 : null }
  const rows = chartRows([event], [{ ...zone, time: 20 }], scale)
  assert.deepEqual(rows.fit(info), { ...info, margins: { above: 21, below: 26 } })
  assert.equal(info.margins.below, 14)
  for (const x of [-15, 125, null]) {
    scale.timeToCoordinate = () => x
    assert.equal(rows.fit(info), info)
    assert.deepEqual(rows.layout().points, [])
  }
  rows.detached()
  assert.equal(rows.fit(info), info)
})
