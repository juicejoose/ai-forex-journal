// Read the version saved for this attempt. A different range or trade review
// can reuse the same IDs for different evidence.
const labels = {
  primary_signal: 'Primary signal', supporting_evidence: 'Supporting evidence',
  confirmation: 'Confirmation', warning: 'Warning', market_condition: 'Market condition',
  risk_context: 'Risk context', timing_risk: 'Timing risk', provisional: 'Provisional',
  premise_evaluation: 'Premise evaluation', trade_quality: 'Trade quality',
  reference: 'Reference', limitations: 'Limitations',
}
const uses = { signal: 'Signal', context: 'Context', timing: 'Timing' }
const scopes = {
  all: [true, true, true], market: [false, true, true],
  overall: [false, false, true], schedule: [true, false, true],
}

export function savedClassification(review, snapshot) {
  const saved = (snapshot.trade ? snapshot : review.score_context)?.evidence_classification
  if (saved?.version !== 1 || !saved.groups?.strategy || !review.result?.independent_review ||
      !review.result.overall_assessment) return null
  const facts = new Map()
  const contexts = new Map()
  for (const group of Object.values(saved.groups)) {
    if (!group || !Object.hasOwn(labels, group.category) || !Object.hasOwn(uses, group.use) ||
        !Object.hasOwn(scopes, group.scope)) return null
    for (const [ids, index] of [[group.fact_ids, facts], [group.context_ids, contexts]]) {
      if (ids === undefined) continue
      if (!Array.isArray(ids)) return null
      for (const id of ids) {
        if (typeof id !== 'string' || index.has(id)) return null
        index.set(id, labels[group.category])
      }
    }
  }
  return { groups: saved.groups, facts, contexts }
}

export function classifiedInputs(groups, review, snapshot, rsi, momentum) {
  const rows = []
  const trade = Boolean(snapshot.trade)
  const pending = trade && snapshot.catalog?.readout?.hold_closes === 0
  const scores = review.score_context
  const weighted = (trade ? snapshot : scores)?.weighting?.version === 1
  const windows = [scores?.full && 'full setup', scores?.custom && 'custom range',
    snapshot.prior_session_context ? 'prior session' : 'session', 'latest completed H4'].filter(Boolean)
  function add(key, topic, detail) {
    const group = groups[key]
    if (!group) return
    const roles = scopes[group.scope].map(included => included ? uses[group.use] : '—')
    rows.push([topic, detail, roles, labels[group.category]])
  }
  const alignment = pending ? 'Until a new H4 candle closes, only the entry baseline is available.'
    : trade ? 'The latest completed H4 sets alignment with your trade.'
      : 'The AI compares your direction with the ' + new Intl.ListFormat('en').format(windows) + ' scores.'
  add('strategy', 'Four factors', alignment + ' Python scores two closes vs EMA20, EMA20 vs SMA190, ' + rsi + ' and ' + momentum + '.')
  if (weighted && !pending) {
    rows.push(['Weighted periods', trade
      ? 'The latest in-trade close and earlier in-trade closes share 55 points. The entry baseline is separate.'
      : 'The latest close, the rest of the custom range and earlier setup closes share 55 points. Each close contributes once.',
    ['—', '—', 'Signal'], 'Primary signal'])
  }
  add('score_history', 'Score history', (trade
    ? 'Counts, streaks and factor changes put the trade-to-date average in context.'
    : 'Counts, streaks and factor changes show how long alignment lasted across the saved score windows.') +
    ' The AI sees up to 30 individual closes, indicator details for the latest six and up to five earlier summaries.')
  add('structure', 'H4 structure', 'Pairs of confirmed swing highs and lows establish the direction of the H4 trend.')
  add('zone_reaction', 'Zone reactions', 'A rejection, breakout or held retest met the rule at the latest close. It can support or oppose your side.')
  add('bos', 'Break of structure', 'A completed close continued the prior swing trend. The break describes that close only.')
  add('choch', 'Change of character', 'A completed close challenged the prior swing trend. A reversal needs further confirmation.')
  add('momentum', 'Momentum', momentum + ' helps explain the four-factor score. Its points are already included.')
  add('timeframes', 'Daily & weekly', 'The last three complete closes on each available timeframe provide a broader comparison.')
  add('swing_detail', 'Swing context', weighted
    ? 'Age and persistence qualify the swing trend. Only Overall can award up to five additional points for persistence. Breaks add no separate points.'
    : 'Age and persistence qualify the structure reading. Swing breaks and zone reactions can describe the same move.')
  add('range', 'Consolidation check', 'The last six completed candles are compared with twice the prior ATR14. A narrow range can qualify the trend.')
  add('volatility', 'Volatility', 'H4 ATR14 describes movement size. Its prior average provides a comparison when available.')
  add('forming', 'Forming H4 candle', 'Developing indicators, wicks and possible zone breaks remain unconfirmed until the close.')
  add('calendar', 'Scheduled events', 'Calendar timing at the cutoff can flag upcoming event risk. Coverage may be incomplete.')
  add('news', 'Official releases', 'Published results known by the cutoff can qualify risk without predicting price direction.')
  add('premise', trade ? 'Trade premise' : 'Setup notes', trade
    ? 'The AI checks your entry reasoning against saved evidence and separates later observations from entry knowledge.'
    : 'Your chart observations describe the proposed idea. The AI checks them against the captured evidence.')
  add('plan', trade ? 'Initial levels' : 'Trade plan', trade
    ? 'Recorded initial stop or target levels provide placement context. Current management levels are unverified.'
    : 'The proposed entry, stop, target and reward-to-risk ratio describe placement. There is no required minimum ratio.')
  add('entry', 'Entry baseline', 'The last H4 close available at entry provides a fixed reference for later comparisons.')
  add('zone_history', 'Zone history', 'Manual zones, proximity and earlier visits give context. Proximity alone cannot confirm a reaction.')
  add('price', 'Reference price', trade
    ? 'Estimated pips describe price movement. Profit or loss cannot establish discipline.'
    : 'The captured market reference locates price relative to zones. It does not establish a fill.')
  add('challenge', 'Counterargument & blind spots', 'The AI tests assumptions and identifies gaps. A hypothetical concern cannot establish opposition.')
  add('other', 'Other observations', 'Additional saved observations provide background only.')
  return rows
}
