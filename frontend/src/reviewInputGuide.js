import { guideTable } from './assessmentInputs.js'
import { marketAssessmentName } from './reviewDetails.js'
import { decisionModel, strategyMethod } from './reviewDecision.js'
import { interpretationHelp, overrideHelp, scoreHelp } from './reviewImpactHelp.js'
import { individualGroups } from './individualInputGuide.js'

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
    title: marketAssessmentName, source: 'AI interpretation',
    text: 'The AI checks the idea against the saved readings and looks for counterarguments and missing confirmation. This assessment has no separate points or fixed weights.',
  }
  if (assessment === 'strategy') {
    const method = strategyMethod(review, snapshot)
    return {
      ...method, title: snapshot.trade ? 'Trade assessment' : 'Setup assessment',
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

// Overall follows the saved calculation. A missing AI classification for a
// component (e.g. no qualifying zone reaction) must not hide its zero or gap.
function overallGroups(rows, weighting, trade) {
  const saved = new Map(rows.map(row => [row.topic, row]))
  function input(topic, description, alias) {
    const row = saved.get(topic) ?? saved.get(alias)
    return { ...row, topic, description }
  }
  const scoring = [
    saved.get('Four factors') ?? input('Four factors', 'Python uses the saved four-factor net for each completed H4 candle.'),
    input('Weighted periods', trade
      ? 'The latest close and earlier closes after entry share the 55 four-factor points. The entry baseline is separate.'
      : 'The latest close, the rest of the custom range and earlier setup closes share the 55 four-factor points. Each close counts once.'),
    input('H4 structure', 'Confirmed swing highs and lows determine trend direction for up to 15 points. Mixed swings score zero.'),
    input('Swing context', 'Recent swing persistence can add or subtract up to 5 more points within the 20-point H4 structure allocation.', 'Structure details'),
    input('Zone reactions', 'Only the strongest qualifying rejection, breakout or held retest at the latest completed H4 close counts, up to 15 points.', 'Price action'),
    input('Daily & weekly', 'The last three completed closes on each timeframe determine direction. Daily contributes up to 7 points and weekly up to 3.'),
  ]
  const checks = []
  if (weighting.overrides) {
    checks.push(input('Recent H4 scores', trade
      ? 'Two or three consecutive four-factor scores against your trade can lower the verdict. Only closes after entry count.'
      : 'Two or three consecutive four-factor scores against your setup can lower the verdict. The check can reach before the custom range.'))
    checks.push(input('Change of character', 'A swing break against your direction in the last two H4 closes can lower the verdict if the latest four-factor net also opposes you.'))
    if (saved.has('Critical zones')) checks.push(saved.get('Critical zones'))
  }
  const used = new Set([...scoring, ...checks].map(row => row.topic))
  const remaining = rows.filter(row => !used.has(row.topic) && !scoringInputs[row.topic])
  return [
    { role: 'Scoring inputs', meaning: 'Python combines these readings into the −100 to +100 score.', items: scoring, tone: 'market' },
    { role: 'Conditional overrides', meaning: 'These checks can lower a favorable verdict without changing the score.', tone: 'caution',
      items: checks, empty: 'This review has no saved override checks.' },
    { role: 'Interpretive context', meaning: 'The AI can explain risks or conflicts here. These inputs add no points.',
      items: remaining.filter(row => row.role !== 'Timing'), empty: 'No additional context was saved for this review.' },
    { role: 'Event timing', meaning: 'Scheduled events flag timing risk without predicting direction.', tone: 'events',
      items: remaining.filter(row => row.role === 'Timing'), empty: 'No event schedule was saved for this review.' },
  ]
}

function overallImpact(row, weighting, trade, grouped) {
  const { topic } = row
  const keys = scoringInputs[topic === 'Weighted periods' ? 'Four factors' : topic]
  const tips = {}
  let description = row.description
  if (keys) {
    // A measured zero counts. Empty periods have no allocation, missing data does.
    const parts = weighting.components.filter(part => keys.includes(part.key) && part.weight > 0)
    const available = parts.filter(part => Number.isFinite(part.points))
    const effect = !available.length ? 'missing' : available.length < parts.length ? 'partial' : 'score'
    tips[effect] = scoreHelp(topic, parts, weighting, trade)
  }
  if (!grouped && (topic === 'Swing context' || topic === 'Structure details')) {
    description = 'Only recent swing persistence can add up to 5 points within H4 structure. Breaks and consolidation earn no separate points.'
  }
  if (topic === 'Price action') {
    description = 'Only qualifying reactions at the latest H4 close affect points. Earlier visits and proximity help explain the price action.'
  }
  if (topic === 'Score history') {
    description += ' The original H4 nets count under Four factors. The summaries add no points.'
  }
  const override = grouped ? row.role === 'Conditional overrides'
    : ['Four factors', 'Change of character', 'Structure details', 'Critical zones'].includes(topic)
  if (weighting.overrides && override) {
    tips.override = overrideHelp(topic, weighting)
    if (topic === 'Four factors') {
      description += ' Override rules check the individual nets of up to three recent H4 closes.'
    }
    if (!grouped && (topic === 'Change of character' || topic === 'Structure details')) {
      description += ' The rule requires an opposing change of character in the last two closes and an opposing latest H4 net.'
    }
  }
  if (!keys && !tips.override) tips.ai = interpretationHelp(topic, trade, row.category)
  return { ...row, description, impact: Object.keys(tips), tips }
}

export function reviewInputGuide(review, snapshot, assessment, overall, groups = [], compareOverall = false) {
  const decision = decisionModel(review, snapshot, overall)
  const method = methodFor(review, snapshot, assessment, overall, decision)
  const weighting = decision.kind === 'weighted' ? overall.weighting : null
  const grouped = assessment === 'overall' && Boolean(weighting)
  const individual = assessment !== 'overall'
  const canCompare = individual && Boolean(weighting)
  const showImpact = grouped || (canCompare && compareOverall)
  const trade = Boolean(snapshot.trade)
  const { rows, legend } = guideTable(review, snapshot, assessment)
  // Critical bounds are checked separately from ordinary zone history and
  // from the latest reaction that can contribute up to 15 points.
  if (showImpact && weighting.overrides?.critical_zones?.length) {
    const edge = weighting.side === 'long' ? 'below critical support' : 'above critical resistance'
    rows.push({ topic: 'Critical zones', role: 'Context',
      description: 'An H4 close ' + edge + ' can cap the verdict at Mixed evidence until a close reclaims the zone.' })
  }
  const pages = new Map(groups.flatMap(group => group.type === assessment
    ? group.items.map(page => [page.sourceId ?? page.id, page]) : []))
  const links = {
    ...destinations, 'Score history': snapshot.trade ? 'changes' : 'range',
    'Trade premise': pages.has('premise') ? 'premise' : 'context',
    'Critical zones': pages.has('scoring') ? 'scoring' : 'zones',
  }
  const classes = new Set()
  const sections = grouped ? overallGroups(rows, weighting, trade)
    : individual ? individualGroups(rows, assessment === 'market', trade, method)
    : legend.map(([role, meaning]) => ({ role, meaning,
      items: rows.filter(row => row.role === role && row.topic !== 'Weighted periods'),
    })).filter(section => section.items.length)
  for (const section of sections) {
    section.items = section.items.map(row => {
      const source = { ...row, role: section.role }
      const item = showImpact ? overallImpact(source, weighting, trade, grouped) : source
      const detail = pages.get(links[row.topic])
      const scoring = grouped && !item.tips.ai ? pages.get('scoring') : undefined
      const page = grouped && item.tips.override ? scoring ?? detail : detail ?? scoring
      if (row.category) classes.add(row.category)
      for (const factor of row.factors ?? []) {
        if (factor.evidence?.category) classes.add(factor.evidence.category)
      }
      return { ...item, page }
    })
  }
  const impactNotice = weighting || assessment === 'overall' ? null
    : decision.kind === 'unavailable' ? 'Overall impact is hidden because the saved assessment could not be verified.'
      : 'This review has no weighted Overall score or override checks.'
  return { method, sections, decision, grouped, glossary: [...classes].map(name => [name, definitions[name]]),
    individual, canCompare, showImpact, hasOverrides: Boolean(weighting?.overrides), impactNotice }
}
