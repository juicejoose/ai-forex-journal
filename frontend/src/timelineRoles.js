import { assessmentTimeline } from './assessmentTimeline.js'
import { chartTime } from './marketChartData.js'
import { decisionModel } from './reviewDecision.js'
import { timelineAnnotations } from './timelineAnnotations.js'
import { timelineCitations } from './timelineCitations.js'
import { timelineEvents } from './timelineEvents.js'
import { zoneReactions } from './reviewZoneReactions.js'
import { coachReadoutLabels } from './tradeCoach.js'

// The same window can be a scoring input in one tab and a comparison in another.
// Use the reader's verified Overall result, never a live reading or the AI's citations.
function overallGuide(review, snapshot, overall) {
  const decision = decisionModel(review, snapshot, overall)
  if (decision.kind !== 'weighted') return { intro: decision.text }

  const weighting = overall.weighting
  const scored = key => weighting.components.find(part => part.key === key &&
    part.weight > 0 && Number.isFinite(part.points))
  const latest = scored('latest')
  const reactions = scored('zones') && zoneReactions(review, snapshot, weighting)
  const zones = new Set()
  if (reactions && !reactions.message) {
    for (const match of reactions.matches) {
      if (match.scored) zones.add('zone-' + match.zoneId)
    }
  }
  return {
    intro: 'Each H4 close counts once in the four-factor score. Switch windows to see how the same candles informed other readings and checks.',
    group: decision.groups.find(group => group.key === 'strategy'),
    scoredLabel: 'A verified input to the weighted score, including a reading worth zero points.',
    latest: (first, last) => latest && chartTime(latest.start) === chartTime(first.open_time) &&
      chartTime(latest.end) === chartTime(last.close_time),
    structure: Boolean(scored('structure') || scored('persistence')),
    zones, opposed: reactions?.opposed,
  }
}

function strategyGuide(review, snapshot, rows) {
  if (!snapshot.trade) return {
    intro: 'The AI compares the four-factor readings and zone reactions with your proposed direction. It gives the setup a label without adding the averages together.',
    preferred: 'custom',
  }
  const readout = snapshot.catalog?.readout
  const labels = coachReadoutLabels(snapshot)
  if (labels?.atEntry) return {
    intro: 'No H4 candle had closed since entry. The entry score is the starting reference for this review.',
    preferred: 'entry',
  }
  const net = snapshot.latest_summary?.net_score ?? snapshot.latest?.net_score
  if (!labels || !Number.isFinite(net) || !rows.some(row => row.id === 'latest' && !row.context) ||
      review.result?.assessment !== readout.strategy_alignment || readout.strategy_alignment === 'insufficient_evidence') {
    return { intro: 'This review has no verified current alignment. Earlier readings serve as references only.' }
  }
  return {
    intro: 'The latest completed H4 close sets trade alignment. Compare it with entry and the trade-to-date average to see what changed. Zone reactions describe price action separately.',
    scoredLabel: 'The four-factor net on this close sets alignment with your trade direction.',
    latest: () => true,
  }
}

const marketGuide = {
  intro: 'The AI checks your idea against market evidence. It can compare the strategy readings with price action and structure without assigning a separate score.',
  preferred: 'structure',
}

export function timelineView(review, snapshot, assessment = 'overall', overall) {
  const combined = assessment === 'overall' ? overallGuide(review, snapshot, overall) : null
  const citations = timelineCitations(review, snapshot, assessment, overall)
  const economic = timelineEvents(review, snapshot, assessment, citations)
  const model = assessmentTimeline(review, snapshot, assessment, combined?.group, overall?.weighting, economic.events)
  if (!model) {
    if (!chartTime(snapshot.cutoff_at) || (!economic.events.length && !citations.length)) return null
    return { annotations: timelineAnnotations({ candles: [], rows: [] }, economic, citations) }
  }
  const guide = combined ?? (assessment === 'market' ? marketGuide : strategyGuide(review, snapshot, model.rows))
  const { candles } = model
  const rows = model.rows.map(row => {
    const { id, first, last } = row
    if (row.role) return row
    if (id === 'forming') return { ...row, role: 'Provisional' }
    if (id === 'latest' && !row.context && first === last && guide.latest?.(candles[first], candles[last])) {
      return { ...row, role: 'Scored', detail: assessment === 'strategy'
        ? guide.scoredLabel : 'Python scored this close separately from earlier four-factor readings.' }
    }
    if (id === 'structure' && guide.structure) {
      return { ...row, role: 'Scored', detail: 'Python scored the swing pattern across this window. ' + row.detail }
    }
    if (guide.zones?.has(id) && chartTime(candles[last].close_time) === model.through) {
      const note = guide.opposed ? 'Equally strong reactions at the latest close canceled out.'
        : 'Only the reaction at the latest close counted toward the zone score.'
      return { ...row, role: 'Context', scoredReaction: true, detail: note + ' ' + row.detail }
    }
    return { ...row, role: row.context ? 'Context' : 'Reference' }
  })
  const preferred = model.weighted?.id ?? guide.preferred ?? rows.find(row => row.role === 'Scored')?.id
  const definitions = {
    Scored: guide.scoredLabel,
    Reference: 'A strategy reading for comparison. The window adds no separate points.',
    Context: 'History or market evidence that helps explain the reading.',
    Provisional: 'An unfinished candle at the cutoff. It cannot earn points or confirm a pattern.',
    Unavailable: 'A period with completed candles but no usable score. Its weight stays reserved.',
    Override: 'A safety check that can lower an eligible verdict without changing the score.',
  }
  const visible = model.weighted ? [...rows, ...model.weighted.periods] : rows
  const legend = Object.entries(definitions).filter(([role]) => visible.some(row => row.role === role))
  const unmatched = Boolean(guide.group && !model.weighted)
  const annotations = timelineAnnotations(model, economic, citations)
  return { ...model, rows, preferred, intro: guide.intro, legend, unmatched, annotations }
}
