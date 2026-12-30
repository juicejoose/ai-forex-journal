// Display the server's saved math, never recompute a verdict from live scores.
export const componentNames = {
  latest: 'Latest H4', earlier_trade: 'Earlier in trade', earlier_custom: 'Earlier in custom range',
  before_custom: 'Before custom range', structure: 'Swing direction', persistence: 'Persistence',
  zones: 'Latest zone reaction', daily: 'Daily direction', weekly: 'Weekly direction',
}

export const signedPoints = n => Number.isFinite(n) ? (n > 0 ? '+' : '') + n : '—'

export function savedWeighting(review, snapshot) {
  const value = (snapshot.trade ? snapshot : review.score_context)?.weighting
  if (!value) return null
  const side = (snapshot.trade ?? snapshot.entry)?.direction
  const through = Date.parse(value.through)
  if (value.version !== 1 || value.side !== side || !['long', 'short'].includes(side) ||
      through !== Date.parse(snapshot.data_through) || !(through <= Date.parse(snapshot.cutoff_at)) ||
      value.verdict !== review.result?.overall_assessment?.verdict ||
      !Array.isArray(value.components) || ![4, 5].includes(value.max_points)) return null
  if (value.limitation) {
    return value.verdict === 'insufficient_evidence' && value.score === null && value.coverage === 0 &&
      !value.components.length ? value : null
  }
  const keys = Object.keys(componentNames).filter(key => snapshot.trade
    ? !['earlier_custom', 'before_custom'].includes(key) : key !== 'earlier_trade')
  const sum = field => value.components.reduce((total, c) => total + (c.points === null ? 0 : c[field]), 0)
  if (!Number.isFinite(value.score) || Math.abs(value.score) > 100 || value.verdict === 'insufficient_evidence' ||
      !Number.isFinite(value.coverage) || value.coverage < 0 || value.coverage > 100 ||
      value.components.length !== keys.length || !value.components.every((c, i) => {
        if (c?.key !== keys[i] || !Number.isFinite(c.weight) || c.weight < 0 ||
            (c.points !== null && (!Number.isFinite(c.points) || Math.abs(c.points) > c.weight))) return false
        if (!['latest', 'earlier_trade', 'earlier_custom', 'before_custom'].includes(c.key)) return true
        if (!Number.isInteger(c.candle_count) || c.candle_count < 0) return false
        if (c.key === 'latest' && (c.candle_count !== 1 || Date.parse(c.end) !== through || c.points === null)) return false
        if (!c.candle_count) return c.weight === 0 && c.points === null
        return Date.parse(c.start) < Date.parse(c.end) && Date.parse(c.end) <= through &&
          (c.points === null || Number.isFinite(c.net_score))
      }) || Math.abs(sum('points') - value.score) > 0.001 || Math.abs(sum('weight') - value.coverage) > 0.001) return null
  return value
}
