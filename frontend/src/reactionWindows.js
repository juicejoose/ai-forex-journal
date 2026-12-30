import { chartTime } from './marketChartData.js'
import { matches } from './reviewScoreHistory.js'
import { zoneReactions } from './reviewZoneReactions.js'
import { zonePriceBand } from './ZoneBands.js'

const group = 'Zone reactions'
const names = { breakout: 'Breakout', rejection: 'Rejection', retest_held: 'Held retest' }

function matchesEvent(event, bars, end) {
  const pair = event?.evidence
  return end > 0 && Array.isArray(pair) && pair.length === 2 && matches(event, bars[end]) &&
    bars[end].close === event.close && pair.every((reading, i) => {
      const bar = bars[end - 1 + i]
      return matches(reading, bar) && ['open', 'high', 'low', 'close'].every(key => reading[key] === bar[key])
    })
}

// Limit history markers to patterns present in the saved review's chronology.
export function historyMarkers(zone, snapshot, closed, closes) {
  const events = snapshot.zones?.find(item => item.id === zone.id)?.patterns?.events
  if (!Array.isArray(events)) return []
  const saved = new Map(events.filter(event => event?.id).map(event => [event.id, event]))
  const start = chartTime(zone.history.coverage_start)
  const end = chartTime(zone.history.coverage_end)
  const markers = []
  for (const window of Object.values(zone.patterns?.windows ?? {})) {
    if (!Array.isArray(window?.events)) continue
    for (const item of window.events) {
      const event = saved.get(item?.id)
      const time = chartTime(item?.close_time)
      const i = closes.get(time)
      if (!event || !Object.hasOwn(names, event.kind) || event.kind !== item.kind ||
          !['bullish', 'bearish'].includes(event.direction) ||
          item.direction !== event.direction || item.close !== event.close ||
          time > end || !matchesEvent(event, closed, i) || chartTime(closed[i - 1].open_time) < start) continue
      const up = event.direction === 'bullish'
      const shape = event.kind === 'retest_held' ? (up ? 'arrowUp' : 'arrowDown')
        : event.kind === 'rejection' ? 'circle' : 'square'
      markers.push({ time: chartTime(closed[i].open_time), shape, size: 0.6,
        position: up ? 'belowBar' : 'aboveBar', color: up ? '#249c79' : '#d65e70' })
    }
  }
  return markers.sort((a, b) => a.time - b.time)
}

// Only directional facts at the review close can count. A prior breakout
// explains a held retest but earns no additional points at this close.
export function reactionWindows({ review, snapshot, closed, weighting, missing }) {
  const latest = zoneReactions(review, snapshot, weighting)
  const part = weighting?.components.find(item => item.key === 'zones')
  const last = closed.length - 1
  const zones = snapshot.zones ?? Object.values(review.score_context?.zone_reviews ?? {})
  if (!latest.matches.length) {
    if (part?.event !== 'no_match' || part.points !== 0 || !latest.through ||
        !zones.some(zone => zone.patterns?.status === 'covered')) return []
    return [{ id: 'reaction-none', group, label: 'Latest zone check', first: last, last,
      context: true, role: 'Scored', note: 'No match · 0 pts',
      detail: 'No qualifying directional reaction was recorded at this completed close. Earlier visits added no points.' }]
  }
  if (latest.message) {
    missing.push('Latest zone reactions')
    return []
  }
  const rows = []
  for (const { id, zoneId, label, event, scored } of latest.matches) {
    const zone = zones.find(item => item.id === zoneId)
    const band = zonePriceBand(zone)
    const name = names[event.kind] + ' · ' + label
    if (!band || !matchesEvent(event, closed, last)) {
      missing.push(name)
      continue
    }
    const bullish = event.direction === 'bullish'
    const position = bullish ? 'belowBar' : 'aboveBar'
    const markers = [{ time: chartTime(closed[last].open_time), shape: 'square', position,
      color: bullish ? '#249c79' : '#d65e70' }]
    let first = last - 1
    let detail = 'The previous close gives the approach. The square marks confirmation at the latest close.'
    if (event.kind === 'retest_held') {
      const breakout = zone.patterns?.events?.find(item => item.id === event.breakout_id && item.kind === 'breakout')
      const index = closed.findIndex(bar => matches(breakout, bar))
      if (last - index < 1 || last - index > 6 || breakout?.direction !== event.direction ||
          !matchesEvent(breakout, closed, index)) {
        missing.push(name)
        continue
      }
      first = index - 1
      markers.unshift({ time: chartTime(closed[index].open_time), shape: 'circle', position, color: '#568be0' })
      const age = last - index
      detail = 'The blue dot marks the breakout. The square marks the held retest ' +
        age + (age === 1 ? ' close' : ' closes') + ' later, within the six-close limit.'
    }
    const history = zone.history
    if ((history?.coverage_start && chartTime(history.coverage_start) > chartTime(closed[first].open_time)) ||
        (history?.coverage_end && chartTime(history.coverage_end) !== chartTime(closed[last].close_time))) {
      missing.push(name)
      continue
    }
    const counts = scored && Number.isFinite(part?.points)
    if (counts) detail += latest.opposed ? ' Equally strong opposing reactions canceled out.'
      : ' Only the latest confirmation contributed to the shared zone score.'
    else if (scored === false) detail += ' A stronger match took priority.'
    if (snapshot.trade && (snapshot.zone_source === 'review_annotations' ||
        ['entry_correction', 'trade_edit'].includes(zone.provenance))) detail += ' This level was added or corrected later.'
    rows.push({ id: 'reaction-' + id, label: name, first, last, group, context: true,
      role: counts ? 'Scored' : 'Context', note: event.direction, band, markers, detail })
  }
  return rows
}
