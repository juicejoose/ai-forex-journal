import { componentNames } from './assessmentWeighting.js'
import { chartTime } from './marketChartData.js'
import { matches } from './reviewScoreHistory.js'

const descriptions = {
  earlier_trade: 'Includes every in-trade close before the latest one.',
  before_custom: 'Covers the setup history before the saved custom origin.',
  earlier_custom: 'Starts at the saved custom origin and stops before the latest candle.',
  latest: 'Python scored the latest completed candle separately.',
}

// Match Python's saved partition to completed prices before trimming chart history.
// Indices, rather than elapsed hours, keep weekends and closures out of the count.
function matchesWindow(window, bars, first, count) {
  return first >= 0 && count > 0 && window?.candle_count === count &&
    chartTime(window.start) === chartTime(bars[first]?.open_time) &&
    chartTime(window.end) === chartTime(bars[first + count - 1]?.close_time)
}

function matchesCloses(scores, bars, start) {
  return Array.isArray(scores) && scores.length === bars.length - start &&
    scores.every((score, i) => score?.complete !== false && matches(score, bars[start + i]))
}

export function weightedWindows(group, snapshot, scores, closed) {
  const trade = snapshot.trade
  const entered = chartTime(trade?.entry_at)
  const scope = scores?.full ?? scores?.session
  const start = trade ? closed.findIndex(bar => chartTime(bar.close_time) > entered)
    : closed.length - scope?.candle_count
  if (!Number.isInteger(start) || start < 0 || start >= closed.length) return null
  const count = closed.length - start
  const lengths = new Map()
  if (trade) {
    const full = snapshot.full_trade
    const held = snapshot.catalog?.readout?.hold_closes
    if (entered === null || snapshot.covers_latest_close === false ||
        full?.summary?.candle_count !== count || !matchesCloses(full.candles, closed, start) ||
        (held != null && held !== count) || (snapshot.latest && !matches(snapshot.latest, closed.at(-1))) ||
        (full.data_through && chartTime(full.data_through) !== chartTime(snapshot.data_through))) return null
    lengths.set('earlier_trade', count - 1)
  } else {
    const custom = scores.custom?.candle_count
    if (!Number.isInteger(custom) || custom < 1 || custom > count ||
        !matchesWindow(scope, closed, start, count) ||
        (scores.latest && !matchesWindow(scores.latest, closed, closed.length - 1, 1)) ||
        !matchesWindow(scores.custom, closed, closed.length - custom, custom)) return null
    const saved = scores.full ? snapshot.full_setup_score?.candles : snapshot.rule_evaluation?.candles
    if (saved && !matchesCloses(saved, closed, start)) return null
    lengths.set('before_custom', count - custom)
    lengths.set('earlier_custom', custom - 1)
  }
  lengths.set('latest', 1)

  const periods = []
  const empty = []
  let first = start
  for (const [id, size] of lengths) {
    const part = group.parts.find(item => item.key === id)
    if (!part || part.candle_count !== size) return null
    if (!size) {
      if (part.weight !== 0 || part.points !== null || part.start != null || part.end != null) return null
      empty.push(componentNames[id])
      continue
    }
    if (!(part.weight > 0) || !matchesWindow(part, closed, first, size)) return null
    const last = first + size - 1
    const overlaps = trade && first === start && chartTime(closed[first].open_time) < entered
    const detail = part.points === null ? 'The saved scores for this period were incomplete.' : descriptions[id]
    periods.push({ id, first, last, part, label: componentNames[id],
      role: part.points === null ? 'Unavailable' : 'Scored',
      detail: detail + (overlaps ? ' The first candle opened before entry and closed during the trade.' : '') })
    first = last + 1
  }
  return {
    id: 'weighted', label: 'Four-factor windows', role: 'Scored', first: start, last: closed.length - 1,
    periods, empty, count, group,
    detail: 'Select a period below to isolate its candles. Positive points support your ' +
      (trade ?? snapshot.entry).direction + '. Negative points oppose it.',
  }
}
