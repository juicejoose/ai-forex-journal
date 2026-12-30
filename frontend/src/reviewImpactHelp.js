import { componentNames, componentReading, overrideNames, signedPoints } from './assessmentWeighting.js'

// Describe the verified v1 snapshot. Use Python's saved contributions and rule
// matches, including redistributed weights, without rescoring the chart.
export function scoreHelp(topic, parts, weighting, trade) {
  const long = weighting.side === 'long'
  const max = weighting.max_points
  let text
  switch (topic) {
    case 'Four factors':
      text = 'Each period contributes its average H4 net ÷ ' + max + ' × its weight. ' +
        (long ? 'Positive nets add points for this long. Negative nets subtract.'
          : 'The sign reverses for this short, so negative nets add points.')
      break
    case 'Weighted periods':
      text = (trade ? 'Each H4 close after entry counts once. The entry baseline is excluded.'
        : 'The latest close, the rest of the custom range and earlier setup closes never overlap.') +
        ' Python redistributes the 55 four-factor points across nonempty periods.'
      break
    case 'H4 structure':
      text = 'Compare the last two confirmed swing highs and lows. Both higher give ' +
        (long ? '+15 and both lower give −15' : '−15 and both lower give +15') + ' for this ' + weighting.side + '. Mixed swings give 0.'
      break
    case 'Swing context':
    case 'Structure details':
      text = 'The trend must be confirmed in the last six H4 closes. Two consecutive moves in the same direction for both highs and lows give ±2.5 points, three or more give ±5. Opposing trends subtract.'
      break
    case 'Daily & weekly':
      text = 'Each timeframe uses its last three completed closes. ' +
        (long ? 'Rising closes add points and falling closes subtract.' : 'Falling closes add points and rising closes subtract.') +
        ' Mixed or tied closes score 0.'
      break
    case 'Price action':
    case 'Zone reactions':
      text = 'Only the strongest match at the latest H4 close counts. Held retest ±15, rejection ±12, breakout ±10. A match against your ' + weighting.side + ' subtracts. Opposing ties or a completed check with no match score 0.'
      break
  }
  const detail = parts.map(part => {
    const reaction = part.key === 'zones' && part.event && componentReading(part)
    const name = reaction || componentNames[part.key]
    if (!Number.isFinite(part.points)) return name + ' unavailable (±' + part.weight + ')'
    return name + ' ' + signedPoints(part.points) + ' / ' + part.weight
  }).join(' · ')
  return { text, detail }
}

export function overrideHelp(topic, { side, overrides }) {
  const long = side === 'long'
  const opposing = long ? 'negative' : 'positive'
  const change = (long ? 'Bearish' : 'Bullish') + ' change of character in the last two H4 closes plus a ' +
    opposing + ' latest net → down one level.'
  let text, checks
  if (topic === 'Four factors' || topic === 'Recent H4 scores') {
    checks = ['two_closes', 'three_closes']
    text = 'Both latest H4 nets ' + (long ? '≤ −2' : '≥ +2') + ' → down one level.\n' +
      'Last three all ' + opposing + ' with an average ' + (long ? '≤ −3' : '≥ +3') + ' → cap at Mixed.'
    // Only the Overall guide gives the combined swing/net check its own row on every review.
    if (topic === 'Four factors') {
      checks.push('opposing_choch')
      text += '\n' + change
    }
  } else if (topic === 'Critical zones') {
    checks = ['critical_zone']
    text = (long
      ? 'An H4 close below critical support caps the verdict at Mixed until a close above the upper edge.'
      : 'An H4 close above critical resistance caps the verdict at Mixed until a close below the lower edge.') +
      ' If price starts beyond the zone, it must close back to the zone before a new break counts.'
  } else {
    checks = ['opposing_choch']
    text = change + ' A wick alone cannot break a confirmed swing.'
  }
  const matched = checks.filter(id => overrides.triggers.includes(id))
  let detail = 'No matching trigger in this review.'
  if (matched.length) {
    detail = 'Matched · ' + matched.map(id => overrideNames[id]).join(' · ')
    if (!overrides.one_step) detail += ' · Verdict ineligible for downgrade'
  } else if (topic === 'Recent H4 scores' && overrides.recent.length < 2) {
    detail = 'Awaiting two consecutive H4 scores.'
  } else if (topic === 'Critical zones' && overrides.critical_zones.every(zone => zone.status === 'pending')) {
    detail = 'Awaiting an eligible close.'
  }
  return { text, detail }
}

const context = {
  'Break of structure': 'A close beyond a swing in the trend direction can explain continuation. The swing trend already has its own score.',
  'Change of character': 'The AI can flag a break against the prior trend. This review has no saved override for it.',
  'Consolidation check': 'A six-candle range within twice the prior ATR14 can flag compression. It adds no bullish or bearish points.',
  Volatility: 'The AI can compare H4 ATR14 with its prior average to flag unusually large or small moves. Volatility has no directional weight.',
  'Forming H4 candle': 'The AI can flag a possible break or rejection. A forming candle cannot score or trigger an override before it closes.',
  'Scheduled events': 'The AI can flag timing risk near a scheduled release. The calendar supplies no directional points.',
  'Official releases': 'The AI can discuss published results known at the cutoff. A release alone cannot raise or lower the score.',
  'Trade premise': 'The AI checks your entry reasoning against the recorded evidence. Later notes cannot change what was known at entry.',
  'Setup notes': 'The AI can test your chart observations against the captured setup. An observation alone cannot confirm a signal.',
  'Initial levels': 'The AI can discuss the original stop and target relative to price and zones. Their placement earns no points.',
  'Trade plan': 'The AI can flag placement or reward-to-risk concerns. There is no minimum ratio in the Overall score.',
  'Setup notes & plan': 'The AI checks your observations and proposed entry, stop and target for conflicts with the captured setup.',
  'Entry baseline': 'The entry score anchors comparisons with later closes. Only H4 candles that closed after entry contribute to the trade score.',
  'Zone history': 'The AI can explain whether price repeatedly tested a zone. Earlier visits and proximity alone earn no reaction points.',
  'Counterargument & blind spots': 'The AI can challenge the premise and flag missing confirmation. A hypothetical concern cannot trigger a downgrade.',
  'Trade alignment': 'The AI can compare entry with the latest close and trade average. The underlying H4 scores count once under Four factors.',
  'Score windows': 'The AI can compare overlapping setup averages. Python counts each close once across the weighted periods.',
  'Other observations': 'The AI can mention additional observations saved at the cutoff as background without assigning them directional points.',
}

export function interpretationHelp(topic, trade, category) {
  if (topic === 'Initial levels' && category === 'Reference') {
    return { text: 'Neither initial level was recorded. The AI cannot judge their placement. Missing levels earn no points and carry no penalty.' }
  }
  if (topic === 'Score history') return { text: trade
    ? 'The AI can explain how alignment changed since entry. Streaks and factor changes earn no extra points beyond the H4 scores.'
    : 'The AI can compare streaks in the full setup and custom range. The summaries add no points beyond the H4 scores.' }
  if (topic === 'Reference price') return { text: trade
    ? 'The AI can put estimated pips in context. A profitable trade alone cannot improve strategy alignment.'
    : 'The AI can compare the captured price with your zones. The reference price alone cannot confirm a reaction or an entry.' }
  return { text: context[topic] }
}
