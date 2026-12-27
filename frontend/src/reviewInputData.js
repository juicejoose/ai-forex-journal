import { inputReferences } from './reviewInputReferences.js'
import { overrideNames } from './assessmentWeighting.js'
import { displayFact, reviewStamp } from './reviewDetails.js'

const views = [
  ['guide', 'Input guide'], ['evidence', 'Evidence'], ['scoring', 'Scoring & exclusions'],
  ['instructions', 'Instructions'], ['request', 'Full request'],
]

export function inputViews(completed, request, selected) {
  const available = views.filter(([id]) => id === 'evidence' ||
    (completed && (id === 'guide' || id === 'scoring' || request)))
  const view = available.some(([id]) => id === selected) ? selected : available[0][0]
  return { available, view }
}

export function inputPath(review) {
  const id = encodeURIComponent(review.id)
  if (review.trade_id) return '/trades/' + encodeURIComponent(review.trade_id) + '/coach-reviews/' + id + '/inputs'
  if (review.snapshot_id) return '/setup-snapshots/' + encodeURIComponent(review.snapshot_id) + '/evaluations/' + id + '/inputs'
  return null
}

// Use only the chosen assessment's saved records. Never synthesize an earlier
// prompt from today's rules, the current trade, chart data or a different range.
export function earlierEvidence(review, snapshot) {
  const context = review.score_context
  const catalog = snapshot.catalog ?? {}
  const base = (catalog.facts ?? []).map(fact => {
    const zoneId = fact.evidence?.zone?.id
    const zone = zoneId && context?.zone_reviews?.[zoneId]
    return zone ? { ...fact, evidence: { ...fact.evidence, zone } } : fact
  })
  return {
    ...catalog, facts: [...base, ...(context?.facts ?? [])],
    premise_evidence: snapshot.premise_evidence,
    market_context: snapshot.trade ? snapshot.market_context : context?.market_context,
    forming_candle: snapshot.forming_candle,
    weighting: snapshot.trade ? snapshot.weighting : context?.weighting,
  }
}

export function readInputArchive(body, review, snapshot) {
  if (body?.request === null) return { request: null, data: earlierEvidence(review, snapshot) }
  const request = body?.request
  const data = JSON.parse(request?.input)
  if (typeof request.instructions !== 'string' || !request.instructions ||
      request.model !== review.requested_model || !data || !Array.isArray(data.facts) ||
      !Array.isArray(data.conditions) || data.cutoff_at !== snapshot.cutoff_at ||
      data.data_through !== snapshot.data_through || Boolean(data.trade) !== Boolean(snapshot.trade)) {
    throw new Error('Assessment inputs do not match this review.')
  }
  return { request, data }
}

const contextNames = {
  structure: 'H4 swing direction', structure_detail: 'H4 structure details', daily: 'Daily closes',
  weekly: 'Weekly closes', volatility: 'H4 volatility', news: 'Official releases',
  forming: 'Forming H4 candle', counterargument: 'Counterargument', blind_spots: 'Blind spots',
}

export const inputGroups = {
  facts: 'Facts', conditions: 'Conditions', premise: 'Premise evidence', proximity: 'Entry distance to saved zones',
  contexts: 'Supporting context',
  reports: 'Official reports', rules: 'Override rules', limitations: 'Limitations',
  related: 'References to the independent response',
}

export function inputRows(data, result, assessment) {
  const references = inputReferences(result)
  const rows = []
  function add(group, id, text, detail, role, source = group) {
    const citations = references[source]?.get(id) ?? []
    const here = citations.some(c => c.assessment === assessment)
    rows.push({ group, id, text, detail, role, citations, here })
  }
  for (const [group, entries] of [['facts', data.facts], ['conditions', data.conditions], ['premise', data.premise_evidence]]) {
    for (const entry of entries ?? []) {
      const proximity = group === 'premise' && entry.kind === 'entry_zone_proximity'
      add(proximity ? 'proximity' : group, entry.id, displayFact(entry.text), entry, entry.role ?? entry.kind, group)
    }
  }
  const market = data.market_context
  const roles = data.overall_basis?.context_roles ?? {}
  for (const [id, name] of Object.entries(contextNames)) {
    // Counterargument and blind spots are generated in the same review. The
    // request includes their permitted roles, never their future wording.
    const generated = id === 'counterargument' || id === 'blind_spots'
    if (generated) {
      if (references.contexts.has(id)) add('related', id, name, result?.independent_review?.[id], undefined, 'contexts')
      continue
    }
    const detail = id === 'forming' ? data.forming_candle
      : id === 'structure_detail' ? market?.structure : market?.[id]
    if (!Object.hasOwn(roles, id) && !references.contexts.has(id) && !detail) continue
    if (id === 'structure_detail' && !roles[id] && !references.contexts.has(id)) continue
    add('contexts', id, name, detail, roles[id])
  }
  for (const report of market?.news?.reports ?? []) {
    add('reports', report.id, report.title, report, report.currency)
  }
  const rules = data.weighting?.overrides
  for (const id of rules?.triggers ?? []) add('rules', id, overrideNames[id] ?? id, rules)
  for (const text of data.limitations ?? []) add('limitations', null, text)
  return rows.sort((a, b) => Number(b.here) - Number(a.here))
}

export function filterInputs(rows, query, group, scope) {
  const terms = query.trim().toLowerCase().replaceAll('_', ' ').split(/\s+/)
  return rows.filter(row => {
    if (group !== 'all' && group !== row.group) return false
    if (scope === 'here' && !row.here) return false
    if (scope === 'uncited' && row.citations.length) return false
    const { text: original, kind, through } = row.detail ?? {}
    const text = [row.id, row.text, original, row.role, kind, through, through && reviewStamp(through),
      row.section, row.topic, inputGroups[row.group], ...row.citations.map(c => c.label)]
      .join(' ').toLowerCase().replaceAll('_', ' ')
    return terms.every(term => text.includes(term))
  })
}
