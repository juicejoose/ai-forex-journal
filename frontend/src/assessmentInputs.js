// Describe the saved scoring method without copying prices, notes or results into the explanation.
export function assessmentInputs(review, snapshot) {
  const trade = Boolean(snapshot.trade)
  const rules = trade ? snapshot.rule_set : snapshot.rule_evaluation?.rule_set
  const factors = rules?.factors ?? []
  const rsi = factors.find(factor => factor.id === 'rsi_extreme')
  const rsiLabel = rsi?.source === 'rsi14_sma14' ? 'RSI14 smoothed with SMA14' : 'RSI14'
  const momentum = factors.some(factor => factor.slowdown) ? 'Squeeze Momentum direction and pace' : 'Squeeze Momentum'

  const inputs = [['Four factors', `Python scores completed H4 candles using two closes vs EMA20, EMA20 vs SMA190, ${rsiLabel}, and ${momentum}.`]]
  if (trade) {
    const atEntry = snapshot.catalog?.readout?.hold_closes === 0
    inputs.push(['Trade alignment', atEntry
      ? 'Until a new H4 candle closes, the coach uses the entry score and your reason for entering.'
      : 'The latest H4 score sets alignment with your direction. The coach compares it with the entry score, up to six recent closes and the trade-to-date average.'])
    inputs.push(['Trade context', 'Your entry reasoning and notes, price, estimated pips, and any initial stop and target.'])
  } else {
    const scores = review.score_context
    const session = snapshot.prior_session_context ? 'prior session' : 'session'
    const windows = [scores?.full && 'full setup', scores?.custom && 'custom range', session, 'latest completed H4'].filter(Boolean)
    inputs.push(['Setup direction', `The AI checks your proposed direction against the ${new Intl.ListFormat('en').format(windows)} scores.`])
    inputs.push(['Setup context', 'Your chart notes, reference price and any planned entry, stop, target and reward-to-risk ratio.'])
  }
  inputs.push(['Price action', 'The AI reviews price near saved support and resistance zones, including any rejections, breakouts and retests flagged by Python.'])
  inputs.push(['Economic events', 'When available, the calendar provides timing context only.'])
  if (review.result?.independent_review) {
    inputs.push(['Independent perspective', 'The AI applies general trading principles to saved evidence to question assumptions and identify blind spots. This adds no strategy points.'])
  }
  if (review.result?.independent_review?.market_read) {
    inputs.push(['Market context', 'Confirmed H4 swings, ATR14 compared with its prior average, and the last three complete daily and weekly closes.'])
    inputs.push(['Official releases', 'Recent Fed and ECB decisions and U.S. inflation and jobs figures, when published and recorded by the cutoff.'])
  }
  return inputs
}

// A saved setup can have several assessments that reuse the same fact IDs for different ranges.
export function independentEvidence(review, snapshot) {
  const data = review.result?.independent_review
  if (!data) return null
  const facts = new Map([...snapshot.catalog.facts, ...(review.score_context?.facts ?? [])]
    .map(fact => [fact.id, fact]))
  const observation = item => {
    if (typeof item?.explanation !== 'string' || !item.explanation.trim() ||
        !Array.isArray(item.fact_ids) || !item.fact_ids.length) return null
    const cited = item.fact_ids.map(id => facts.get(id))
    return cited.every(fact => typeof fact?.text === 'string' && fact.text.trim())
      ? { explanation: item.explanation, cited } : null
  }
  const perspective = observation(data.perspective)
  const counterargument = observation(data.counterargument)
  const blindSpots = Array.isArray(data.blind_spots) ? data.blind_spots.map(observation) : []
  const check = snapshot.catalog.conditions?.find(item => item.id === data.check_id)
  if (!perspective || !counterargument || !blindSpots.length || blindSpots.some(item => !item) ||
      (data.check_id !== null && !check?.text)) return null
  return { perspective, counterargument, blindSpots, check }
}
