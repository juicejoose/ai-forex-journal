import { inputReferences } from './reviewInputReferences.js'
import { calculationRows, matchingCalculations, savedWindows } from './reviewCalculations.js'
import { overrideNames, signedPoints } from './assessmentWeighting.js'
import { persistencePoints, swingDirectionPoints } from './structureWindows.js'
import { displayFact, marketAssessmentName, reviewStamp, savedReviewFacts } from './reviewDetails.js'
import { priceFactForDisplay } from './reviewPrices.js'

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
  const context = snapshot.trade ? snapshot : review.score_context
  const catalog = snapshot.catalog ?? {}
  return {
    ...catalog, facts: snapshot.trade ? catalog.facts ?? [] : savedReviewFacts(review, snapshot),
    ...(snapshot.trade ? { trade: snapshot.trade, rule_set: snapshot.rule_set } : {
      score_windows: savedWindows(context), strategy: snapshot.rule_evaluation?.rule_set,
      prior_session_context: snapshot.prior_session_context,
    }),
    premise_evidence: snapshot.premise_evidence,
    market_context: context?.market_context,
    evidence_classification: context?.evidence_classification,
    forming_candle: snapshot.forming_candle,
    weighting: context?.weighting,
  }
}

export function readInputArchive(body, review, snapshot) {
  if (body?.request === null) return { request: null, data: earlierEvidence(review, snapshot) }
  const request = body?.request
  const data = JSON.parse(request?.input)
  if (typeof request.instructions !== 'string' || !request.instructions ||
      request.model !== review.requested_model || !data || !Array.isArray(data.facts) ||
      !Array.isArray(data.conditions) || data.cutoff_at !== snapshot.cutoff_at ||
      data.data_through !== snapshot.data_through || Boolean(data.trade) !== Boolean(snapshot.trade) ||
      !matchingCalculations(data, review, snapshot)) {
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
  calculations: 'Calculations',
  facts: 'Facts', conditions: 'Conditions', premise: 'Premise evidence', proximity: 'Entry distance to saved zones',
  contexts: 'Supporting context',
  reports: 'Official reports', rules: 'Override rules', limitations: 'Limitations',
  related: 'References to ' + marketAssessmentName,
}

// Preserve the request and both citation IDs. Older reviews with just one
// structure record keep all their saved fields together.
function structureRecords(data, roles, references, weighting) {
  const market = data.market_context
  const structure = market?.structure
  if (!structure) return {}
  const classification = data.evidence_classification
  const ids = classification?.groups?.swing_detail?.context_ids
  const classified = classification?.version === 1 && Array.isArray(ids) && ids.includes('structure_detail')
  if (!roles.structure_detail && !references.contexts.has('structure_detail') && !classified) return {}
  const { persistence, break_count, breaks, range_check, ...direction } = structure
  const checks = { persistence, break_count, breaks, range_check }
  const records = { structure: { detail: direction }, structure_detail: { detail: checks } }
  if (Number.isFinite(weighting?.score) && Date.parse(market.through) === Date.parse(weighting.through)) {
    const score = (label, value) => label + (value === null ? ' unavailable' : ' ' + signedPoints(value) + ' pts')
    records.structure.impact = score('Direction', swingDirectionPoints(structure, weighting))
    records.structure_detail.impact = score('Persistence', persistencePoints(structure, weighting))
    records.structure_detail.overrides = weighting.overrides
  }
  return records
}

export function breakImpact(event, overrides) {
  if (event.kind === 'bos') return 'Break of structure · Context only'
  if (event.kind !== 'choch') return 'Swing break'
  const matched = overrides?.triggers.includes('opposing_choch') &&
    Date.parse(overrides.opposing_choch_at) === Date.parse(event.break_close)
  return 'Change of character · ' + (matched ? 'Override rule matched' : 'Context only')
}

export function inputRows(data, result, assessment, overall) {
  const references = inputReferences(result)
  const rows = result ? calculationRows(data, assessment, overall) : []
  function add(group, id, text, detail, role, source = group, extra) {
    const citations = references[source]?.get(id) ?? []
    const here = citations.some(c => c.assessment === assessment)
    rows.push({ group, id, text, detail, role, citations, here, ...extra })
  }
  for (const [group, entries] of [['facts', data.facts], ['conditions', data.conditions], ['premise', data.premise_evidence]]) {
    for (const item of entries ?? []) {
      const entry = group === 'facts' ? priceFactForDisplay(item, data.trade) : item
      const proximity = group === 'premise' && entry.kind === 'entry_zone_proximity'
      add(proximity ? 'proximity' : group, entry.id, displayFact(entry.text), entry, entry.role ?? entry.kind, group)
    }
  }
  const market = data.market_context
  const roles = data.overall_basis?.context_roles ?? {}
  const records = structureRecords(data, roles, references, assessment === 'overall' ? overall?.weighting : null)
  for (const [id, name] of Object.entries(contextNames)) {
    // Counterargument and blind spots are generated in the same review. The
    // request includes their permitted roles, never their future wording.
    const generated = id === 'counterargument' || id === 'blind_spots'
    if (generated) {
      if (references.contexts.has(id)) add('related', id, name, result?.independent_review?.[id], undefined, 'contexts')
      continue
    }
    const { detail = id === 'forming' ? data.forming_candle : market?.[id], ...extra } = records[id] ?? {}
    if (!Object.hasOwn(roles, id) && !references.contexts.has(id) && !detail) continue
    add('contexts', id, name, detail, roles[id], 'contexts', extra)
  }
  for (const report of market?.news?.reports ?? []) {
    add('reports', report.id, report.title, report, report.currency)
  }
  const rules = data.weighting?.overrides
  for (const id of rules?.triggers ?? []) add('rules', id, overrideNames[id] ?? id, rules)
  for (const text of data.limitations ?? []) add('limitations', null, displayFact(text), null, undefined, 'limitations', { terms: text })
  return rows.sort((a, b) => Number(b.here) - Number(a.here))
}

export function filterInputs(rows, query, group, scope) {
  const terms = query.trim().toLowerCase().replaceAll('_', ' ').split(/\s+/)
  return rows.filter(row => {
    if (group !== 'all' && group !== row.group) return false
    if (scope === 'here' && !row.here) return false
    if (scope === 'uncited' && row.citations.length) return false
    const { text: original, kind, through } = row.detail ?? {}
    const checks = row.group === 'contexts' && row.id === 'structure_detail' && row.detail
    const text = [row.id, row.text, original, row.role, row.impact, row.terms, kind, through, through && reviewStamp(through),
      checks?.persistence && 'swing persistence', checks?.range_check && 'consolidation check',
      checks?.breaks?.some(e => e.kind === 'bos') ? 'break of structure BOS' : '',
      checks?.breaks?.some(e => e.kind === 'choch') ? 'change of character CHoCH' : '',
      row.section, row.topic, inputGroups[row.group], ...row.citations.map(c => c.label)]
      .join(' ').toLowerCase().replaceAll('_', ' ')
    return terms.every(term => text.includes(term))
  })
}
