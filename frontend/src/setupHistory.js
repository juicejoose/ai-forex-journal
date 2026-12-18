import { chartNumber, chartTime } from './marketChartData.js'
import { patternMarkers } from './setupPatterns.js'

export function setupChartSnapshot(snapshot, extend = false, fullScore = snapshot?.full_setup_score) {
  const market = snapshot?.market_data
  if (market && fullScore) {
    // Pair scores with the same frozen H4 prices used by Python, including legacy reconstructions.
    const candles = fullScore.preceding ?? market.chart_context.candles
    return { ...market, setupScores: fullScore.candles, chart_context: { ...market.chart_context, candles } }
  }
  if (!market || (!extend && !snapshot.zones?.some(zone => zone.history?.origin_at))) return market
  const first = chartTime(market.candles?.[0]?.open_time)
  const cutoff = chartTime(snapshot.cutoff_at)
  const detailed = new Map((market.chart_context?.candles ?? []).map(candle => [candle.open_time, candle]))
  const history = (snapshot.source_candles ?? []).filter(candle => {
    const closed = chartTime(candle.close_time)
    return closed !== null && closed <= first && closed <= cutoff
  }).map(candle => detailed.get(candle.open_time) ?? candle)
  return { ...market, chart_context: { purpose: 'display_only', candles: history, extended_zone_history: true } }
}

// Python measures distance to the zone. Inside the bounds the distance is zero,
// even if the price is several pips away from either edge.
export function zonePriceFacts(zone, reference, lastClose) {
  const position = (side, distance) => {
    if (side === 'inside') return 'Inside zone'
    if (side !== 'above' && side !== 'below') return 'Unavailable'
    return Number.isFinite(distance)
      ? `${distance.toFixed(1)} pips ${side}`
      : side === 'above' ? 'Above zone' : 'Below zone'
  }
  const facts = []
  const usesClose = reference?.basis === 'last_completed_close'
  if (!usesClose) {
    const basis = reference?.basis === 'quote_midpoint' ? 'Practice midpoint' : 'Reference'
    facts.push([`${basis} · ${chartNumber(reference?.value)}`, position(zone.price_position, zone.distance_pips)])
  }
  facts.push([`Last H4 close · ${chartNumber(lastClose)}`,
    position(zone.last_close_position, usesClose ? zone.distance_pips : null)])
  const overlap = zone.last_candle_overlaps
  facts.push(['Last H4 range', typeof overlap === 'boolean' ? overlap ? 'Overlapped zone' : 'No overlap' : 'Unavailable'])
  return facts
}

export function zoneChartMarkers(zone, rows, showCloses = false, showPatterns = false) {
  const candles = new Map(rows.map(row => [row.time, row.candle]))
  const markers = (zone?.history?.events ?? []).filter(event => {
    const time = chartTime(event.open_time)
    const candle = candles.get(time)
    return candle && chartTime(candle.close_time) === chartTime(event.close_time) &&
      (event.kind === 'visit_start' || showCloses && event.kind === 'close_position')
  }).map(event => ({
    time: chartTime(event.open_time), position: 'belowBar',
    shape: event.kind === 'visit_start' ? 'circle' : 'square',
    color: event.kind === 'visit_start' ? '#d8a64b' : event.position === 'above' ? '#598cec' : event.position === 'below' ? '#d65e70' : '#84949d',
    text: event.kind === 'visit_start' ? `V${event.visit_number}${event.boundary_start ? '*' : ''}` : event.position,
  }))
  const start = chartTime(zone?.history?.coverage_start)
  if (start !== null && candles.has(start)) markers.push({
    time: start, position: 'paneBottom', shape: 'square', color: '#d8a64b', text: 'Zone history',
  })
  if (showPatterns) markers.push(...patternMarkers(zone?.patterns, rows))
  return markers.sort((a, b) => a.time - b.time)
}

function observedWindow(zone, rows) {
  const from = chartTime(zone?.history?.coverage_start)
  const through = chartTime(zone?.history?.coverage_end)
  if (from === null || through === null) return null
  const start = rows.findIndex(row => row.time >= from)
  const end = rows.findLastIndex(row => chartTime(row.candle.close_time) <= through)
  return start >= 0 && end >= start ? { start, end } : null
}

export function allZoneMarkers(zones, model, showCloses, showPatterns) {
  const saved = model.rows.slice(0, model.endIndex + 1)
  const byTime = new Map()
  const groups = new Map()
  for (const zone of zones) {
    const window = observedWindow(zone, saved)
    if (!window) continue
    const rows = saved.slice(window.start, window.end + 1)
    for (const marker of zoneChartMarkers(zone, rows, showCloses, showPatterns)) {
      const { time, position, text } = marker
      if (!byTime.has(time)) byTime.set(time, [])
      byTime.get(time).push(`${zone.id} · ${zone.label} · ${text}`)
      // Never let a visit hide a close, rejection, breakout or retest on the same bar.
      const key = `${time}-${position}-${marker.shape}-${marker.color}-${text}`
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push({ ...marker, text: `${zone.id} ${text === 'Zone history' ? 'start' : text}` })
    }
  }
  // Only collapse repeated, identical markers. The readout keeps every zone ID.
  const markers = [...groups.values()].flatMap(group => group.length <= 2 ? group : [
    { ...group[0], text: `${group[0].text} +${group.length - 1}` },
  ])
  return { markers: markers.sort((a, b) => a.time - b.time), byTime }
}

export function zoneLineData(zone, rows, boundary) {
  const price = Number(zone?.[boundary])
  const window = observedWindow(zone, rows)
  if (!window || !Number.isFinite(price) || price <= 0) return []
  return [...new Set([window.start, window.end])].map(index => ({ time: rows[index].time, value: price }))
}

export function zoneBoundaryLines(zones, model) {
  if (!zones?.length) return []
  const saved = model.rows.slice(0, model.endIndex + 1)
  return zones.flatMap(zone => {
    const lower = zoneLineData(zone, saved, 'lower')
    const upper = zoneLineData(zone, saved, 'upper')
    if (!lower.length || !upper.length) return []
    return lower[0].value === upper[0].value ? [lower] : [lower, upper]
  })
}

export function zoneHistoryBands(zones, { rows, startIndex, endIndex }) {
  if (!zones?.length || !(endIndex >= startIndex)) return []
  // The later review candles are never part of a saved zone's history.
  const saved = rows.slice(0, endIndex + 1)
  return zones.flatMap(zone => {
    const lower = Number(zone.lower), upper = Number(zone.upper)
    if (!['support', 'resistance'].includes(zone.kind) || !Number.isFinite(lower) ||
        !Number.isFinite(upper) || lower <= 0 || upper < lower) return []
    const band = { lower, upper, label: zone.label, kind: zone.kind }
    if (zone.history?.coverage_start || zone.history?.coverage_end) {
      const window = observedWindow(zone, saved)
      return window ? [{ ...band, ...window }] : []
    }
    // A manual level without observations is a reference, never a historical visit.
    const start = zone.origin_at || zone.history?.origin_at ? endIndex : startIndex
    return [{ ...band, start, end: endIndex, referenceOnly: true }]
  })
}

export function zoneEventLabel(event) {
  if (event.kind === 'visit_start') return `Visit V${event.visit_number}${event.boundary_start ? ' · boundary group' : ''}`
  const prefix = event.after_gap ? 'First close after gap' : event.previous_position ? 'Close changed to' : 'First observed close'
  return `${prefix} ${event.position}`
}
