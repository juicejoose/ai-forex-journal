export const rightOffset = 2
export const zoomOutStep = 1.4

// Adjacent candles share an edge even where the market skipped a weekend.
export function chartShadeBounds(scale, { rows, startIndex, endIndex }, showFuture) {
  const empty = { review: null, future: null }
  if (!rows[startIndex] || !rows[endIndex]) return empty
  const first = scale.timeToCoordinate(rows[startIndex].time)
  const last = scale.timeToCoordinate(rows[endIndex].time)
  if (first === null || last === null) return empty
  const halfBar = Math.abs((scale.logicalToCoordinate(1) ?? 0) - (scale.logicalToCoordinate(0) ?? 0)) / 2
  const width = scale.width()
  function clip(start, end) {
    const left = Math.max(0, start)
    const right = Math.min(width, end)
    return right > left ? { left, width: right - left, showEdge: start >= 0 } : null
  }
  const cutoff = last + halfBar
  const final = showFuture && endIndex < rows.length - 1 ? scale.timeToCoordinate(rows.at(-1).time) : null
  return {
    review: clip(first - halfBar, cutoff),
    future: final === null ? null : clip(cutoff, final + halfBar),
  }
}

export function zoomedRange(range, multiplier) {
  const middle = (range.from + range.to) / 2
  const half = Math.max(3, (range.to - range.from) * multiplier / 2)
  return { from: middle - half, to: middle + half }
}

// Use the same framing on first load and reset, including the extra zoom-out step.
export function defaultChartRange(rowCount) {
  return zoomedRange({ from: 0, to: rowCount - 1 + rightOffset }, zoomOutStep)
}

export function restoreDefaultView(chart, rowCount) {
  if (!chart || !rowCount) return
  // Dragging a vertical axis disables automatic fitting for that pane.
  for (const pane of chart.panes()) pane.priceScale('right').setAutoScale(true)
  chart.timeScale().setVisibleLogicalRange(defaultChartRange(rowCount))
}
