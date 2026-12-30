import { chartTime } from './marketChartData.js'
import { ageLabel, breakName } from './reviewMarketContext.js'
import { signedPoints } from './assessmentWeighting.js'

const group = 'Market structure'
const marker = (bar, above, shape, color) => ({
  time: chartTime(bar.open_time), position: above ? 'aboveBar' : 'belowBar', shape, color,
})

const directions = { rising: 'Rising', falling: 'Falling', mixed: 'Mixed' }
const pointNote = points => points === null ? '' : ' · ' + signedPoints(points) + ' pts'

// Match each saved component independently. A verified zero is still a scored reading.
export function swingDirectionPoints(structure, weighting) {
  const part = weighting?.components?.find(p => p.key === 'structure')
  return part?.weight > 0 && Number.isFinite(part.points) && Object.hasOwn(directions, part.direction) &&
    part.direction === structure?.direction ? part.points : null
}

export function persistencePoints(structure, weighting) {
  const part = weighting?.components?.find(p => p.key === 'persistence')
  if (!(part?.weight > 0) || !Number.isFinite(part.points) || !structure) return null
  const { direction, persistence, highs, lows } = structure
  if (direction === 'mixed') {
    return persistence === null && part.strength === null && part.confirmed_bars_ago === null && part.points === 0 ? 0 : null
  }
  if (!['rising', 'falling'].includes(direction) || !persistence || part.strength !== persistence.strength ||
      ![highs, lows].every(pair => Array.isArray(pair) && pair.length === 2 &&
        Number.isInteger(pair[1]?.confirmed_bars_ago) && pair[1].confirmed_bars_ago >= 0)) return null
  // The more recent of the two confirmations has the smaller age.
  const age = Math.min(highs.at(-1).confirmed_bars_ago, lows.at(-1).confirmed_bars_ago)
  return part.confirmed_bars_ago === age ? part.points : null
}

// A swing is usable only after two more closes. Saved pivots and breaks refer
// to close times, while the chart places markers at the candle's open time.
export function structureWindows({ closed, market, missing, weighting, snapshot }) {
  const structure = market?.structure
  if (!structure?.bars) return []
  const { bars, highs, lows, direction, persistence } = structure
  const last = closed.length - 1
  const first = closed.length - bars
  if (!Number.isInteger(bars) || bars < 1 || bars > 60 || first < 0 ||
      (snapshot.trade && snapshot.source_candles && !snapshot.source_candles.includes(closed[first]))) {
    missing.push('H4 structure')
    return []
  }
  const summary = { group, id: 'structure', label: 'H4 structure', first, last, context: true,
    detail: 'Python checked for confirmed swing highs and lows in this window.', markers: [] }
  const points = swingDirectionPoints(structure, weighting)
  if (points !== null) summary.role = 'Scored'
  if (Object.hasOwn(directions, direction)) summary.note = directions[direction] + pointNote(points)
  if (market.version !== 'review_context_v2') return [summary]
  const rows = [summary]
  const at = new Map(closed.slice(first).map((bar, i) => [chartTime(bar.close_time), i + first]))
  const index = stamp => at.get(chartTime(stamp))
  function pivot(time, stamp, key, price) {
    const i = index(time)
    return i >= first + 2 && closed[i][key] === price && index(stamp) === i + 2 ? i : null
  }
  const confirmations = []
  for (const [key, points] of [['high', highs], ['low', lows]]) {
    for (const point of points) {
      const i = pivot(point.candle_close, point.confirmed_at, key, point.price)
      if (i === null || last - i - 2 !== point.confirmed_bars_ago) continue
      summary.markers.push(marker(closed[i], key === 'high', 'circle', '#568be0'))
      if (point === points.at(-1)) confirmations.push(i + 2)
    }
  }
  if (summary.markers.length) summary.detail = 'Blue dots mark saved swings. Each needed two more completed candles for confirmation.'
  if (points !== null) summary.detail = 'Python scored swing direction across this window. ' + summary.detail

  if (persistence && confirmations.length === 2 && summary.markers.length === 4) {
    const confirmed = Math.max(...confirmations)
    const age = last - confirmed
    const contribution = persistencePoints(structure, weighting)
    rows.push({ group, id: 'persistence', label: 'Persistence timing', first: Math.max(first, last - 5), last,
      context: true, role: contribution === null ? 'Context' : 'Scored',
      note: persistence.strength + pointNote(contribution),
      markers: age < 6 ? [marker(closed[confirmed], true, 'square', '#a274df')] : [],
      detail: 'The latest swing pair was confirmed ' + ageLabel(age) + '. ' +
        (age < 6 ? 'The square marks that confirmation inside the six-close window.'
          : 'That falls outside the six-close window.') +
        ' Sequence strength comes from the wider H4 structure.' })
  }

  for (const event of structure.breaks) {
    const up = event.direction === 'up'
    const swing = pivot(event.swing_close, event.confirmed_at, up ? 'high' : 'low', event.level)
    const end = index(event.break_close)
    if (swing === null || closed[end]?.close !== event.close || last - end !== event.bars_ago) {
      missing.push(breakName(event))
      continue
    }
    const broken = marker(closed[end], up, 'square', '#a274df')
    if (event === structure.breaks.at(-1)) {
      summary.markers.push(broken)
      summary.detail += ' The square marks the latest break (' + breakName(event) + ').'
    }
    rows.push({ group, id: 'break-' + end, label: breakName(event) + ' · ' + ageLabel(event.bars_ago), context: true,
      first: swing - 2, last: end,
      markers: [marker(closed[swing], up, 'circle', '#568be0'),
        marker(closed[swing + 2], !up, 'circle', '#13a595'), broken],
      detail: (event.kind === 'bos' ? 'Break of structure' : 'Change of character') +
        '. The blue dot marks the swing at ' + event.level.toFixed(5) +
        ', the teal dot its confirmation and the square the break close at ' + event.close.toFixed(5) + '.' })
  }
  summary.markers.sort((a, b) => a.time - b.time)
  return rows
}
