import { chartTime } from './marketChartData.js'

// Use the saved Python breakdown. The chart may include forming and later H4 candles.
export function factorData(review, snapshot) {
  if (!snapshot) return null
  const held = snapshot.catalog?.readout?.hold_closes ?? snapshot.full_trade?.summary?.candle_count
  const baseline = Boolean(snapshot.trade) && held === 0
  const row = snapshot.trade
    ? baseline ? snapshot.entry_score?.candle ?? snapshot.latest : snapshot.latest
    : snapshot.rule_evaluation?.candles?.at(-1)
  const close = chartTime(row?.close_time)
  if (close === null || row.complete === false || !Array.isArray(row.factors) || !row.factors.length) return null
  if (!baseline && snapshot.data_through && close !== chartTime(snapshot.data_through)) return null

  const limits = [snapshot.cutoff_at, snapshot.data_through]
  if (baseline) limits.push(snapshot.trade.entry_at)
  if (!snapshot.trade) limits.push(review?.score_context?.latest?.end)
  const bounds = limits.filter(time => time != null).map(chartTime)
  if (!bounds.length || bounds.some(time => time === null || close > time)) return null
  for (const factor of row.factors) {
    if (!factor?.name || !Array.isArray(factor.evidence ?? [])) return null
    for (const reading of factor.evidence ?? []) {
      const at = chartTime(reading?.close_time)
      if (at === null || at > close || reading.complete === false) return null
    }
  }

  const label = baseline ? 'Entry baseline'
    : snapshot.prior_session_context ? 'Last close of the prior session'
    : snapshot.covers_latest_close === false ? 'Last available H4 close' : 'Latest completed H4'
  return { row, label, baseline, rules: snapshot.rule_set ?? snapshot.rule_evaluation?.rule_set }
}

export function hasFactorData(review, snapshot) {
  return factorData(review, snapshot) !== null
}

export function factorBadge(factor) {
  const { outcome, bullish_points: bull, bearish_points: bear } = factor
  if (outcome === 'neutral') return 'Neutral · 0 pts'
  const points = outcome === 'bullish' ? bull : outcome === 'bearish' ? bear : null
  if (!Number.isFinite(points)) return 'Unavailable'
  return `${outcome === 'bullish' ? 'Bullish' : 'Bearish'} · ${points} ${points === 1 ? 'pt' : 'pts'}`
}
