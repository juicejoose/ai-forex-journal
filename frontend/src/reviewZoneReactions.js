import { chartTime } from './marketChartData.js'

function zonePart(weighting) {
  return weighting?.components?.find(part => part.key === 'zones')
}

export function hasZoneReactions(review, snapshot, weighting) {
  return Boolean(snapshot.zones?.length || Object.keys(review?.score_context?.zone_reviews ?? {}).length ||
    zonePart(weighting))
}

// Match the frozen directional facts, never the last event visible on the chart.
export function zoneReactions(review, snapshot, weighting) {
  const { trade, catalog } = snapshot
  const zones = snapshot.zones ?? Object.values(review?.score_context?.zone_reviews ?? {})
  const part = zonePart(weighting)
  const readout = catalog?.readout
  const price = readout?.price_action
  const end = chartTime(snapshot.data_through)
  const cutoff = chartTime(snapshot.cutoff_at)
  const entry = chartTime(trade?.entry_at)
  const empty = message => ({ matches: [], message })
  if (!zones.length) return empty('No zones were saved for this review.')
  if (trade && (readout?.hold_closes === 0 || price?.status === 'awaiting_close')) {
    return empty('Awaiting the first completed H4 candle after entry.')
  }
  if (end === null || cutoff === null || end > cutoff || (trade && (entry === null || end <= entry ||
      !snapshot.covers_latest_close || price?.status === 'unavailable'))) {
    return empty('The latest eligible H4 close could not be verified.')
  }

  const ids = Array.isArray(part?.fact_ids) && part.fact_ids.length ? part.fact_ids : null
  const matches = []
  for (const { id, role, evidence } of catalog?.facts ?? []) {
    const event = evidence?.pattern_event
    if (!event || !id || chartTime(event.close_time) !== end || evidence.on_latest_candle === false ||
        !['supports', 'conflicts'].includes(role) || !['bullish', 'bearish'].includes(event.direction) ||
        !['rejection', 'breakout', 'retest_held'].includes(event.kind)) continue
    const zoneId = trade ? evidence.zone_id : evidence.pattern_zone_id
    const zone = zones.find(item => item.id === zoneId)
    if (!zone || (trade && (!['supports', 'opposes', 'mixed'].includes(price?.status) ||
        !price.matches?.some(m => m.zone_id === zoneId && m.event_id === event.id &&
          m.kind === event.kind && m.direction === event.direction)))) continue
    matches.push({ id, zoneId, label: zone.label, event, role, scored: ids ? ids.includes(id) : null })
  }
  const partial = price?.partial_coverage || zones.some(zone => zone.patterns?.status !== 'covered')
  let message
  if (ids?.some(id => !matches.some(match => id === match.id)) || (trade && price?.matches?.length > matches.length)) {
    message = 'Some saved reaction details could not be verified.'
  } else if (!matches.length) {
    if (part?.event === 'no_match' || price?.status === 'no_match' || (!part && !trade && !partial)) {
      message = 'No qualifying reaction was recorded at this close.'
    } else {
      message = 'The saved history is insufficient to confirm a reaction at this close.'
    }
  }
  return { matches, message, partial, through: snapshot.data_through, opposed: part?.event === 'opposed' }
}
