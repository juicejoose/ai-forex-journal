import { scoreDirection } from './tradeScores.js'

// Use the recorded cutoff even when a saved review is opened days later.
export function captureTiming(bar) {
  const open = Date.parse(bar.open_time)
  const close = Date.parse(bar.scheduled_close)
  const captured = Date.parse(bar.as_of)
  const minutes = Math.floor((close - captured) / 60000)
  const hours = Math.floor(minutes / 60)
  const timeLeft = minutes < 1 ? '<1 min' : !hours ? minutes + ' min'
    : hours + 'h' + (minutes % 60 ? ' ' + minutes % 60 + 'm' : '')
  return { percent: 100 * (captured - open) / (close - open), timeLeft }
}

export function factorReading({ outcome, bullish_points: bull, bearish_points: bear }) {
  const label = scoreDirection(outcome)
  if (outcome === 'neutral' && bull === 0 && bear === 0) return label + ' · 0 pts'
  const points = outcome === 'bullish' ? bull : outcome === 'bearish' ? bear : null
  if (!Number.isFinite(points)) return label
  return label + ' · ' + points + (points > 1 ? ' pts' : ' pt')
}

// The diagram shows only the traded range. Labels stay apart even on a doji.
export function candleDiagram(bar, zone) {
  const { high, low, last, open } = bar
  const y = price => high === low ? 60 : 15 + 90 * (high - price) / (high - low)
  const body = last > open ? ['last', 'open'] : ['open', 'last']
  const levels = ['high', ...body, 'low'].map(key => ({ key, price: bar[key], y: y(bar[key]) }))
  const top = Math.min(high, parseFloat(zone?.upper))
  const bottom = Math.max(low, parseFloat(zone?.lower))
  const band = top >= bottom ? { y: y(top), height: Math.max(1, y(bottom) - y(top)) } : null
  return { levels, band }
}

export function zoneObservation(zone) {
  const side = zone.kind === 'support' ? 'below' : 'above'
  const distance = Number.isFinite(zone.beyond_pips)
    ? zone.beyond_pips + (zone.beyond_pips === 1 ? ' pip ' : ' pips ') : ''
  const position = distance + side + ' ' + zone.kind
  switch (zone.state) {
    case 'possible_break': return position + ' · Waiting for an H4 close'
    case 'wick_back': return 'Wick ' + side + ' ' + zone.kind + ' · Price returned to or through the zone'
    case 'opened_beyond': return 'Opened outside · Last price ' + position
    case 'already_beyond': return position + ' · Earlier break or prior close outside'
    case 'returned_to_zone': return 'Returned to the zone from outside'
    case 'testing': return 'Testing the zone or its edge'
    case 'moved_away': return 'Touched the zone and moved away'
    default: return 'No interaction recorded'
  }
}
