import test from 'node:test'
import assert from 'node:assert/strict'
import { chartShadeBounds, defaultChartRange, restoreDefaultView } from '../src/chartView.js'

// Include a gap in timestamps. The chart uses equal spacing across trading breaks.
const model = { rows: [10, 20, 30, 160, 170].map(time => ({ time })), startIndex: 1, endIndex: 2 }
function scale(offset = 0, spacing = 10, width = 100) {
  const x = index => offset + spacing * index
  return { width: () => width, logicalToCoordinate: x,
    timeToCoordinate: time => x(model.rows.findIndex(row => row.time === time)) }
}

test('setup shading starts at the cutoff candle’s right edge and stops after the final candle', () => {
  assert.deepEqual(chartShadeBounds(scale(), model, true), {
    review: { left: 5, width: 20, showEdge: true },
    future: { left: 25, width: 20, showEdge: true },
  })
  const single = { ...model, rows: model.rows.slice(0, 4) }
  assert.deepEqual(chartShadeBounds(scale(), single, true).future, { left: 25, width: 10, showEdge: true })
})

test('future shading follows zoom and clips to the visible plot without a false cutoff line', () => {
  assert.deepEqual(chartShadeBounds(scale(-10, 20, 65), model, true), {
    review: { left: 0, width: 40, showEdge: true },
    future: { left: 40, width: 25, showEdge: true },
  })
  assert.deepEqual(chartShadeBounds(scale(-35), model, true), {
    review: null, future: { left: 0, width: 10, showEdge: false },
  })
  assert.equal(chartShadeBounds(scale(80), model, true).future, null)
})

test('only visible setup follow-up candles get a second band', () => {
  for (const shown of [false, undefined]) {
    const bands = chartShadeBounds(scale(), model, shown)
    assert.equal(bands.future, null)
    assert.equal(bands.review.width, 20)
  }
  assert.equal(chartShadeBounds(scale(), { ...model, endIndex: 4 }, true).future, null)
  assert.deepEqual(chartShadeBounds(scale(), { rows: [], endIndex: -1 }, true), { review: null, future: null })
})

test('opening view includes the right padding, one zoom-out step and a minimum span for small sessions', () => {
  assert.deepEqual(defaultChartRange(1), { from: -2, to: 4 })
  assert.deepEqual(defaultChartRange(159), { from: -32, to: 192 })
})

test('reset fits every vertical axis and frames only the currently loaded candles', () => {
  const auto = [false, false, false]
  let range = { from: 8, to: 24 }
  const chart = {
    panes: () => auto.map((_, index) => ({
      priceScale(side) {
        assert.equal(side, 'right')
        return { setAutoScale(value) { auto[index] = value } }
      },
    })),
    timeScale: () => ({ setVisibleLogicalRange(next) { range = next } }),
  }
  restoreDefaultView(chart, 326)
  assert.deepEqual(auto, [true, true, true])
  assert.deepEqual(range, defaultChartRange(326))
  // A setup with its 160 future candles hidden must reset to the shorter window.
  restoreDefaultView(chart, 166)
  assert.deepEqual(range, defaultChartRange(166))
})
