import { guideTable } from './assessmentInputs.js'
import { decisionModel, strategyMethod } from './reviewDecision.js'

// Match destinations within the current assessment only. Older reviews can
// have the method description without a corresponding saved detail page.
const destinations = {
  'Four factors': 'factors', 'Weighted periods': 'scoring', 'Entry baseline': 'factors',
  'Trade alignment': 'factors', 'Score windows': 'range', 'H4 structure': 'structure',
  'Structure details': 'structure', 'Swing context': 'structure', 'Daily & weekly': 'higher',
  'Break of structure': 'structure', 'Change of character': 'structure',
  'Zone reactions': 'reactions', 'Zone history': 'zones', 'Price action': 'zones',
  'Consolidation check': 'volatility', Volatility: 'volatility', 'Forming H4 candle': 'forming',
  'Scheduled events': 'calendar', 'Official releases': 'releases',
  'Setup notes': 'context', 'Setup notes & plan': 'context',
  'Initial levels': 'context', 'Trade plan': 'context', 'Reference price': 'context',
  'Counterargument & blind spots': 'challenge',
}

const definitions = {
  'Primary signal': 'Core strategy or trend evidence, including the history used to check consistency.',
  'Supporting evidence': 'A second reading that can agree or conflict with the main signal.',
  Confirmation: 'A completed candle met a price action rule. It can favor either direction.',
  Warning: 'A change that challenges the prevailing trend and needs further confirmation.',
  'Market condition': 'Describes the trading environment, such as a narrow range.',
  'Risk context': 'Shows uncertainty or movement size, such as volatility.',
  'Timing risk': 'When a scheduled event falls relative to the review. Published results are considered separately.',
  Provisional: 'A partial candle that can still change before closing.',
  'Premise evaluation': 'Your reasoning or observations checked against the saved evidence.',
  'Trade quality': 'How the plan or initial levels relate to the setup.',
  Reference: 'A comparison point, such as entry price or an earlier zone visit.',
  Limitations: 'An alternative explanation, missing evidence or an assumption to question.',
}

function methodFor(review, snapshot, assessment, overall, decision) {
  if (assessment === 'market') return {
    title: 'Independent market perspective', source: 'AI interpretation',
    text: 'The AI checks the idea against the saved readings and looks for counterarguments and missing confirmation. This assessment has no separate points or fixed weights.',
  }
  if (assessment === 'strategy') {
    const method = strategyMethod(review, snapshot)
    return {
      title: snapshot.trade ? 'Trade assessment' : 'Setup assessment', source: method.source,
      text: snapshot.trade
        ? [method.rule, method.detail].filter(Boolean).join(' ')
        : 'Python calculates the four factors. The AI compares the saved scores and any zone reactions with your direction to choose a label. Overlapping scores are never added together.',
    }
  }
  if (decision.kind !== 'weighted') return {
    title: 'Overall assessment', source: decision.kind === 'qualitative' ? 'AI interpretation' : decision.title,
    text: decision.text,
  }
  return {
    title: 'Overall assessment', source: 'Python scoring', weights: decision.groups,
    text: overall.weighting.overrides
      ? 'Python calculates the score and applies any override to the verdict. The AI explains the result and can give a separate opinion.'
      : 'Python combines the four groups below to set the verdict. The AI explains the result. This review has no saved override check.',
  }
}

// Effects describe the same saved Overall calculation on all three tabs.
// A topic's interpretation role and the AI's citations cannot establish them.
const scoringInputs = {
  'Four factors': ['latest', 'earlier_trade', 'earlier_custom', 'before_custom'],
  'H4 structure': ['structure'], 'Swing context': ['persistence'], 'Structure details': ['persistence'],
  'Daily & weekly': ['daily', 'weekly'], 'Zone reactions': ['zones'], 'Price action': ['zones'],
}

function overallImpact(row, weighting) {
  const { topic } = row
  const keys = scoringInputs[topic === 'Weighted periods' ? 'Four factors' : topic]
  const impact = []
  let description = row.description
  if (keys) {
    // A measured zero counts. Empty periods have no allocation, missing data does.
    const parts = weighting.components.filter(part => keys.includes(part.key) && part.weight > 0)
    const available = parts.filter(part => Number.isFinite(part.points))
    impact.push(!available.length ? 'missing' : available.length < parts.length ? 'partial' : 'score')
  }
  if (topic === 'Swing context' || topic === 'Structure details') {
    description = 'Only recent swing persistence can add up to 5 points within H4 structure. Breaks and consolidation earn no separate points.'
  }
  if (topic === 'Price action') {
    description = 'Only qualifying reactions at the latest H4 close affect points. Earlier visits and proximity help explain the price action.'
  }
  if (topic === 'Score history') {
    description += ' The original H4 nets count under Four factors. The summaries add no points.'
  }
  if (weighting.overrides) {
    if (topic === 'Four factors') {
      impact.push('override')
      description += ' Override rules check the individual nets of up to three recent H4 closes.'
    }
    if (topic === 'Change of character' || topic === 'Structure details') {
      impact.push('override')
      description += ' The rule requires an opposing change of character in the last two closes and an opposing latest H4 net.'
    }
    if (topic === 'Critical zones') impact.push('override')
  }
  return { ...row, description, impact: impact.length ? impact : ['ai'] }
}

export function reviewInputGuide(review, snapshot, assessment, overall, groups = []) {
  const decision = decisionModel(review, snapshot, overall)
  const method = methodFor(review, snapshot, assessment, overall, decision)
  const weighting = decision.kind === 'weighted' ? overall.weighting : null
  const { rows, legend } = guideTable(review, snapshot, assessment)
  // Critical bounds are checked separately from ordinary zone history and
  // from the latest reaction that can contribute up to 15 points.
  if (weighting?.overrides?.critical_zones?.length) {
    const edge = weighting.side === 'long' ? 'below critical support' : 'above critical resistance'
    rows.push({ topic: 'Critical zones', role: 'Context',
      description: 'An H4 close ' + edge + ' can cap the verdict at Mixed evidence until a close reclaims the zone.' })
    if (!legend.some(([role]) => role === 'Context')) legend.push(['Context', 'Checks that qualify the directional reading.'])
  }
  const pages = new Map(groups.flatMap(group => group.type === assessment
    ? group.items.map(page => [page.sourceId ?? page.id, page]) : []))
  const links = {
    ...destinations, 'Score history': snapshot.trade ? 'changes' : 'range',
    'Trade premise': pages.has('premise') ? 'premise' : 'context',
    'Critical zones': pages.has('scoring') ? 'scoring' : 'zones',
  }
  const classes = new Set()
  const sections = []
  for (const [role, meaning] of legend) {
    const items = []
    for (const row of rows) {
      if (row.role !== role || (row.topic === 'Weighted periods' && !method.weights)) continue
      const item = weighting ? overallImpact(row, weighting) : row
      items.push({ ...item, page: pages.get(links[row.topic]) })
      if (row.category) classes.add(row.category)
      for (const factor of row.factors ?? []) {
        if (factor.evidence?.category) classes.add(factor.evidence.category)
      }
    }
    if (items.length) sections.push({ role, meaning, items })
  }
  const impactNotice = weighting || assessment === 'overall' ? null
    : decision.kind === 'unavailable' ? 'Overall impact is hidden because the saved assessment could not be verified.'
      : 'This review has no weighted Overall score or override checks.'
  return { method, sections, glossary: [...classes].map(name => [name, definitions[name]]),
    showImpact: Boolean(weighting), hasOverrides: Boolean(weighting?.overrides), impactNotice }
}
