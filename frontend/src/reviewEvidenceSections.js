import { classificationTopics, savedClassification } from './evidenceClassification.js'
import { inputGroups } from './reviewInputData.js'
import { reviewInputGuide } from './reviewInputGuide.js'

const rules = {
  two_closes: 'Recent H4 scores', three_closes: 'Recent H4 scores',
  opposing_choch: 'Change of character', critical_zone: 'Critical zones',
}

const contextTopics = {
  structure: 'H4 structure', structure_detail: 'Structure details',
  daily: 'Daily & weekly', weekly: 'Daily & weekly', volatility: 'Volatility',
  news: 'Official releases', forming: 'Forming H4 candle',
  counterargument: 'Counterargument & blind spots', blind_spots: 'Counterargument & blind spots',
}

// Older reviews have no classification. Match only structured fields to the
// broader topics in their guide. Free text and fact numbers aren't reliable.
function legacyFact(row, snapshot) {
  const e = row.detail?.evidence ?? {}
  if (e.economic_calendar || e.scope === 'economic_calendar') return 'Scheduled events'
  if (e.zone || e.pattern_event) return 'Price action'
  if (['entry', 'full_trade', 'recent'].includes(e.scope) || row.role === 'change') {
    return e.scope !== 'entry' && snapshot.version === 'trade_coach_evidence_v8' ? 'Score history' : 'Trade alignment'
  }
  if (e.score_window || e.scope === 'summary') return 'Score windows'
  if (e.scope === 'latest' || e.scope === 'current_factor' || e.factor_id) return 'Four factors'
  if (e.reference || e.initial_levels || e.trade_plan) return snapshot.trade ? 'Trade premise' : 'Setup notes & plan'
}

// A shared request can contain records from other assessments. Only join IDs
// in their own namespace and only to topics in the current guide.
export function evidenceSections(rows, review, snapshot, assessment, overall) {
  if (!review.result || (review.status && review.status !== 'completed')) {
    return Object.entries(inputGroups).map(([key, role]) => ({
      role, tone: 'market', items: rows.filter(row => row.group === key),
    })).filter(section => section.items.length)
  }
  const guide = reviewInputGuide(review, snapshot, assessment, overall)
  const index = new Map()
  const sections = guide.sections.map(({ role, tone, empty, items }) => {
    const section = { role, tone, empty, items: [] }
    // The check record covers all rules. Only matches receive separate rule IDs.
    if (guide.grouped && role === 'Conditional overrides' && overall.weighting.overrides) {
      section.empty = overall.weighting.overrides.triggers.length
        ? 'Matched rule details are unavailable.' : 'No override rule triggered in this review.'
    }
    for (const item of items) index.set(item.topic, section)
    return section
  })
  const extra = { role: 'Additional evidence', tone: 'muted', extra: true, items: [] }
  const saved = savedClassification(review, snapshot)
  const topics = classificationTopics(Boolean(snapshot.trade))
  const facts = new Map(), contexts = new Map()
  for (const [key, group] of Object.entries(saved?.groups ?? {})) {
    for (const id of group.fact_ids ?? []) facts.set(id, topics[key])
    for (const id of group.context_ids ?? []) contexts.set(id, topics[key])
  }

  function topicFor(row) {
    switch (row.group) {
      case 'calculations': return row.topic
      case 'facts': return saved ? facts.get(row.id) : legacyFact(row, snapshot)
      case 'contexts':
      case 'related': return saved ? contexts.get(row.id) : contextTopics[row.id]
      case 'rules': return guide.grouped ? rules[row.id] : undefined
      case 'reports': return 'Official releases'
      case 'premise':
      case 'proximity': return 'Trade premise'
      case 'conditions':
        if (assessment === 'overall') return
        if (row.detail?.zone_id) return saved ? 'Zone history' : 'Price action'
        if (row.id === 'W_FACTORS') return 'Four factors'
        break
      case 'limitations': return 'Counterargument & blind spots'
    }
  }

  const context = guide.grouped && sections.find(s => s.role === 'Interpretive context')
  const scoredZones = guide.grouped && overall.weighting.components.find(c => c.key === 'zones')?.fact_ids
  for (const row of rows) {
    const e = row.detail?.evidence
    let topic = topicFor(row)
    // Momentum is nested under the four factors. The shared structure detail
    // record is a single citation even if it also describes breaks and range.
    if (topic === 'Momentum') topic = 'Four factors'
    // Missing levels are entry references, but never describe a candle score.
    if (snapshot.trade && row.group === 'facts' && topic === 'Entry baseline' && e?.initial_levels) {
      topic = index.has('Initial levels') ? 'Initial levels' : 'Trade premise'
    }
    // An incomplete swing pair has no directional AI role. Its unavailable
    // direction still belongs beside the reserved weight in the Overall guide.
    if (guide.grouped && row.group === 'contexts' && row.id === 'structure' && row.impact) topic = 'H4 structure'
    if (guide.grouped && topic === 'Structure details') topic = 'Swing context'
    let section = index.get(topic)
    if (row.group === 'calculations') {
      if (row.calc === 'weighting' || row.calc === 'checks') {
        if (!guide.grouped) {
          section = null
          topic = 'Overall only'
        } else if (row.calc === 'checks') topic = 'Override checks'
      } else if (guide.grouped && row.calc !== 'ruleset') {
        section = context
      } else if (row.calc === 'windows') {
        section ??= index.get('Score history') ?? index.get('Four factors')
      } else if (row.calc === 'price') {
        section ??= index.get('Zone reactions') ?? index.get('Zone history') ??
          sections.find(s => s.role === (assessment === 'market' ? 'Strategy & zones' : 'Price action'))
      } else if (row.calc === 'history' && snapshot.trade) {
        section ??= sections.find(s => s.role === (assessment === 'market' ? 'Strategy & zones' : 'Changes since entry'))
      }
    } else if (row.group === 'conditions' && row.detail?.zone_id) {
      section ??= assessment !== 'overall' && index.get('Zone reactions')
      topic = 'Future zone check'
    } else if (row.group === 'conditions' && section) {
      topic = 'Future factor check'
    } else if (row.group === 'limitations') {
      section = context || (assessment === 'market' && section)
      topic = null
    } else if (guide.grouped && row.group === 'facts') {
      // Overlapping summaries and weaker zone matches are context. Only the
      // reaction IDs selected by the saved Python calculation are scored.
      if (e?.score_window || e?.scope === 'summary') {
        section = context
        topic = 'Score windows'
      } else if (topic === 'Zone reactions' || topic === 'Price action') {
        const scored = Array.isArray(scoredZones) && scoredZones.includes(row.id)
        section = scored ? index.get('Zone reactions') : context
        topic = scored || e?.pattern_event ? 'Zone reactions' : 'Zone history'
      }
    }
    const destination = section || extra
    destination.items.push({ ...row, section: destination.role, topic: section || row.calc ? topic : undefined })
  }
  if (extra.items.length) sections.push(extra)
  return sections
}
