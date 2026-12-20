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
  return inputs
}
