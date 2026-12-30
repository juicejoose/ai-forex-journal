import { overrideChecks, overrideNames, signedPoints } from './assessmentWeighting.js'
import { chartTime } from './marketChartData.js'
import { matches } from './reviewScoreHistory.js'
import { zonePriceBand } from './ZoneBands.js'

const base = { context: true, role: 'Override', group: 'Conditional overrides' }

// A custom start changes the weights, never the scope of a safety check.
function scoreScope(snapshot, context, closed) {
  const trade = snapshot.trade
  const scope = context?.full ?? context?.session
  const saved = trade ? snapshot.full_trade?.candles :
    context?.full ? snapshot.full_setup_score?.candles : snapshot.rule_evaluation?.candles
  const count = trade ? saved?.length : scope?.candle_count
  if (!Number.isInteger(count) || count < 1 || count > closed.length) return null
  const first = closed.length - count
  if (trade) {
    const entry = chartTime(trade.entry_at)
    if (entry === null || chartTime(closed[first].close_time) <= entry ||
        (first && chartTime(closed[first - 1].close_time) > entry)) return null
  } else if (chartTime(scope.start) !== chartTime(closed[first].open_time) ||
      chartTime(scope.end) !== chartTime(closed.at(-1).close_time)) return null
  if (saved && (!Array.isArray(saved) || saved.length !== count ||
      !saved.every((row, i) => row?.complete !== false && matches(row, closed[first + i])))) return null
  return { first, saved }
}

function marker(bar, up, color) {
  return { time: chartTime(bar.open_time), position: up ? 'aboveBar' : 'belowBar', color, shape: 'square' }
}

function criticalWindow(state, zone, closed, first, long) {
  const band = zone && zonePriceBand(zone)
  if (!band || !zone.critical || zone.kind !== (long ? 'support' : 'resistance') ||
      band.lower !== Number(state.lower) || band.upper !== Number(state.upper)) return null
  const boundaries = [zone.origin_at, zone.observed_at].filter(value => value != null).map(chartTime)
  if (boundaries.includes(null)) return null
  const start = Math.max(...boundaries)
  while (first < closed.length && chartTime(closed[first].close_time) <= start) first++
  if (first >= closed.length) return null

  const markers = []
  const broken = ['broken', 'reclaimed'].includes(state.status)
  const reclaimed = state.status === 'reclaimed'
  if ((!broken && !['outside_at_start', 'intact'].includes(state.status)) ||
      broken !== Boolean(state.broken_at) || reclaimed !== Boolean(state.reclaimed_at)) return null
  let previous = first - 1
  for (const [time, price, up, color] of [
    [state.broken_at, state.break_close, !long, '#d65e70'],
    [state.reclaimed_at, state.reclaim_close, long, '#249c79'],
  ]) {
    if (!time) continue
    const stamp = chartTime(time)
    const i = closed.findIndex(row => chartTime(row.close_time) === stamp)
    if (i <= previous || closed[i].close !== Number(price) ||
        (up ? closed[i].close <= band.upper : closed[i].close >= band.lower)) return null
    markers.push(marker(closed[i], up, color))
    previous = i
  }
  return { ...base, id: 'override-critical-' + zone.id, label: 'Critical ' + zone.kind + ' · ' + zone.label,
    first, last: closed.length - 1, band, markers, note: state.status === 'outside_at_start'
      ? 'Beyond at start' : state.status[0].toUpperCase() + state.status.slice(1),
    detail: (state.status === 'outside_at_start' ? 'Price started beyond the zone. A return is required before a new break can count.'
      : long ? 'A close below support remains a break until a close above the zone.'
      : 'A close above resistance remains a break until a close below the zone.') +
      (broken ? ' Red marks the saved break.' : '') + (reclaimed ? ' Green marks the reclaim.' : '') }
}

export function overrideWindows({ review, snapshot, closed, market, weighting, missing }) {
  const rules = weighting?.overrides
  if (!rules || (!rules.recent.length && !rules.critical_zones.some(z => z.status !== 'pending'))) return []
  const scope = scoreScope(snapshot, review.score_context, closed)
  const last = closed.length - 1
  if (!scope || chartTime(closed[last].close_time) !== chartTime(snapshot.data_through)) {
    missing.push('Override history')
    return []
  }
  const rows = []
  const { recent, triggers, opposing_choch_at: choch } = rules
  const from = closed.length - recent.length
  const long = weighting.side === 'long'
  const eligible = rules.one_step && !weighting.limitation
  const effect = eligible ? ' Only the strongest matched rule can lower the verdict.'
    : ' This baseline was ineligible for a downgrade.'
  // Use only the contiguous tail Python actually saved, including across a scheduled closure.
  if (from < scope.first || !recent.every((item, i) =>
    chartTime(item.close_time) === chartTime(closed[from + i].close_time) &&
    Math.abs(item.net_score) <= weighting.max_points &&
    (!scope.saved || item.net_score === scope.saved[from + i - scope.first].net_score))) {
    missing.push('Override closes')
  } else {
    for (const [key, description, waiting] of overrideChecks(weighting)) {
      if (key === 'critical_zone' || waiting) continue
      const first = key === 'three_closes' ? from : Math.max(from, last - 1)
      const markers = []
      if (key === 'opposing_choch' && (choch || triggers.includes(key))) {
        const stamp = chartTime(choch)
        const event = market?.structure?.breaks?.find(e => e.kind === 'choch' &&
          e.direction === (long ? 'down' : 'up') && chartTime(e.break_close) === stamp)
        const i = closed.findIndex(row => chartTime(row.close_time) === stamp)
        if (!event || i < first || event.close !== closed[i].close) {
          missing.push('Opposing change of character')
          continue
        }
        markers.push(marker(closed[i], !long, '#a274df'))
      }
      const mark = markers.length ? ' The purple square marks the opposing change.' : ''
      const nets = recent.slice(first - from).map(row => signedPoints(row.net_score)).join(' → ')
      rows.push({ ...base, id: 'override-' + key, label: overrideNames[key], first, last, markers,
        note: triggers.includes(key) ? 'Matched' : 'No match',
        detail: 'Market net · ' + nets + '.' + mark + ' Rule · ' + description + effect })
    }
  }
  for (const state of rules.critical_zones) {
    if (state.status === 'pending') continue
    const zone = snapshot.zones?.find(z => z.id === state.id)
    const row = criticalWindow(state, zone, closed, scope.first, long)
    if (row) rows.push({ ...row, detail: row.detail + effect })
    else missing.push('Critical zone ' + state.id)
  }
  return rows
}
