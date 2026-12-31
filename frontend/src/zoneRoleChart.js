import { chartTime } from './marketChartData.js'
import { roleEventLabel, roleLabel, savedRole } from './zoneRoles.js'
import { zoneColor } from './ZoneBands.js'

export function roleColor({ state, role }) {
  if (state === 'potential') return '#d8a64b'
  return state === 'unknown' || !role ? '#84949d' : zoneColor(role)
}

function observationWindow(zone) {
  const start = chartTime(zone.role_history.coverage_start ?? zone.history?.coverage_start)
  const end = chartTime(zone.role_history.coverage_end ?? zone.history?.coverage_end)
  return candle => {
    const close = chartTime(candle.close_time)
    return start !== null && end !== null && candle.complete !== false &&
      !['after_exit', 'after_review', 'forming'].includes(candle.timeline_phase) &&
      chartTime(candle.open_time) >= start && close !== null && close <= end
  }
}

// Only Python events change a role. A break or hold is known at the close;
// the band takes its new color from the next candle, even on a clipped chart.
export function roleBands(bands, zones, rows) {
  if (!zones?.length) return bands
  return bands.flatMap(band => {
    const zone = zones.find(item => item.label === band.label)
    const history = savedRole(zone)
    if (!history || !Array.isArray(history.events) || !zone.history?.coverage_end) return [band]
    const observed = observationWindow(zone)
    const unknown = { state: 'unknown', role: null }
    let current = history.initial_state === 'unknown' ? unknown : { state: 'original', role: zone.kind }
    const changes = history.events.filter(event => event.kind !== 'rejection' && observed(event))
      .map(event => ({ event, time: chartTime(event.kind === 'gap' ? event.open_time : event.close_time) }))
    const segments = []
    let next = 0
    for (let i = band.start; i <= band.end; i++) {
      const row = rows[i]
      while (next < changes.length && changes[next].time <= row.time) current = changes[next++].event
      const role = observed(row.candle) ? current : unknown
      const last = segments.at(-1)
      if (last && last.state === role.state && last.kind === (role.role ?? band.kind)) last.end = i
      else segments.push({
        ...band, start: i, end: i, state: role.state, kind: role.role ?? band.kind,
        color: roleColor(role), referenceOnly: !role.role || role.state === 'potential',
      })
    }
    return segments
  })
}

// Add the role to an existing scored pattern's label when both share a bar.
// Independent role observations get small squares, never another scoring arrow.
export function roleMarkers(zone, candles, patterns) {
  const history = savedRole(zone)
  if (!Array.isArray(history?.events) || !zone.history?.coverage_end) return patterns
  const observed = observationWindow(zone)
  const byTime = new Map(patterns.map(marker => [marker.time, marker]))
  for (const event of history.events) {
    const time = chartTime(event.open_time)
    const candle = candles.get(time)
    if (!candle || !observed(candle) || chartTime(candle.close_time) !== chartTime(event.close_time)) continue
    const existing = byTime.get(time)
    const description = ['break', 'held_retest', 'late_retest'].includes(event.kind)
      ? roleEventLabel(event) + ' · ' + roleLabel(event) : roleEventLabel(event)
    if (existing) byTime.set(time, { ...existing, text: existing.text + ' · ' + description })
    else byTime.set(time, { time, shape: 'square', color: roleColor(event),
      position: event.role === 'support' ? 'belowBar' : 'aboveBar', text: description })
  }
  return [...byTime.values()]
}
