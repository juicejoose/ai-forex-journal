import { statistics } from './performance.js'
import { signedPoints } from './assessmentWeighting.js'

export const alignments = ['Aligned', 'Opposed', 'Neutral']

const paceLabels = {
  accelerating: 'Accelerating', steady: 'Steady', slowing: 'Slowing', new_move: 'New move',
  transition: 'Zero touch or cross', not_directional: 'No direction',
}
const eventLabels = {
  retest_held: 'Retest held', rejection: 'Rejection', breakout: 'Breakout',
  opposed: 'Opposing matches', no_match: 'No pattern',
}

export function factorNames(items, weighted) {
  const versions = items.map(item => item.row.strategy_version)
  const rsi = versions.every(v => v >= 6) ? 'RSI-based MA'
    : versions.every(v => v >= 1 && v < 6) ? 'RSI14' : 'RSI (version dependent)'
  return {
    two_closes_ema: 'Two closes vs EMA20', ema_sma: 'EMA20 vs SMA190', rsi_extreme: rsi,
    momentum: 'Momentum', net: 'Four-factor net',
    ...(weighted && { structure: 'Market structure', zones: 'Zone pattern', daily: 'Daily direction', weekly: 'Weekly direction' }),
  }
}

function detail(key, factors) {
  if (key === 'momentum') return Object.hasOwn(paceLabels, factors.pace) ? paceLabels[factors.pace] : 'Pace unavailable'
  if (key === 'zones') return Object.hasOwn(eventLabels, factors.event) ? eventLabels[factors.event] : 'Pattern unavailable'
  if (['net', 'ema_sma', 'rsi_extreme'].includes(key)) return Math.abs(factors[key])
  return null
}

export function reading(key, factors) {
  const value = factors?.[key]
  if (!Number.isFinite(value)) return 'Unavailable'
  const label = value > 0 ? 'Aligned' : value < 0 ? 'Opposed' : 'Neutral'
  const extra = detail(key, factors)
  return [label, signedPoints(value) + ' pt', typeof extra === 'string' && extra].filter(Boolean).join(' · ')
}

// Both factor points and checkpoint pips already use the proposed side. Never
// reverse a short twice, or reverse the result to reward an opposing signal.
function cells(items, key) {
  const bins = [[], [], []]
  for (const item of items) {
    const value = item.row.factors[key]
    bins[value > 0 ? 0 : value < 0 ? 1 : 2].push(item)
  }
  return bins.map((matches, i) => ({ label: alignments[i], matches, ...statistics(matches) }))
}

export function factorGroups(items, weighted) {
  // Start with the same deduplicated checkpoint as the overview. A missing
  // observation can exclude a review from one row without affecting others.
  const completed = items.filter(item => item.status === 'complete')
  return Object.entries(factorNames(items, weighted)).map(([key, label]) => {
    const known = completed.filter(item => Number.isFinite(item.row.factors?.[key]))
    const parts = new Map()
    for (const item of known) {
      const part = detail(key, item.row.factors)
      if (part === null) continue
      if (!parts.has(part)) parts.set(part, [])
      parts.get(part).push(item)
    }
    const children = [...parts].sort(([a], [b]) => typeof a === 'number' ? b - a : a.localeCompare(b))
      .map(([part, matches]) => ({
        key: key + '/' + part, label: typeof part === 'number' ? part + (part === 1 ? ' point' : ' points') : part,
        cells: cells(matches, key),
      }))
    return { key, label, cells: cells(known, key), missing: completed.length - known.length, children }
  })
}
