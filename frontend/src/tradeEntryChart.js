import { validChartContext } from './chartContext.js'
import { chartTime } from './marketChartData.js'
import { localInputTime } from './setupDrawing.js'

export const entryChartFields = {
  stopLoss: 'Initial stop', takeProfit: 'Initial target',
}

export function tradePriceLevels({ direction, entryPrice, stopLoss, takeProfit }) {
  const levels = []
  function add(value, title, color) {
    const text = String(value ?? '').trim()
    if (/^\d+(\.\d{1,5})?$/.test(text) && Number(text) > 0 && Number(text) <= 100) {
      levels.push({ title, price: Number(text), color })
    }
  }
  if (direction === 'long') add(entryPrice, 'Long entry', '#3275df')
  if (direction === 'short') add(entryPrice, 'Short entry', '#d13b50')
  add(stopLoss, entryChartFields.stopLoss, '#d65e70')
  add(takeProfit, entryChartFields.takeProfit, '#249c79')
  return levels
}

export function entryChartPosition(candles, entryAt, now = Date.now()) {
  const at = chartTime(entryAt)
  if (at === null || at * 1000 > now || at < Date.UTC(2000, 0, 1) / 1000) return null
  const candle = candles.find(row => chartTime(row.open_time) <= at && at < chartTime(row.close_time))
  const outside = !candles.length || at < chartTime(candles[0].open_time) || at >= chartTime(candles.at(-1).close_time)
  return { at, time: chartTime(candle?.open_time), outside }
}

// An exit at a candle boundary belongs to the candle that just closed.
export function exitChartPosition(candles, exitAt, entryAt, now = Date.now()) {
  const at = chartTime(exitAt), start = chartTime(entryAt)
  if (at === null || start === null || at < start || at * 1000 > now) return null
  const closing = at > start && candles.find(row => chartTime(row.open_time) < at && at <= chartTime(row.close_time))
  return closing ? { at, time: chartTime(closing.open_time) } : entryChartPosition(candles, exitAt, now)
}

export function tradeEditWindow(timeline) {
  if (!timeline) return null
  // Reuse the validated timeline as chart context only. The editable fills supply the markers.
  const candles = [...timeline.chart_context.candles, ...timeline.candles]
  return candles.length ? { analysis_kind: 'trade_entry_chart', candles, as_of: timeline.as_of } : null
}

// The saved timeline may describe an earlier exit than the one being edited.
export function previewTradeExit(chart, exitAt) {
  if (!chart || exitAt == null) return chart
  const exit = chartTime(exitAt)
  const candles = chart.candles.map(row => {
    const open = chartTime(row.open_time), close = chartTime(row.close_time)
    return { ...row,
      timeline_phase: exit !== null && open >= exit ? 'after_exit' : 'entry_chart',
      contains_post_exit_prices: exit !== null && open < exit && exit < Math.min(close, chartTime(chart.as_of)),
    }
  })
  return { ...chart, candles }
}

export function entryChartWindow(context, at) {
  const boundary = context?.before_at
  if (!validChartContext(context,boundary,boundary)) throw new Error('The entry chart data could not be validated.')
  const candles = [...context.preceding, ...context.following.map(row=>({...row,timeline_phase:'entry_chart'}))]
  if (!candles.length) throw new Error('No chart candles were available for that time.')
  const requested = chartTime(at || context.retrieved_at)
  const selected = candles.findLast(candle=>chartTime(candle.open_time) <= requested) ?? candles[0]
  return {snapshot:{analysis_kind:'trade_entry_chart', candles, as_of:context.retrieved_at}, selected:chartTime(selected.open_time)}
}

export function pickTradeOrigin(form, key, candle, entryAt, now = Date.now()) {
  const open = chartTime(candle?.open_time), close = chartTime(candle?.close_time)
  if (!candle?.complete || open === null || close === null || close <= open || close * 1000 > now) {
    throw new Error('Select a completed H4 candle.')
  }
  const entryZones = form.entryZones ?? form.entryZoneCorrections
  const entryZone = entryZones.some(zone => zone?.key === key)
  if (entryZone && (chartTime(entryAt) === null || close > chartTime(entryAt))) {
    throw new Error('Select a candle that closed by the trade entry time.')
  }
  const zones = entryZone ? entryZones : form.reviewZones ?? []
  const index = zones.findIndex(zone => zone?.key === key)
  if (index === -1) throw new Error('Choose a zone again before selecting its origin.')
  const updated = zones.with(index, {...zones[index], originAt:localInputTime(candle.open_time), pickedOrigin:candle.open_time})
  if (form.entryZones) return {entryZones:updated}
  return entryZone ? {entryZoneCorrections:updated, entryZonesEdited:true} : {reviewZones:updated, zonesEdited:true}
}

export function pickTradeField(field, price) {
  if (!Object.hasOwn(entryChartFields,field) || !Number.isFinite(price) || price <= 0 || price > 100 || Number(price.toFixed(5)) === 0) {
    throw new Error('Select a valid price in the price pane.')
  }
  return {[field]:price.toFixed(5)}
}
