// These sections describe the individual assessment. The saved classification
// controls which rows are in scope before they reach this guide.
const zones = ['Zone reactions', 'Zone history', 'Price action', 'Critical zones']
const premise = ['Trade premise', 'Setup notes', 'Initial levels', 'Trade plan', 'Setup notes & plan', 'Reference price', 'Other observations']
const timing = {
  role: 'Event timing', tone: 'events', topics: ['Scheduled events'],
  meaning: 'The saved calendar flags timing risk without changing direction.',
  empty: 'No event schedule was saved for this review.',
}

function tradeSections(method) {
  const python = method.kind !== 'legacy' && method.kind !== 'unavailable'
  return [
    { role: 'Strategy alignment', tone: 'market', topics: ['Four factors', 'Trade alignment'],
      meaning: python ? 'Python checks the latest eligible H4 net against your trade direction.'
        : 'This review has no verified Python alignment reading.' },
    { role: 'Changes since entry', topics: ['Entry baseline', 'Score history'],
      meaning: 'The coach compares entry with later closes to explain shifts in alignment.' },
    { role: 'Price action', tone: 'caution', topics: zones,
      meaning: python ? 'Zone reactions have a separate reading. They cannot change strategy alignment.'
        : 'The AI checks the recorded price action around your zones.',
      empty: method.priceAction ?? 'No zone evidence was saved for this trade.' },
    { role: 'Entry premise & levels', topics: premise,
      meaning: 'The coach checks your reasoning against the evidence available at the time.' },
    timing,
  ]
}

const setupSections = [
  { role: 'Strategy evidence', tone: 'market', topics: ['Four factors', 'Score windows', 'Score history'],
    meaning: 'The AI compares H4 scores across overlapping windows without adding their points.' },
  { role: 'Zone confirmation', tone: 'caution', topics: zones,
    meaning: 'Only a qualifying reaction at the latest completed close can support or challenge the setup.',
    empty: 'No zone evidence was saved for this setup.' },
  { role: 'Setup notes & plan', topics: premise,
    meaning: 'The AI examines your idea and any proposed levels without assuming a trade was entered.',
    empty: 'No notes, plan or price reference were saved for this setup.' },
  timing,
]

const marketSections = [
  { role: 'Market direction', tone: 'market',
    topics: ['H4 structure', 'Daily & weekly', 'Swing context', 'Break of structure', 'Change of character', 'Structure details'],
    meaning: 'The AI compares confirmed swings and broader trends with your direction.' },
  { role: 'Market conditions', tone: 'events', topics: ['Volatility', 'Consolidation check', 'Official releases'],
    meaning: 'Volatility, range and published results help explain uncertainty.' },
  { role: 'Strategy & zones', topics: ['Four factors', 'Trade alignment', 'Entry baseline', 'Score windows', 'Score history', ...zones],
    meaning: 'The AI checks for independent confirmation and possible overlap between signals.' },
  { role: 'Premise & risks', tone: 'caution', topics: [...premise, 'Counterargument & blind spots'],
    meaning: 'The AI tests the strongest opposing case and identifies missing evidence.' },
]

const uses = {
  'Entry baseline': ['Baseline', 'The last completed H4 at entry anchors comparisons. Later candles cannot change that reading.'],
  'Score windows': ['Comparison', 'The windows share candles. Agreement across them can reflect the same price move.'],
  'Zone history': ['Prior visits', 'Earlier touches, patterns and any saved role changes explain price behavior at the zone. Role changes add no points.'],
  'H4 structure': ['Trend', 'Higher highs and higher lows indicate rising structure. Lower highs and lower lows indicate falling structure. Mixed pairs are inconclusive.'],
  'Daily & weekly': ['Broader trend', 'Three strictly rising or falling closes show direction on each timeframe. Both use the same underlying H4 prices.'],
  'Swing context': ['Persistence', 'Repeated swings show how long a sequence has held. They do not predict how likely it is to continue.'],
  'Break of structure': ['Continuation', 'A confirmed swing break in the prior trend direction describes that close. It cannot guarantee further movement.'],
  'Change of character': ['Trend challenge', 'A break against the prior swing trend raises a possible change in direction. A reversal still needs confirmation.'],
  'Structure details': ['Trend context', 'The AI considers swing age, repetition and confirmed breaks when judging how established the trend is.'],
  Volatility: ['Move size', 'The AI compares H4 ATR with its prior average. Larger movements alone cannot tell which direction price will take.'],
  'Consolidation check': ['Range check', 'A narrow six-candle range may signal consolidation. A wider range alone cannot confirm a trend.'],
  'Official releases': ['Published data', 'Only results recorded by the cutoff can inform this perspective. A release cannot establish what caused a price move.'],
  'Trade premise': ['Premise check', 'The coach separates evidence available at entry from later observations or changes to your zones.'],
  'Setup notes': ['Premise check', 'The AI checks whether saved observations have support in the captured data. Notes alone cannot confirm a signal.'],
  'Initial levels': ['Placement', 'The original stop and target show the recorded plan. Current levels and execution remain unverified.'],
  'Trade plan': ['Placement', 'The AI reviews proposed levels and reward relative to risk. No minimum ratio determines setup support.'],
  'Setup notes & plan': ['Plan context', 'Notes and proposed prices explain the idea. They cannot establish an entry or a fill.'],
  'Scheduled events': ['Timing only', 'The AI can flag an upcoming event at the cutoff. A scheduled release supplies neither a result nor a directional signal.'],
  'Counterargument & blind spots': ['Challenge', 'The AI cites a conflict when available. Otherwise it questions an assumption and explains what remains unproven.'],
  'Other observations': ['Background', 'Additional saved observations provide context for the review.'],
}

function useHere(row, market, trade, method) {
  const { topic, role } = row
  if (topic === 'Initial levels' && row.category === 'Reference') return ['Not recorded', row.description]
  if (topic === 'Four factors' || topic === 'Trade alignment') {
    if (market) return ['Cross-check', 'The AI compares the strategy reading with the market evidence. Indicators built from the same prices can agree without independent confirmation.']
    if (!trade) return [role === 'Signal' ? 'Direction' : 'Comparison',
      'The AI compares the session and latest close. Mixed evidence requires at least one supporting fact and one conflicting fact.']
    const labels = { legacy: 'AI review', pending: 'Entry only', alignment: 'Alignment' }
    return [labels[method.kind] ?? 'Unavailable', method.rule,
      method.kind === 'missing' ? 'Insufficient evidence' : method.label]
  }
  if (topic === 'Score history') return ['Persistence', trade
    ? 'The average, streaks and factor changes help distinguish a recent shift from sustained alignment across the trade.'
    : 'Streaks and changes in the saved score windows show how long agreement lasted. Earlier summaries cannot establish the path between closes.']
  if (topic === 'Price action' || topic === 'Zone reactions') {
    if (market) return ['Cross-check', 'The AI checks whether the latest zone reaction independently confirms the strategy reading or challenges it.']
    if (trade && method.priceAction) return ['Separate reading',
      'Python checks qualifying zone reactions at the latest close separately from the four-factor net.', method.priceAction]
    return ['Zone evidence', 'Rejections, breakouts and held retests at the latest completed close can support or conflict with your direction.']
  }
  if (topic === 'Reference price') return trade
    ? ['Price context', 'Estimated pips show how price moved after entry. A gain or loss cannot establish the quality of the decision.']
    : ['Location', 'The saved reference locates price relative to the zones. It does not establish a filled entry.']
  if (market && topic === 'Trade premise') return ['Premise check',
    'The AI compares your entry reasoning with later evidence. A recent move cannot establish what was known at entry.']
  if (market && topic === 'Setup notes') return ['Premise check',
    'The AI tests your observations against the captured market readings and looks for alternative explanations.']
  if (market && topic === 'Trade plan') return ['Placement risk',
    'The AI can question how proposed levels relate to market structure. It cannot assume a fill or set a minimum reward-to-risk ratio.']
  return uses[topic] ?? ['Context', row.description]
}

export function individualGroups(rows, market, trade, method) {
  const groups = market ? marketSections : trade ? tradeSections(method) : setupSections
  const saved = new Map(rows.map(row => [row.topic, row]))
  return groups.map(({ topics, ...section }) => {
    const items = topics.filter(topic => saved.has(topic)).map(topic => {
      const row = saved.get(topic)
      const [label, text, detail] = useHere(row, market, trade, method)
      let description = row.description
      if (topic === 'Trade alignment' && (market || method.kind !== 'alignment')) description = text
      if (topic === 'Four factors' && row.category && trade && !market && !['alignment', 'pending'].includes(method.kind)) {
        description = 'Expand the four factors to see the scoring rules available for this review.'
      }
      return { ...row, description, usage: { label, text, detail } }
    })
    return { ...section, items }
  }).filter(section => section.items.length || section.empty)
}
