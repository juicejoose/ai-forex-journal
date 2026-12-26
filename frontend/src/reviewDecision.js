import { overallLabels } from './assessmentInputs.js'
import { overrideNames } from './assessmentWeighting.js'

// This is a description of the v1 decision saved by Python. Never produce a
// substitute verdict from a live chart, the current trade or the AI's text.
const bands = {
  strongly_supported: 'Strong support starts at +60.',
  supported: 'Support starts at +25. Strong support starts at +60.',
  neutral: 'The score is between −25 and +25 without opposing contributions.',
  mixed: 'The score is between −25 and +25 with conflicting inputs.',
  contradicted: 'Opposition starts at −25. Strong opposition starts at −60.',
  strongly_contradicted: 'Strong opposition starts at −60.',
}

const allocations = [
  ['strategy', 'Four factors', 55, ['latest', 'earlier_custom', 'before_custom', 'earlier_trade']],
  ['structure', 'H4 structure', 20, ['structure', 'persistence']],
  ['zones', 'Zone reactions', 15, ['zones']],
  ['higher', 'Daily & weekly', 10, ['daily', 'weekly']],
]

function contributionGroups(components) {
  return allocations.map(([key, name, max, keys]) => {
    const parts = components.filter(part => keys.includes(part.key))
    const allocated = parts.filter(part => part.weight > 0)
    const known = allocated.filter(part => Number.isFinite(part.points))
    // Saved contributions already include direction. Add hundredths and preserve missing groups.
    const points = known.length ? known.reduce((sum, part) => sum + Math.round(part.points * 100), 0) / 100 : null
    return { key, name, max, parts, points, partial: points !== null && known.length < allocated.length }
  })
}

function ruleSummary(weight) {
  const rules = weight.overrides
  if (!rules) return 'This assessment used the weighted baseline without a saved override check.'
  if (!rules.one_step) return 'Only Supported and Strongly supported can be downgraded. The baseline stands.'
  if (!rules.triggers.length) return 'No downgrade rule triggered. The baseline stands.'
  const effect = rules.severity === 'cap' ? 'Python capped the verdict at Mixed evidence.' : 'Python lowered the verdict by one level.'
  return effect + (rules.triggers.length > 1 ? ' Only the strongest rule applied.' : '') + ' The score stayed the same.'
}

function secondOpinion(overall) {
  const rules = overall.weighting.overrides
  if (!rules) return null
  if (!rules.one_step) return { title: 'No downgrade available',
    text: overall.advisory?.explanation || 'The baseline was outside the two eligible labels.' }
  if (!overall.advisory) return { title: 'Unavailable', text: 'This review has no verified AI comparison.' }
  const { would_downgrade, hypothetical, explanation } = overall.advisory
  return { title: (would_downgrade ? 'Would lower to ' : 'Would keep ') + overallLabels[hypothetical], text: explanation }
}

export function decisionModel(review, snapshot, overall) {
  const trade = Boolean(snapshot.trade)
  if (!overall) {
    const weighted = (trade ? snapshot : review.score_context)?.weighting
    if (review.result?.overall_assessment || weighted || /_(weighting|overrides)$/.test(review.prompt_version)) {
      return { kind: 'unavailable', title: 'Decision unavailable',
        text: 'The saved assessment could not be verified against its evidence. Open the assessment record to check the review version and cutoff.' }
    }
    return { kind: 'early', title: 'Earlier review format',
      text: 'This review predates the combined verdict. It has no saved weighting or override decision.' }
  }
  const weight = overall.weighting
  if (!weight) return { kind: 'qualitative', title: overall.label,
    text: 'The AI interpreted the saved evidence and supplied this overall label. This earlier method had no numerical weighting or Python override.' }
  if (weight.limitation) {
    const waiting = weight.limitation === 'no_new_close'
    return { kind: 'limited', title: waiting ? 'Awaiting H4 close' : 'Insufficient evidence',
      text: waiting ? 'No H4 candle had closed after entry by the review cutoff. The entry score remains a reference. Python assigned no weighted score.'
        : 'A required strategy reading was unavailable at the cutoff. Python withheld the score and there was no baseline to downgrade.' }
  }

  const groups = contributionGroups(weight.components)
  const tiedZones = weight.components.some(c => c.key === 'zones' && c.event === 'opposed')
  return {
    kind: 'weighted', groups, baseline: overallLabels[weight.verdict],
    band: weight.verdict === 'mixed' && tiedZones
      ? 'The score is between −25 and +25 with equally strong opposing zone matches.' : bands[weight.verdict],
    official: overallLabels[overall.verdict], ruleText: ruleSummary(weight),
    triggers: weight.overrides?.triggers.map(key => overrideNames[key]) ?? [],
    opinion: secondOpinion(overall),
  }
}
