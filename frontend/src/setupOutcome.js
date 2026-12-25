// Display only. Direction, schedule, extremes and pip calculations belong to Python.
export function outcomeForSetup(context, snapshot, hidden) {
  const value = context?.outcome
  if (hidden || value?.version !== 1 || value.cutoff_at !== snapshot.cutoff_at ||
      value.side !== snapshot.entry.direction || !value.reference || !Number.isFinite(value.reference_age_seconds) ||
      value.reference_age_seconds < 0 ||
      !['basis', 'value', 'time'].every(key => value.reference[key] === snapshot.reference_price[key]) ||
      !(Date.parse(value.first_open) >= Date.parse(value.cutoff_at)) ||
      !Array.isArray(value.closes) || value.closes.length > 12 ||
      !Array.isArray(value.checkpoints) || value.checkpoints.length !== 3) return null
  const rows = context.following.filter(row => row.complete && Date.parse(row.open_time) >= Date.parse(value.first_open))
  const validCloses = value.closes.every((close, i) => rows[i] && Number.isFinite(close?.pips) &&
    rows[i].close_time === close.close_time && rows[i].close === close.price)
  const validChecks = value.checkpoints.every((check, i) => {
    if (check?.bars !== [3, 6, 12][i] || !Number.isFinite(Date.parse(check.close_time))) return false
    const close = value.closes[check.bars - 1]
    if (!close) return check.status === (value.missing_close ? 'gap' : 'pending')
    return check.status === 'complete' && close.close_time === check.close_time &&
      Number.isFinite(check.favorable_pips) && Number.isFinite(check.adverse_pips) &&
      check.favorable_pips >= Math.max(0, close.pips) && check.adverse_pips <= Math.min(0, close.pips)
  })
  return validCloses && validChecks ? value : null
}

export function outcomeTiming(snapshot, attempt, firstOpen) {
  if (snapshot.mode === 'historical') return 'Historical reconstruction'
  if (snapshot.edited_at) return 'Edited after capture'
  if (Date.parse(snapshot.finalized_at) > Date.parse(firstOpen)) return 'Finalized after the window began'
  if (!attempt) return 'Live capture'
  const assessed = Date.parse(attempt.completed_at)
  if (!Number.isFinite(assessed)) return 'Assessment time unavailable'
  return assessed > Date.parse(firstOpen) ? 'Assessed after the window began' : 'Assessed before the first candle'
}

export function signedPips(pips) {
  if (!Number.isFinite(pips)) return '—'
  return (pips > 0 ? '+' : pips < 0 ? '−' : '') + Math.abs(pips).toFixed(2).replace(/(\.\d)0$/, '$1')
}

export function referenceAge(seconds) {
  if (!seconds) return ''
  if (seconds < 1) return 'less than 1s'
  if (seconds < 60) return Math.floor(seconds) + 's'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return [hours && hours + 'h', minutes && minutes + 'm'].filter(Boolean).join(' ')
}
