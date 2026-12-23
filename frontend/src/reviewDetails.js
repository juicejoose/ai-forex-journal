import { chartStamp, chartTime } from './marketChartData.js'

export function reviewStamp(value) {
  const time = chartTime(value)
  return time === null ? 'Not recorded' : chartStamp(time)
}

// Only format timestamps in generated facts, never in the trader's original notes.
export function displayFact(text) {
  if (typeof text !== 'string') return 'Evidence unavailable'
  return text.replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)\b/g,
    value => chartTime(value) === null ? value : reviewStamp(value))
}

export function reviewRecord(review, snapshot) {
  const completed = review.status === 'completed'
  const rules = snapshot.rule_set ?? snapshot.rule_evaluation?.rule_set
  const requested = review.requested_model
  const model = review.provider_model
  return {
    timing: [
      ['Last completed H4', snapshot.data_through],
      ['Evidence cutoff', snapshot.cutoff_at],
      [completed ? 'Assessed' : 'Requested', completed ? review.completed_at ?? review.updated_at : review.created_at],
    ],
    versions: [
      ...(model ? [['Model', model]] : []),
      ...(!model || (requested && requested !== model) ? [['Requested model', requested || 'Not recorded']] : []),
      ...(rules?.version != null ? [['Four factors', 'v' + rules.version +
        (rules.revision != null ? ' · Revision ' + rules.revision : '')]] : []),
      ['Prompt', review.prompt_version || 'Not recorded'],
    ],
  }
}

export function citedItems(ids, entries) {
  const byId = new Map(entries?.map(item => [item.id, item]))
  return (ids ?? []).map(id => byId.get(id) ?? { id, text: 'Evidence unavailable' })
}

export function filterEvidence(entries, query) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  return entries.filter(item => {
    const label = [item.id, item.text, displayFact(item.text), item.role, item.kind].join(' ').toLowerCase()
    return terms.every(term => label.includes(term))
  })
}

export function guideRows(rows, index) {
  if (index === null) return rows
  return rows.filter(([, , roles]) => roles[index] && roles[index] !== '—')
    .map(([topic, description, roles, ...extra]) => [topic, description, [roles[index]], ...extra])
}

const inputRoles = [
  ['Signal', 'Can directly support or challenge your chosen direction.'],
  ['Context', 'Can influence the verdict, but cannot establish direction on its own.'],
  ['Timing', 'Shows when a scheduled event is due without predicting price direction.'],
  ['—', 'This assessment does not use the input.'],
]

export function guideLegend(rows) {
  const visible = new Set(rows.flatMap(([, , roles]) => roles))
  return inputRoles.filter(([role]) => visible.has(role))
}

// Only show the distribution if the saved counts account for every close.
export function holdDistribution(hold) {
  if (!Number.isInteger(hold?.total) || hold.total <= 0) return []
  const categories = [
    ['supportive', 'Supported', 'positive'], ['opposing', 'Opposed', 'negative'],
    ['balanced', 'Balanced', 'market'], ['unavailable', 'Unavailable', 'muted'],
  ]
  const parts = categories.map(([key, label, tone]) => ({ key, label, tone, count: hold.counts?.[key] }))
  if (parts.some(p => !Number.isInteger(p.count) || p.count < 0) ||
      parts.reduce((sum, p) => sum + p.count, 0) !== hold.total) return []
  return parts.filter(p => p.count > 0).map(p => ({ ...p, percent: 100 * p.count / hold.total }))
}
