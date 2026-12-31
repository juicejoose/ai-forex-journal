import { localInputTime } from './setupDrawing.js'
import { CONTEXT_CANDLES } from './chartContext.js'
import { savedReviewFacts } from './reviewDetails.js'

export function validFullSetupScore(data, snapshot) {
  const session = snapshot.rule_evaluation?.candles
  const rows = data?.candles
  if (data?.summary?.method !== 'full_setup_average' || data.history_count !== CONTEXT_CANDLES ||
      !session?.length || !Array.isArray(rows) || rows.length !== CONTEXT_CANDLES + session.length ||
      rows.length !== data.summary.candle_count || rows.at(-1)?.close_time !== snapshot.data_through) return false
  return rows.every((row, index) => {
    const open = Date.parse(row?.open_time), close = Date.parse(row?.close_time)
    const captured = session[index - CONTEXT_CANDLES]
    return close - open === 14400000 && close <= Date.parse(snapshot.cutoff_at) &&
      (!index || open >= Date.parse(rows[index-1].close_time)) &&
      (!captured || ['open_time', 'close_time', 'bullish_points', 'bearish_points', 'net_score', 'direction']
        .every(key => row[key] === captured[key]))
  })
}

const validPrice = value => /^\d+(\.\d{1,5})?$/.test(value) && Number(value) > 0 && Number(value) <= 100

// The preview or saved setup owns the reference. Chart candles can extend beyond the cutoff.
export function setupEntryReference(snapshot) {
  const ref = snapshot?.reference_price
  if (!ref || !Number.isFinite(ref.value) || !(Date.parse(ref.time) <= Date.parse(snapshot.cutoff_at))) return null
  const quote = ref.basis === 'quote_midpoint'
  if (quote ? snapshot.mode !== 'live' : ref.basis !== 'last_completed_close') return null
  const price = ref.value.toFixed(5)
  return validPrice(price) ? {price, time:ref.time, quote} : null
}

export function copyReferenceEntry(tradePlan, reference) {
  return {assessmentMode:'planned_trade', tradePlan:{...tradePlan, entryPrice:reference.price, copiedAt:reference.time}}
}

export function clearCopiedEntry(tradePlan) {
  // Don't carry a copied live price into a different historical window.
  if (!tradePlan.copiedAt) return tradePlan
  return {...tradePlan, entryPrice:'', copiedAt:null}
}

export function tradePlanRequest(plan, direction) {
  const entry = (plan?.entryPrice ?? '').trim()
  const stop = (plan?.stopLoss ?? '').trim()
  const target = (plan?.takeProfit ?? '').trim()
  if (![entry, stop, target].some(Boolean)) return null
  if (![entry, stop, target].every(Boolean)) throw new Error('Enter entry, stop loss, and take profit together, or choose Market setup.')
  if (![entry, stop, target].every(validPrice)) throw new Error('Trade-plan prices must be positive, no more than 100, and have up to five decimal places.')
  const ordered = direction === 'long' ? Number(stop) < Number(entry) && Number(entry) < Number(target)
    : direction === 'short' && Number(target) < Number(entry) && Number(entry) < Number(stop)
  if (!ordered) throw new Error(direction === 'long'
    ? 'For a long plan, stop loss must be below entry and take profit above entry.'
    : 'For a short plan, take profit must be below entry and stop loss above entry.')
  return { entry_price: entry, stop_loss: stop, take_profit: target }
}

export function previewRequest(form, requestId) {
  let asOf = null
  if (form.mode === 'historical') {
    const date = new Date(form.asOf)
    if (!form.asOf || !Number.isFinite(date.getTime()) || date.getTime() > Date.now()) {
      throw new Error('Choose a valid past cutoff in your device’s timezone.')
    }
    asOf = date.toISOString()
  }
  return { request_id: requestId, mode: form.mode, as_of: asOf, include_quote: form.mode === 'live' && form.includeQuote }
}

export function setupRequest(form, requestId, preview = null) {
  const selection = previewRequest(form, requestId)
  const asOf = selection.as_of
  if (preview && ['mode', 'as_of', 'include_quote'].some(key => (key === 'as_of' ? (selection[key] ? Date.parse(selection[key]) : null) !== (preview.selection[key] ? Date.parse(preview.selection[key]) : null) : selection[key] !== preview.selection[key]))) {
    throw new Error('Reload the chart after changing the time settings.')
  }
  const cutoff = preview?.snapshot.cutoff_at ?? asOf
  return { ...setupEditRequest(form, requestId, cutoff), ...selection, ...(preview ? { preview_id: preview.id } : {}) }
}

export function savedZoneForm(zone, key) {
  return {
    key, saved: true, label: zone.label, kind: zone.kind, timeframe: zone.timeframe ?? 'H4',
    ...(zone.critical ? { critical: true } : {}),
    lower: String(zone.lower), upper: String(zone.upper), observedAt: zone.observed_at,
    originalOrigin: zone.origin_at, originAt: zone.origin_at ? localInputTime(zone.origin_at) : '',
  }
}

export function setupEditForm(snapshot) {
  const { entry } = snapshot
  const plan = entry.trade_plan ?? snapshot.trade_plan
  return {
    assessmentMode: plan ? 'planned_trade' : 'market_setup',
    title: entry.title ?? '', direction: entry.direction, observations: entry.observations ?? '',
    tradePlan: { entryPrice: plan?.entry_price ?? '', stopLoss: plan?.stop_loss ?? '', takeProfit: plan?.take_profit ?? '' },
    zones: (entry.zones ?? snapshot.zones ?? []).map((zone, index) => savedZoneForm(zone, `saved-${index}`)),
  }
}

export function setupZoneOrigin(zone) {
  // Keep exact seconds and the original offset during a repeated DST hour.
  return zone.originalOrigin && zone.originAt === localInputTime(zone.originalOrigin) ? zone.originalOrigin : zone.originAt
}

export function setupZoneCutoff(snapshot, mode, asOf) {
  // Trade sources need a timezone even while the historical preview is loading.
  if (snapshot?.cutoff_at) return snapshot.cutoff_at
  if (mode !== 'historical' || !Number.isFinite(Date.parse(asOf))) return null
  return new Date(asOf).toISOString()
}

export function setupChartZones(zones, cutoffAt) {
  // A user can change the historical cutoff after copying a level.
  const cutoff = Date.parse(cutoffAt)
  return zones.filter(zone => !zone.copiedFromCutoff || Date.parse(zone.copiedFromCutoff) <= cutoff)
    .map(zone => ({ ...zone, originAt: setupZoneOrigin(zone) }))
}

export function setupEditRequest(form, requestId, cutoffAt) {
  const cutoff = cutoffAt ? Date.parse(cutoffAt) : Date.now()
  const labels = new Set()
  const zones = form.zones.map(zone => {
    if (zone.copiedFromCutoff && !(Date.parse(zone.copiedFromCutoff) <= cutoff)) {
      throw new Error(`“${zone.label}” was copied from a later setup or trade. Remove the zone or choose a later cutoff.`)
    }
    if (zone.observedAt && !(Date.parse(zone.observedAt) <= cutoff)) {
      throw new Error('Each zone observation must be at or before the evaluation cutoff.')
    }
    const label = zone.label.trim()
    const lower = zone.lower.trim(), upper = zone.upper.trim()
    if (!label || labels.has(label.toLowerCase())) throw new Error('Give each zone a distinct name.')
    if (!validPrice(lower) || !validPrice(upper) || Number(lower) > Number(upper)) {
      throw new Error('Enter positive zone prices with up to five decimal places. Lower must not exceed upper.')
    }
    labels.add(label.toLowerCase())
    let origin = null
    if (zone.originAt) {
      const value = setupZoneOrigin(zone)
      const date = new Date(value)
      if (!Number.isFinite(cutoff) || !Number.isFinite(date.getTime()) || date.getTime() > cutoff) {
        throw new Error('Each zone origin must be a valid time at or before the evaluation cutoff.')
      }
      origin = value === zone.originalOrigin ? value : date.toISOString()
    }
    return { label, kind: zone.kind, lower, upper, timeframe: zone.timeframe,
      ...(zone.critical ? { critical: true } : {}),
      ...(zone.observedAt ? { observed_at: zone.observedAt } : {}), ...(origin ? { origin_at: origin } : {}) }
  })
  const plan = form.assessmentMode === 'market_setup' ? null : tradePlanRequest(form.tradePlan, form.direction)
  if (form.assessmentMode === 'planned_trade' && !plan) {
    throw new Error('Enter the planned entry, stop loss and take profit, or choose Market setup.')
  }
  return { request_id: requestId, title: form.title.trim(), direction: form.direction,
    observations: form.observations.trim(), zones,
    ...(plan ? { trade_plan: plan } : {}) }
}

export function referencedItems(ids, items) {
  const wanted = new Set(ids ?? [])
  return (items ?? []).filter(item => wanted.has(item.id))
}

// The selected assessment owns its score windows, even if the chart range has since changed.
export function savedAssessmentEvidence(attempt, snapshot) {
  const { result, score_context: scores } = attempt
  const { catalog, prior_session_context: priorSession } = snapshot
  const facts = savedReviewFacts(attempt, snapshot)
  return {
    windows: scores ? [
      ['Full setup', scores.full], ['Custom range', scores.custom],
      [priorSession ? 'Prior session' : 'Session', scores.session], ['Latest H4', scores.latest],
    ] : [],
    supporting: referencedItems(result.supporting_facts, facts),
    conflicting: referencedItems(result.conflicting_facts, facts),
    context: referencedItems(result.context_facts, facts),
    watch: referencedItems(result.watch_conditions, catalog.conditions),
    invalidations: referencedItems(result.invalidation_conditions, catalog.conditions),
  }
}

export function setupTime(value) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleString([], {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
    timeZoneName: 'short',
  }) : 'Unavailable'
}

// Keep the nearest remaining page when its last saved setup is deleted.
export function setupPageOffset(offset, total, pageSize = 10) {
  return Math.min(offset, Math.max(0, Math.ceil(total / pageSize) - 1) * pageSize)
}
