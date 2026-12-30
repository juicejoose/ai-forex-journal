import { signedPoints } from './assessmentWeighting.js'
import { decisionModel, strategyMethod } from './reviewDecision.js'
import { marketAssessmentName } from './reviewDetails.js'

// Use the same verified result and method as the selected review's other tabs.
// Older reviews can start on the strategy overview and have no Overall tab.
export function assessmentInfo(review, snapshot, overall) {
  const trade = Boolean(snapshot.trade)
  const method = strategyMethod(review, snapshot)
  const decision = decisionModel(review, snapshot, overall)
  const weighted = decision.kind === 'weighted'
  const combined = Boolean(review.result.overall_assessment)
  const cards = []
  if (combined) {
    cards.push({
      id: 'overview', name: 'Overall', question: 'How strong is the case for my direction?',
      result: weighted ? decision.official + ' · ' + signedPoints(overall.weighting.score) + '/100' : decision.title,
      source: weighted ? 'Python verdict' : decision.kind === 'qualitative' ? 'Earlier AI verdict' : 'Score unavailable',
      body: weighted
        ? 'Python combines four-factor scores with H4 structure, zone reactions and daily and weekly trends. Positive points favor your side. Negative points oppose it. The AI explains the verdict.'
        : decision.text,
    })
  }

  const alignment = method.kind === 'alignment'
  cards.push({
    id: 'strategy', target: combined ? 'strategy' : 'overview', name: trade ? 'Trade assessment' : 'Setup assessment',
    question: trade ? 'Does the trade still fit my strategy?' : 'Does the setup fit my strategy?',
    source: method.source, result: method.label,
    body: !trade
      ? 'The AI checks your proposed direction against the four-factor scores and any saved zone reactions. ' +
        (review.score_context ? 'It compares overlapping time windows without adding their scores together.' : 'This review used session evidence only.')
      : alignment
        ? 'Python checks the latest completed H4 score against your trade direction. The AI compares it with entry and the trade so far. Price action has its own reading.'
        : [method.rule, method.detail].filter(Boolean).join(' '),
  })
  cards.push({
    id: 'market', name: marketAssessmentName, question: 'What could I be overlooking?',
    source: 'AI interpretation', result: 'Unscored',
    body: 'The AI checks your idea against the saved market evidence. It looks for counterarguments, missing confirmation and risks such as several signals driven by one price move. Its observations add no points.',
  })

  const idea = trade ? 'trade' : 'setup'
  const example = 'A ' + idea + ' can fit the four factors while ' + marketAssessmentName +
    ' flags a nearby zone that could challenge it.' + (weighted
      ? ' Overall can still show support because proximity alone adds no points.' : '')
  return { cards, example, hasAdvisory: Boolean(weighted && decision.opinion) }
}
