export const rightOffset = 2
export const zoomOutStep = 1.4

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
