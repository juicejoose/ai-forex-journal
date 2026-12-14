import { validChartContext } from './chartContext.js'
import { chartTime } from './marketChartData.js'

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

export function entryChartWindow(context, at) {
  const boundary = context?.before_at
  if (!validChartContext(context,boundary,boundary)) throw new Error('The entry chart data could not be validated.')
  const candles = [...context.preceding, ...context.following.map(row=>({...row,timeline_phase:'entry_chart'}))]
  if (!candles.length) throw new Error('No chart candles were available for that time.')
  const requested = chartTime(at || context.retrieved_at)
  const selected = candles.findLast(candle=>chartTime(candle.open_time) <= requested) ?? candles[0]
  return {snapshot:{analysis_kind:'trade_entry_chart', candles, as_of:context.retrieved_at}, selected:chartTime(selected.open_time)}
}

export function pickTradeField(field, price) {
  if (!Object.hasOwn(entryChartFields,field) || !Number.isFinite(price) || price <= 0 || price > 100 || Number(price.toFixed(5)) === 0) {
    throw new Error('Select a valid price in the price pane.')
  }
  return {[field]:price.toFixed(5)}
}
