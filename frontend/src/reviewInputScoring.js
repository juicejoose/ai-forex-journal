import { componentNames, signedPoints } from './assessmentWeighting.js'
import { groupGuide } from './reviewDecision.js'
import { reviewInputGuide } from './reviewInputGuide.js'
import { marketAssessmentName } from './reviewDetails.js'

function scoreContributions(weighting, decision, trade) {
  const { components, score, coverage } = weighting
  const rows = [['Python baseline · ' + signedPoints(score) + '/100 · ' + decision.baseline, decision.band]]
  for (const group of decision.groups) {
    const { key, name, points, partial, parts } = group
    const amount = points === null ? 'Unavailable' : signedPoints(points) + ' pts' + (partial ? ' · Partial' : '')
    let detail = groupGuide[key]
    if (key === 'strategy') {
      detail = 'Up to ' + group.max + ' points. ' + (trade ? 'Only closes after entry count. The entry score is a reference.'
        : 'Each H4 close counts once across overlapping windows.') +
        ' The strategy already includes momentum. Streaks and summaries earn no extra points.'
    }
    if (key === 'zones') {
      if (parts[0]?.event === 'opposed') detail = 'Equally strong opposing reactions at the latest H4 close canceled out.'
      if (parts[0]?.event === 'no_match') detail = 'No reaction qualified at the latest completed H4 close. Earlier reactions add no points.'
    }
    rows.push([name + ' · ' + amount, detail])
  }
  const missing = components.filter(c => c.weight > 0 && c.points === null).map(c => componentNames[c.key])
  if (missing.length) rows.push(['Unavailable · ' + missing.join(', '),
    'Usable readings covered ' + coverage + '% of the score weight. Missing readings stay unavailable. Other inputs keep their original weights.'])
  const empty = components.filter(c => c.candle_count === 0).map(c => componentNames[c.key])
  if (empty.length) rows.push(['Empty periods · ' + empty.join(', '),
    'These periods contained no H4 closes. Python shared their weight among the remaining strategy periods.'])
  return { tag: coverage + '% coverage', rows }
}

function overallSection(section, overall, decision, trade) {
  const { role, items, meaning } = section
  if (decision.kind !== 'weighted') {
    // Preserve the original guide for qualitative, pending and unverifiable results.
    return { tag: 'No weighted score', rows: [['Role in the review', meaning], ['Inputs', items.map(item => item.topic).join(' · ')]] }
  }
  if (role === 'Scoring inputs') return scoreContributions(overall.weighting, decision, trade)
  if (role === 'Conditional overrides') {
    const { overrides } = overall.weighting
    if (!overrides) return { tag: 'No saved checks', rows: [] }
    const rows = items.map(({ topic, tips }) => [topic, tips.override.text, tips.override.detail])
    if (overall.advisory) rows.push(['AI second opinion',
      'The AI can flag concerns. Only Python can lower the official verdict. The point total stays unchanged.'])
    const count = decision.triggers.length
    return { tag: count + (count === 1 ? ' match' : ' matches'), rows }
  }
  return { tag: items.length ? 'No points' : 'No saved inputs', rows: items.map(item => [item.topic, item.tips.ai.text || item.description]) }
}

function strategySection(section, method, trade, hasOverall) {
  const { role, items } = section
  const has = topic => items.some(item => item.topic === topic)
  if (role === 'Strategy alignment' || role === 'Strategy evidence') {
    const rows = [['What earns points', 'Only the four indicator rules earn strategy points. Momentum is already included.']]
    if (!trade) rows.push(['Score windows', method.detail])
    if (hasOverall) rows.push(['Excluded here',
      'H4 swing structure, higher timeframes and release data belong to ' + marketAssessmentName + ' and Overall. Only Overall can consider a forming candle.'])
    return { tag: 'Four factors', rows }
  }
  if (role === 'Changes since entry') {
    const waiting = method.kind === 'pending'
    return { tag: waiting ? 'Entry only' : 'Comparison only', rows: [
      ['Entry baseline', waiting ? 'The entry score remains the reference until an H4 candle closes during the trade.'
        : 'The entry score stays fixed. A change from entry earns no additional points.'],
      ...(has('Score history') ? [['Trade to date', 'The average, streaks and factor changes show persistence. They cannot replace the latest required close.']] : []),
    ] }
  }
  if (role === 'Price action' && method.priceAction) {
    return { tag: 'Separate reading', rows: [[method.priceAction,
      'Python considers all qualifying reactions at the latest eligible close. Matches in both directions give a mixed reading. Zone reactions cannot change the four-factor net.']] }
  }
  if (role === 'Price action' || role === 'Zone confirmation') {
    const rows = []
    if (has('Zone reactions') || has('Price action')) rows.push(['Latest close',
      'A qualifying rejection, breakout or held retest can support or challenge the direction. It adds no indicator points.'])
    if (has('Zone history') || has('Price action')) rows.push(['Earlier visits',
      'Earlier reactions and proximity alone cannot confirm a new pattern.'])
    return { tag: rows.length ? 'No factor points' : 'No saved zones', rows }
  }
  return { tag: items.length ? 'No factor points' : 'No saved inputs', rows: items.map(item => [item.topic, item.usage.text]) }
}

function marketSection(section, independent) {
  const { role, items, meaning } = section
  const rows = []
  let tag = 'Unscored'
  if (role === 'Market direction') {
    tag = 'Trend check'
    rows.push(['Trend evidence', meaning + ' Agreement across timeframes can reflect the same underlying prices.'])
    if (items.some(item => ['Change of character', 'Break of structure', 'Structure details'].includes(item.topic))) {
      rows.push(['Swing breaks', 'A confirmed break describes one close. It cannot guarantee continuation or confirm a reversal on its own.'])
    }
  } else if (role === 'Market conditions') {
    tag = 'Risk context'
    for (const item of items) rows.push([item.topic, item.usage.text])
  } else if (role === 'Strategy & zones') {
    tag = 'Cross-check'
    rows.push(['Four factors', 'The AI compares the strategy with other market evidence. Several indicators can agree because they use the same prices.'])
    if (items.some(item => ['Zone reactions', 'Price action', 'Zone history'].includes(item.topic))) {
      rows.push(['Price action', 'A fresh zone reaction can corroborate or challenge the strategy. An earlier visit cannot confirm the current direction.'])
    }
  } else if (role === 'Premise & risks') {
    tag = 'Counterargument'
    rows.push(['Limits of the evidence', 'The AI tests the premise against contrary facts. A hypothetical risk or missing confirmation alone cannot establish opposition.'])
    for (const item of items) {
      if (item.topic === 'Initial levels' || item.topic === 'Trade plan') rows.push([item.topic, item.usage.text])
    }
    if (independent?.check_id) rows.push(['Future check · ' + independent.check_id,
      'The AI selected this condition to monitor. It supplies no confirmation at this cutoff.'])
  }
  return { tag, rows }
}

// Follow the guide's saved scope and order. The individual assessments never
// inherit points, exclusions or override matches from the Overall comparison.
export function inputScoring(review, snapshot, assessment, overall) {
  if (!review.result || (review.status && review.status !== 'completed')) {
    return { title: 'No completed assessment', detail: 'There is no saved verdict for this attempt.', sections: [] }
  }
  const combined = assessment === 'overall'
  const { sections, method, decision } = reviewInputGuide(review, snapshot, assessment, combined ? overall : null)
  const trade = Boolean(snapshot.trade)
  let title, detail
  if (combined) {
    title = decision.kind === 'weighted' ? 'Official verdict · ' + decision.official : decision.title
    detail = decision.kind === 'weighted' ? [...decision.triggers, decision.ruleText].join(' · ') : decision.text
  } else if (assessment === 'market') {
    title = method.title + ' · Unscored'
    detail = 'This perspective has no fixed weights. The forming candle and scheduled events are excluded. Published results can inform the risk assessment.'
  } else {
    title = method.source + ' · ' + (method.kind === 'missing' ? 'Insufficient evidence' : method.label)
    detail = method.rule
  }
  return { title, detail, sections: sections.map(section => {
    const content = combined ? overallSection(section, overall, decision, trade)
      : assessment === 'market' ? marketSection(section, review.result.independent_review)
        : strategySection(section, method, trade, review.result.overall_assessment)
    return { role: section.role, tone: section.tone, empty: section.empty, ...content }
  }) }
}
