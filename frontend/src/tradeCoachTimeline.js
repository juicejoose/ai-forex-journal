import { chartTime } from './marketChartData.js'

// A candle occupies [index - 0.5, index + 0.5]. Never interpolate over a market closure.
export function entryPosition(candles, entered) {
  for (const [index, row] of candles.entries()) {
    const open = chartTime(row.open_time)
    const end = chartTime(row.close_time)
    if (open <= entered && entered <= end && end > open) {
      return index - 0.5 + (entered - open) / (end - open)
    }
  }
  return null
}

function matches(row, price) {
  return price && chartTime(row?.open_time) === chartTime(price.open_time) &&
    chartTime(row?.close_time) === chartTime(price.close_time)
}

function windowOf(rows) {
  return { start: rows[0].open_time, end: rows.at(-1).close_time, candle_count: rows.length, complete: true }
}

export function addTradeWindows(snapshot, closed, add, missing) {
  const entered = chartTime(snapshot.trade.entry_at)
  const entry = snapshot.entry_score
  const baseline = entry?.candle
  const held = closed.filter(row => chartTime(row.close_time) > entered)
  const full = snapshot.full_trade
  const recent = snapshot.recent_candles
  const latest = closed.at(-1)
  const stale = snapshot.covers_latest_close === false

  if (baseline && chartTime(baseline.close_time) !== null && chartTime(baseline.close_time) <= entered &&
      (!entry.data_through || chartTime(entry.data_through) === chartTime(baseline.close_time))) {
    add('entry', 'Entry score', windowOf([baseline]),
      'The entry score was reconstructed from the last available H4 close at or before your recorded entry.' +
      (entry.covers_latest_scheduled_close === false ? ' The scheduled close was missing.' : ''))
  } else {
    missing.push('Entry score')
  }

  if (!held.length) return
  // Match every saved score against its exact source candle. The first bar may straddle entry.
  const count = full?.summary?.candle_count
  const readoutCount = snapshot.catalog?.readout?.hold_closes
  if (count === held.length && (readoutCount == null || count === readoutCount) && full.candles?.length === count &&
      full.candles.every((row, i) => matches(row, held[i])) &&
      (!full.data_through || chartTime(full.data_through) === chartTime(snapshot.data_through))) {
    const overlap = chartTime(held[0].open_time) < entered
    add('hold', 'Trade to date', windowOf(held),
      (full.summary.complete === false ? 'The saved average was unavailable for this period.'
        : 'Python averaged all H4 scores for candles that closed after entry and by this review’s cutoff.') +
      (overlap ? ' The first candle opened before entry.' : ''), full.summary.complete === false)
  } else {
    missing.push('Trade to date')
  }

  // The prompt contains individual recent scores, not another average.
  if (Array.isArray(recent) && recent.length) {
    const tail = held.slice(-recent.length)
    if (recent.length <= 6 && recent.every((row, i) => matches(row, tail[i]))) {
      add('recent', 'Recent closes', windowOf(recent),
        'The coach received these individual in-trade scores to check for changes. They also contribute to the trade-to-date average.', true)
    } else {
      missing.push('Recent closes')
    }
  }

  if (matches(snapshot.latest, latest)) {
    const unavailable = stale || snapshot.latest_summary?.net_score === null
    add('latest', 'Latest H4', windowOf([latest]), unavailable
      ? 'This was the last available close. The coach could not confirm current alignment.'
      : 'Python checked this candle’s four factors against your trade direction and compared them with entry.', unavailable)
  } else {
    missing.push('Latest H4')
  }
}
