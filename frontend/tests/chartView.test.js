import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultChartRange, restoreDefaultView } from '../src/chartView.js'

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
