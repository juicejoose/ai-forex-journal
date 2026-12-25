// The API owns the saved decisions, timing and price calculations. These functions
// slice the display sample without another provider request.
export const horizons = [3, 6, 12]
export const verdictOrder = ['strongly_supported', 'supported', 'mixed', 'neutral', 'contradicted', 'strongly_contradicted']
export const timingLabels = {
  forward: 'Forward', historical: 'Historical setup', revised: 'Edited setup or entry',
  already_exited: 'Assessed at or after exit', late: 'Assessed after the first candle opened',
}

export function validReport(value, source) {
  return value?.version === 1 && value.source === source && Number.isFinite(Date.parse(value.as_of)) &&
    value.skipped && Array.isArray(value.rows) && value.rows.every(row =>
      row?.review_id && row.group_id && ['long', 'short'].includes(row.side) &&
      Object.hasOwn(timingLabels, row.timing) && verdictOrder.includes(row.verdict) &&
      ['legacy','weighted'].includes(row.method) && Number.isFinite(row.reference?.value) &&
      Number.isFinite(Date.parse(row.assessed_at)) && Number.isFinite(Date.parse(row.cutoff_at)) &&
      row.checkpoints?.length === horizons.length && horizons.every((h, i) => {
        const point = row.checkpoints[i]
        if (point?.bars !== h) return false
        if (point.status !== 'complete') return ['pending', 'gap', 'unavailable'].includes(point.status)
        return [point.pips, point.favorable_pips, point.adverse_pips].every(Number.isFinite) &&
          point.favorable_pips >= Math.max(0, point.pips) && point.adverse_pips <= Math.min(0, point.pips)
      }))
}

export function samples(rows, { method, side, every, version = 'all' }) {
  const result = { forward: [], retrospective: [] }
  const seen = new Set()
  // The server orders by the time of the assessment, using its ID to break ties.
  for (const row of rows) {
    if (row.method !== method || (side !== 'both' && row.side !== side)) continue
    const cohort = row.timing === 'forward' ? 'forward' : 'retrospective'
    const key = cohort + '/' + row.group_id
    if (!every && seen.has(key)) continue
    seen.add(key)
    // A different strategy version cannot promote a later review into the first slot.
    if (version !== 'all' && String(row.strategy_version ?? 'unknown') !== version) continue
    result[cohort].push(row)
  }
  return result
}

export function statistics(items) {
  const n = items.length
  const mean = field => n ? items.reduce((sum, item) => sum + item.point[field], 0) / n : null
  const favorable = items.filter(item => item.point.pips > 0).length
  const adverse = items.filter(item => item.point.pips < 0).length
  return { n, favorable, adverse, flat: n - favorable - adverse, rate: n ? favorable / n : null,
    mean: mean('pips'), high: mean('favorable_pips'), low: mean('adverse_pips') }
}

export function comparison(row) {
  // Only an eligible baseline with an actual saved second opinion is paired.
  if (!row.advisory || !['strongly_supported', 'supported'].includes(row.baseline)) return null
  const python = row.verdict !== row.baseline
  const ai = row.advisory !== row.baseline
  return python ? (ai ? 'both' : 'python') : (ai ? 'ai' : 'neither')
}

export const pairNames = {
  neither: 'Both kept baseline', python: 'Only Python lowered', ai: 'Only AI would lower', both: 'Both favored lowering',
}

export function breakdown(rows, horizon, heldOnly, baseline = false) {
  const items = rows.map(row => {
    const point = row.checkpoints[horizons.indexOf(horizon)]
    const status = heldOnly && row.timing === 'revised' ? 'revised'
      : heldOnly && point.after_exit ? 'outside' : point.status
    return { row, point, status, group: baseline ? row.baseline : row.verdict, pair: comparison(row) }
  })
  const complete = items.filter(item => item.status === 'complete')
  const totals = statistics(complete)
  const counts = { pending: 0, gap: 0, unavailable: 0, outside: 0, revised: 0 }
  for (const item of items) if (item.status !== 'complete') counts[item.status]++
  const paired = complete.filter(item => item.pair)
  return { items, totals, counts, paired: paired.length,
    afterExit: complete.filter(item => item.point.after_exit).length,
    verdicts: verdictOrder.map(key => ({ key, ...statistics(complete.filter(item => item.group === key)) })),
    comparisons: Object.keys(pairNames).map(key => ({ key, ...statistics(paired.filter(item => item.pair === key)) })),
  }
}
