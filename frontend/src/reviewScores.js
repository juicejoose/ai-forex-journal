// Only the frozen review can supply overview scores. Live trade cards may be newer.
export function tradeReviewWindows(snapshot) {
  const { entry_score: entry, full_trade: hold, latest_summary: latest } = snapshot
  const closes = snapshot.catalog?.readout?.hold_closes ?? hold?.summary?.candle_count
  const windows = []
  if (entry?.summary) windows.push(['Entry', entry.summary])
  if (closes > 0) {
    if (hold?.summary) windows.push(['Trade to date', hold.summary])
    if (latest) windows.push([snapshot.covers_latest_close === false ? 'Last available H4' : 'Latest H4', latest])
  }
  return windows
}

// The midpoint is zero. Use the strategy maximum from this review, never a confidence percentage.
export function netScoreDisplay(score, maximum) {
  const net = score?.net_score
  if (score?.complete === false || score?.direction === 'insufficient_data' || !Number.isFinite(net)) return null
  const scaled = Number.isFinite(maximum) && maximum > 0 && Math.abs(net) <= maximum
  return { net, direction: score.direction, width: scaled ? Math.abs(net) * 50 / maximum : null }
}
