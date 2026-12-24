import { chartTime } from './marketChartData.js'

// Python owns the classification and its relation to the proposed direction.
// A past reaction, even the most recent one, cannot stand in for a match at capture.
function verifiedMatch(match, current, end) {
  if (!match?.event_id || end === null || !['bullish', 'bearish'].includes(match.direction) ||
      !['supports', 'conflicts'].includes(match.relation) ||
      !['rejection', 'breakout', 'retest_held'].includes(match.kind)) return null
  const found = current?.eligible_closes > 0 && current.events?.some(event =>
    event.id === match.event_id && event.kind === match.kind && event.direction === match.direction &&
    chartTime(event.close_time) === end)
  return found ? match : null
}

export function capturedZoneMatch(zone, through) {
  return verifiedMatch(zone.latest_match, zone.patterns?.windows?.in_range, chartTime(through))
}

// The coach records a list of current reactions and a separate role for each event.
// The aggregate price-action status can be mixed, so never copy it onto a single zone.
export function tradeZoneReading(zone, snapshot) {
  const { readout, facts } = snapshot.catalog
  const price = readout.price_action
  const end = chartTime(snapshot.data_through)
  const entry = chartTime(snapshot.trade.entry_at)
  const cutoff = chartTime(snapshot.cutoff_at)
  const current = zone.patterns.windows.since_entry
  if (zone.history.status === 'not_requested') return { message: 'Position only' }
  if (!readout.hold_closes || price.status === 'awaiting_close') return { message: 'Awaiting first close' }
  if (!snapshot.covers_latest_close || price.status === 'unavailable' || end === null ||
      entry === null || cutoff === null || end <= entry || end > cutoff) {
    return { message: 'Latest close unavailable' }
  }
  if (!current?.eligible_closes) return { message: 'No eligible closes' }
  const saved = price.matches.find(item => item.zone_id === zone.id)
  if (!saved?.event_id || !['supports', 'opposes', 'mixed'].includes(price.status)) {
    return { message: zone.history.status === 'partial_history' ? 'Limited history' : 'No directional match' }
  }
  const fact = facts.find(({ evidence }) => {
    const event = evidence?.pattern_event
    return evidence?.zone_id === zone.id && event?.id === saved.event_id &&
      event.kind === saved.kind && event.direction === saved.direction && chartTime(event.close_time) === end
  })
  const match = verifiedMatch({ ...saved, relation: fact?.role }, current, end)
  return match ? { match } : { message: 'Match unavailable' }
}

export function tradeZoneNotice(zone, snapshot) {
  if (snapshot.zone_source === 'review_annotations') return 'Added for this review only. Earlier reactions are retrospective.'
  if (zone.provenance === 'entry_correction') return 'Corrected after entry. Earlier reactions use the corrected level.'
  if (zone.provenance === 'trade_edit') return 'Added after entry. Earlier reactions are retrospective.'
  return null
}

export function patternReading(period, kind) {
  const count = period.counts?.[kind]
  const rate = period.per_100_closes?.[kind]
  if (!(period.eligible_closes > 0) || !Number.isInteger(count) || count < 0 ||
      !Number.isFinite(rate) || rate < 0 || rate > 100) return null
  return { count, rate }
}

export function savedZonePeriods(zone, trade = false) {
  const { before_range, in_range, through_entry, since_entry } = zone.patterns.windows
  if (trade) return [{ name: 'Through entry', ...through_entry }, { name: 'Since entry', ...since_entry }]
  return [{ name: 'Before range', ...before_range }, { name: 'In range', ...in_range }]
}
