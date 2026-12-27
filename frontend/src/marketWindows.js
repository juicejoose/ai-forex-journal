import { signedPoints } from './assessmentWeighting.js'
import { chartTime } from './marketChartData.js'

const volatilityGroup = 'Volatility & consolidation'
const directions = { rising: 'Rising', falling: 'Falling', mixed: 'Mixed' }
const marker = bar => ({
  time: chartTime(bar.open_time), shape: 'circle', position: 'aboveBar', color: '#568be0',
})

function higherWindow(id, label, reading, part, closed, floor) {
  const { periods, direction } = reading
  if (periods.length > 3) return null
  const segments = []
  const markers = []
  // Match each saved period independently. A holiday can shorten a trading week.
  for (const period of periods) {
    const start = chartTime(period.start)
    const end = chartTime(period.end)
    const first = closed.findIndex((bar, i) => i >= floor && chartTime(bar.open_time) === start)
    const last = closed.findIndex((bar, i) => i >= floor && chartTime(bar.close_time) === end)
    if (first < floor || last < first || (segments.length && first !== segments.at(-1).last + 1) ||
        closed[last].close !== period.close ||
        (period.open != null && closed[first].open !== period.open) ||
        !matchesExtremes(closed.slice(first, last + 1), period)) return null
    segments.push({ first, last })
    markers.push(marker(closed[last]))
  }
  const complete = periods.length === 3 && Object.hasOwn(directions, direction)
  const scored = complete && part?.direction === direction && part.weight > 0 && Number.isFinite(part.points)
  const trend = complete ? directions[direction] : 'Incomplete'
  const closes = periods.map(p => p.close.toFixed(5)).join(' → ')
  return { id, label, first: segments[0].first, last: segments.at(-1).last, context: true,
    role: scored ? 'Scored' : 'Context', group: 'Higher timeframes', markers, segments,
    note: trend + (scored ? ' · ' + signedPoints(part.points) + ' pts' : ''),
    detail: 'Dots mark the completed ' + id + ' closes in order · ' + closes + '. ' +
      (complete ? 'Python compared these three closes.' : 'Three complete periods are required for direction.') }
}

function matchesExtremes(bars, values) {
  return (values.high == null || Math.max(...bars.map(bar => bar.high)) === values.high) &&
    (values.low == null || Math.min(...bars.map(bar => bar.low)) === values.low)
}

function volatilityWindows(rows, closed, floor, volatility, missing) {
  const { bars, atr_pips: atr, prior_mean_pips: prior, ratio } = volatility
  const first = closed.length - bars
  const last = closed.length - 1
  // Each of the 14 seed true ranges needs the preceding close. Wilder smoothing
  // carries those inputs forward through every subsequent H4 reading.
  if (!Number.isInteger(bars) || bars < 15 || first < floor || !Number.isFinite(atr) || atr < 0) {
    missing.push('ATR14 inputs')
    return
  }
  rows.push({ id: 'volatility', label: 'ATR14 inputs', first, last, context: true,
    role: 'Context', group: volatilityGroup, note: atr + ' pips',
    markers: [marker(closed[last])],
    detail: 'The dot marks the latest ATR14 reading. Python used the first close and 14 true ranges, then applied Wilder smoothing through the remaining candles.' })

  if (prior == null) return
  if (bars < 35 || !Number.isFinite(prior) || prior < 0) {
    missing.push('Prior ATR14 average')
    return
  }
  rows.push({ id: 'atr-prior', label: 'Prior ATR14 average', first: last - 20, last: last - 1,
    context: true, role: 'Context', group: volatilityGroup, note: prior + ' pips',
    detail: 'This average covers the previous 20 ATR14 readings and ends one close before the latest reading.' +
      (Number.isFinite(ratio) ? ' Latest ATR14 was ' + ratio + '× that average.' : '') })
}

function consolidationWindow(closed, floor, check) {
  const first = closed.length - check.bars
  const last = closed.length - 1
  if (check.bars !== 6 || first <= floor || chartTime(check.start) !== chartTime(closed[first].open_time) ||
      chartTime(check.end) !== chartTime(closed[last].close_time) ||
      chartTime(check.baseline_end) !== chartTime(closed[first - 1].close_time) ||
      !matchesExtremes(closed.slice(first), check)) return null
  const note = check.possible_range ? 'Possible range' : 'Above threshold'
  return { id: 'consolidation', label: 'Consolidation', first, last, context: true, role: 'Context',
    group: volatilityGroup, note,
    band: { kind: 'range', label: 'H4 range', lower: check.low, upper: check.high },
    markers: [marker(closed[first - 1])],
    detail: 'The last six H4 candles spanned ' + check.range_pips + ' pips. The dot marks the prior ATR14 reading of ' +
      check.prior_atr_pips + ' pips. Twice that reading set the limit of ' + check.limit_pips + ' pips.' }
}

export function marketWindows({ snapshot, closed, market, weighting, missing }) {
  if (!market || !closed.length) return []
  const rows = []
  // Market context never uses the extra prices fetched for old trade zones.
  let floor = Math.max(0, closed.length - 300)
  if (Array.isArray(snapshot.source_candles)) {
    const start = chartTime(snapshot.source_candles[0]?.open_time)
    while (floor < closed.length && (start === null || chartTime(closed[floor].open_time) < start)) floor++
  }
  for (const [id, label] of [['daily', 'Daily closes'], ['weekly', 'Weekly closes']]) {
    const reading = market[id]
    if (!reading?.periods?.length) continue
    const part = weighting?.components.find(component => component.key === id)
    const row = higherWindow(id, label, reading, part, closed, floor)
    if (row) rows.push(row)
    else missing.push(label)
  }
  if (market.volatility) volatilityWindows(rows, closed, floor, market.volatility, missing)
  const check = market.structure?.range_check
  if (check) {
    const row = consolidationWindow(closed, floor, check)
    if (row) rows.push(row)
    else missing.push('Consolidation')
  }
  return rows
}
