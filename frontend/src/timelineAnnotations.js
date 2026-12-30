import { chartTime } from './marketChartData.js'
import { matches } from './reviewScoreHistory.js'
import { rangeLabel } from './setupRange.js'
import { eventBar } from './timelineEvents.js'

// Only explicit IDs can label a window. Overlap, even an identical date range,
// does not make another reading a citation.
export function timelineAnnotations(model, economic, references) {
  const { candles, rows, weighted } = model
  const windows = new Map([...rows, ...(weighted?.periods ?? [])].map(row => [row.id, row]))
  const byWindow = new Map(), byTime = new Map(), byReport = new Map()
  function point(index) {
    if (index < 0) return
    const candle = candles[index]
    const time = chartTime(candle.open_time)
    if (!byTime.has(time)) {
      byTime.set(time, { id: 'marked-' + index, time, label: rangeLabel(candle.open_time) + ' ET',
        group: 'Marked candles', role: candle.complete === false ? 'Provisional' : 'Context',
        first: index, last: index, citations: [], events: [] })
    }
    return byTime.get(time)
  }
  const events = economic.events.map(event => {
    const pin = point(eventBar(candles, event))
    if (pin && event.cited) byReport.set(event.reportId, pin)
    const item = { ...event, target: pin?.id }
    pin?.events.push(item)
    return item
  })
  const citations = references.map(ref => {
    let window = windows.get(ref.windowId)
    let pin
    if (ref.bar) {
      const index = candles.findIndex(c => c.complete !== false && matches(ref.bar, c))
      if (window && (window.first !== index || window.last !== index)) window = null
      pin = point(index)
    } else if (ref.group === 'reports') {
      pin = byReport.get(ref.id)
    } else if (window?.id === 'forming') pin = point(window.first)
    const item = { ...ref, target: window?.id ?? pin?.id, label: window?.label ?? pin?.label }
    if (window) {
      if (!byWindow.has(window.id)) byWindow.set(window.id, [])
      byWindow.get(window.id).push(item)
    }
    pin?.citations.push(item)
    return item
  })
  const pins = [...byTime.values()].sort((a, b) => a.time - b.time)
  const markers = []
  for (const pin of pins) {
    pin.detail = [...new Set(pin.events.map(event => event.title)),
      pin.citations.length && (pin.citations.length === 1 ? '1 AI citation' : pin.citations.length + ' AI citations')]
      .filter(Boolean).join(' · ')
    if (pin.events.length) markers.push({ time: pin.time, shape: 'circle', color: '#ff4500' })
    if (pin.citations.length) markers.push({ time: pin.time, shape: 'square', color: '#8772ed' })
  }
  return { events, notes: economic.notes, citations, byWindow, byTime, pins, markers }
}
