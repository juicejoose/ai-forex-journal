import { componentNames, signedPoints } from './assessmentWeighting.js'
import { decisionModel, strategyMethod } from './reviewDecision.js'

// Describe only the verified decision supplied by the reader. References in the
// AI's response never stand in for Python's saved contribution or override.
export function inputScoringRows(review, snapshot, assessment, overall) {
  if (!review.result) return [['No completed assessment', 'There is no saved verdict for this attempt.']]
  if (assessment === 'market') {
    const check = review.result.independent_review?.check_id
    return [
      ['Independent interpretation · Unscored', 'The AI can challenge the trading idea using saved evidence. Its citations, counterargument and blind spots carry no separate points.'],
      ['Outside this assessment', 'The forming candle and scheduled event times cannot justify the independent perspective. Verified release results can help explain risk.'],
      ...(check ? [['Future check · ' + check, 'The AI selected this condition to monitor. It supplies no confirmation at this cutoff.']] : []),
    ]
  }
  if (assessment === 'strategy') {
    const method = strategyMethod(review, snapshot)
    const rows = [[method.source + ' · ' + method.label, method.rule]]
    if (method.priceAction) rows.push(['Price action · ' + method.priceAction,
      'Zone matches cannot change the four-factor net. The entry and trade-to-date scores provide context for any change in alignment.'])
    else if (method.detail) rows.push(['Score windows', method.detail])
    if (review.result.overall_assessment) {
      rows.push(['Outside the four-factor score', 'Your notes, plan, zone observations and event timing provide context. Only the four indicator rules earn strategy points.'])
      rows.push(['Separate assessments', 'H4 swing structure, higher timeframes and release data belong to the independent and Overall assessments. Only Overall can consider a forming candle.'])
    }
    return rows
  }

  const decision = decisionModel(review, snapshot, overall)
  if (decision.kind !== 'weighted') return [[decision.title, decision.text]]
  const { components, score, coverage } = overall.weighting
  const contributions = decision.groups.map(group => group.name + ' ' + signedPoints(group.points))
  const rows = [['Python baseline · ' + signedPoints(score) + '/100 · ' + decision.baseline, contributions.join(' · ')]]
  const missing = components.filter(c => c.weight > 0 && c.points === null).map(c => componentNames[c.key])
  if (missing.length) rows.push(['Unavailable · ' + missing.join(', '),
    'These readings lacked usable evidence. Coverage was ' + coverage + '%. Other inputs received no extra points for the missing data.'])
  const empty = components.filter(c => c.candle_count === 0).map(c => componentNames[c.key])
  if (empty.length) rows.push(['Empty periods · ' + empty.join(', '),
    'These periods contained no H4 closes. Python shared their weight among the remaining strategy periods.'])
  const zone = components.find(c => c.key === 'zones')
  if (zone?.points != null) rows.push(['Zone reactions · ' + signedPoints(zone.points) + ' pts',
    zone.event === 'opposed' ? 'Equally strong reactions at the latest close pointed in opposite directions and canceled out.'
      : zone.event === 'no_match' ? 'No reaction qualified at the latest completed H4 close. Earlier reactions add no points.'
        : 'Only the strongest reaction at the latest completed H4 close counts. Weaker and earlier matches add no points.'])
  rows.push(['Avoiding double counting', (snapshot.trade ? 'The entry score is a baseline. ' : 'Each H4 close counts once across overlapping windows. ') +
    'The strategy already includes momentum. Alignment streaks describe these same closes, so they earn no extra points.'])
  rows.push(['Context only', 'Volatility describes movement size and scheduled events indicate timing. Neither sets direction. A forming candle can still change before it closes.'])
  if (overall.advisory) rows.push(['AI second opinion', 'The AI can flag concerns. Only a Python override can lower the official verdict, and the point total stays unchanged.'])
  rows.push(['Official verdict · ' + decision.official, [...decision.triggers, decision.ruleText].join(' · ')])
  return rows
}
