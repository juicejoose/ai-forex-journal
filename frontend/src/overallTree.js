import { componentNames, componentReading, overrideChecks, overrideNames, signedPoints } from './assessmentWeighting.js'
import { decisionModel, groupGuide } from './reviewDecision.js'
import { displayFact, marketAssessmentName, reviewStamp } from './reviewDetails.js'
import { verdictGroups } from './verdictGroups.js'

const targets = { strategy: 'factors', structure: 'structure', zones: 'reactions', higher: 'higher' }

// All points, including the sign for shorts, come from the verified saved review.
function scoreBranch(group, weight) {
  const { key, name, points, max, parts, partial } = group
  const rows = parts.map(part => {
    const detail = componentReading(part, weight.max_points) || 'Unavailable'
    const contribution = part.points == null ? '' : ' · ' + signedPoints(part.points) + ' of ' + part.weight + ' pts'
    const period = part.candle_count > 0 ? '\n' + reviewStamp(part.start) + ' – ' + reviewStamp(part.end) : ''
    if (part.candle_count > 0 && part.points != null) {
      const formula = signedPoints(+part.net_score.toFixed(3)) + ' ÷ ' + weight.max_points + ' × ' +
        part.weight + (weight.side === 'short' ? ' × −1' : '') + ' ≈ ' + signedPoints(part.points) + ' pts'
      return [componentNames[part.key], detail + contribution + '\n' + formula + period]
    }
    return [componentNames[part.key], detail + contribution + period]
  })
  rows.push(['How it counts', groupGuide[key]])
  if (key === 'strategy') {
    rows.push(['Direction', 'Each completed close counts once. A positive market net favors a long and a negative net favors a short.'])
    rows.push(['Overlap', 'Momentum already contributes to the four factors. Streaks and overlapping windows earn no extra points.'])
  } else if (key === 'structure') {
    rows.push(['Persistence', 'Emerging earns 0, established 2.5 and persistent 5 in the swing direction when the latest confirmation is fresh.'])
  } else if (key === 'zones') {
    rows.push(['Candle window', 'Only the latest eligible H4 close can score. Earlier candles establish the approach or breakout. Older reactions and proximity add no points.'])
  } else {
    rows.push(['Direction', 'Three completed closes must rise or fall strictly. Movement against the chosen direction subtracts points.'])
  }
  const split = parts.filter(p => p.weight).map(p => componentNames[p.key] + ' ' + p.weight + ' pts').join(' · ')
  return {
    id: key, title: name, target: targets[key], rows,
    summary: key === 'zones' ? (componentReading(parts[0]) || 'No verified match') + ' · Latest close only'
      : (points == null ? 'Unavailable' : (partial ? 'Partial · ' : '') + split),
    value: (points == null ? '—' : signedPoints(points)) + ' / ' + max,
    tone: points > 0 ? 'positive' : points < 0 ? 'negative' : 'muted',
  }
}

function calculation(model, weight) {
  if (model.kind !== 'weighted') return [{
    id: 'status', title: 'Scoring status', summary: model.kind === 'qualitative' ? 'Earlier review method' : model.title,
    rows: [['Saved method', model.text]], target: weight ? 'scoring' : 'record',
  }]
  const nodes = model.groups.map(group => scoreBranch(group, weight))
  nodes.push({
    id: 'baseline', title: 'Weighted baseline', target: 'scoring', value: signedPoints(weight.score) + ' / 100',
    summary: model.baseline + ' · ' + weight.coverage + '% coverage', baselineScore: weight.score,
    rows: [
      ['Saved reading', model.band],
      ['Meaning', 'Positive points support your ' + weight.side + '. Negative points oppose it. The score measures alignment and cannot predict the chance of winning.'],
      ...(!weight.overrides ? [['Official verdict', model.ruleText]] : []),
      ['Thresholds', 'Support starts at +25 and strong support at +60. Opposition starts at −25 and strong opposition at −60.'],
      ['Between −25 and +25', 'Opposing contributions or a tie between opposing zone reactions produce mixed evidence. Otherwise the reading is neutral.'],
      ['Coverage', 'Missing optional readings reduce coverage. Their points stay unassigned. A missing required strategy reading prevents a score.'],
    ],
  })
  if (weight.overrides) {
    const { triggers, critical_zones: zones } = weight.overrides
    const rows = overrideChecks(weight).map(([id, description, waiting], i) => {
      const state = triggers.includes(id) ? 'Active' : id === 'critical_zone' && !zones.length
        ? 'No matching zone' : waiting ? 'Awaiting data' : 'Inactive'
      return [overrideNames[id] + ' · ' + state, description + (i < 2 ? ' Lower one level.' : ' Cap at mixed evidence.')]
    })
    nodes.push({
      id: 'official', title: 'Official verdict', target: 'scoring', summary: model.official,
      value: triggers.length + ' active', tone: triggers.length ? 'caution' : 'muted',
      rows: [['Python decision', model.ruleText],
        ...(model.triggers.length ? [['Active rules', model.triggers.join(' · ')]] : []), ...rows,
        ['Limit', 'Only the strongest rule applies to a favorable baseline. The numeric score stays fixed.']],
    })
  }
  return nodes
}

function interpretation(model, overall, forming, side) {
  if (!overall) return [{ id: 'unverified', title: 'Explanation unavailable', summary: 'Check Review info',
    rows: [['Verification', model.text]], target: 'record' }]
  const { readings, advisory } = overall
  const { supports, conflicts, context } = verdictGroups(overall, side)
  const details = (items, kind) => items.map(item => [
    kind + ' · ' + (item.key.startsWith('fact-') ? item.key.slice(5) : item.label), displayFact(item.text),
  ])
  const nodes = [{
    id: 'explanation', title: 'Verdict explanation', target: 'overview',
    summary: overall.cited.length + (overall.cited.length === 1 ? ' cited fact' : ' cited facts') + ' · ' +
      readings.map(([name]) => name).join(' · '),
    rows: [['Saved explanation', overall.explanation],
      ...(model.kind === 'weighted' ? [
        ['Interpretation', 'The AI explanation and ' + marketAssessmentName + ' add no points. A forming candle and scheduled events provide context only.'],
      ] : [])],
  }, {
    id: 'citations', title: 'Support & conflict', target: 'overview', subsection: 'evidence',
    summary: supports.length + ' supporting · ' + conflicts.length + ' conflicting',
    rows: [...details(supports, 'Support'), ...details(conflicts, 'Conflict'),
      ['Citations', 'These counts describe the directional evidence cited in the explanation. They carry no extra points.']],
  }]
  if (context.length) nodes.push({
    id: 'context', title: 'Additional context', target: 'overview', subsection: 'evidence',
    summary: context.length + (context.length === 1 ? ' cited observation' : ' cited observations'),
    rows: details(context, 'Context'),
  })
  if (forming) nodes.push({
    id: 'forming', title: 'Forming H4 candle', target: 'forming',
    summary: forming.hasAlert ? forming.headline : 'Last price ' + forming.bar.last.toFixed(5) + ' · Unconfirmed',
    value: readings.some(([, , id]) => id === 'forming') ? 'Cited' : 'Provisional',
    rows: [['At cutoff', 'Last price ' + forming.bar.last.toFixed(5) + ' · ' + reviewStamp(forming.bar.as_of)],
      ['Boundary', 'The unfinished candle can flag a developing move. It cannot confirm a pattern, add points or trigger an override.']],
  })
  if (model.opinion) nodes.push({
    id: 'advisory', title: 'Second opinion', target: 'scoring', summary: model.opinion.title, value: 'Advisory',
    rows: [
      ['AI comparison', model.opinion.text],
      ['Starting point', 'The AI reviews the original baseline of ' + model.baseline + '. A one-step downgrade requires a favorable baseline and a cited conflict or active rule.'],
      ['Excluded', 'Provisional prices, news, calendar timing, live quotes and profit or loss cannot justify a downgrade.'],
      ['Authority', 'Python sets the official label. The second opinion never changes it.'],
      ...(advisory?.facts ?? []).map((fact, i) => [advisory.fact_ids[i], displayFact(fact)]),
      ...(advisory?.readings ?? []).map(text => ['Market evidence', text]),
      ...(advisory?.rule_ids ?? []).map(key => ['Cited rule', overrideNames[key]]),
    ],
  })
  return nodes
}

export function overallTree({ review, snapshot, overall, forming }) {
  const model = decisionModel(review, snapshot, overall)
  const weight = overall?.weighting
  const weighted = model.kind === 'weighted'
  const trade = Boolean(snapshot.trade)
  return {
    title: 'Overall assessment',
    summary: weighted ? model.official + ' · ' + signedPoints(weight.score) + '/100' : model.title,
    guide: {
      calculation: weighted ? (trade
        ? 'Python scores the latest H4 close separately from earlier closes during the trade. Entry is a reference.'
        : 'Python counts each H4 close once across the latest candle, the rest of the saved range and earlier history.')
        : model.text,
      interpretation: weighted ? (trade
        ? 'The AI checks your entry premise against changes during the trade. Python sets the official verdict.'
        : 'The AI explains how the strategy and zones fit your proposed direction. Python sets the official verdict.')
        : overall ? 'The AI explains the evidence saved with this review.' : 'No verified explanation is available.',
    },
    calculation: calculation(model, weight),
    interpretation: interpretation(model, overall, forming, snapshot.trade?.direction ?? snapshot.entry?.direction),
  }
}
