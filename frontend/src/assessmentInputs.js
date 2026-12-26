import { savedMarketContext, structureSummary } from './reviewMarketContext.js'
import { classifiedInputs, savedClassification } from './evidenceClassification.js'
import { savedWeighting, signedPoints } from './assessmentWeighting.js'
import { guideLegend, guideRows } from './reviewDetails.js'

const factorNames = {
  two_closes_ema: 'Two closes vs EMA20',
  ema_sma: 'EMA20 vs SMA190',
  rsi_extreme: 'RSI14',
  momentum: 'Squeeze Momentum',
}

function savedFactors(snapshot) {
  const rules = snapshot.trade ? snapshot.rule_set : snapshot.rule_evaluation?.rule_set
  return Array.isArray(rules?.factors) ? rules.factors.filter(factor => factor?.id) : []
}

function factorRules(saved, momentum) {
  const text = value => typeof value === 'string' ? value.trim() : ''
  return Object.entries(factorNames).map(([id, fallback]) => {
    const rule = saved.find(factor => factor.id === id)
    return {
      id, name: text(rule?.name) || fallback, points: rule?.points,
      bullish: text(rule?.bullish), bearish: text(rule?.bearish),
      evidence: id === 'momentum' ? momentum : undefined,
    }
  })
}

// Older reviews can omit the independent perspective. Match the saved column
// order before nesting momentum so it keeps its own role for the active tab.
export function guideTable(review, snapshot, assessment) {
  const columns = ['strategy']
  if (review.result?.independent_review) columns.push('market')
  if (review.result?.overall_assessment) columns.push('overall')
  const inputs = guideRows(assessmentInputs(review, snapshot), columns.indexOf(assessment))
  const rows = inputs.map(([topic, description, [role], category]) => ({ topic, description, role, category }))
  const group = rows.find(row => row.topic === 'Four factors')
  const momentum = group && rows.find(row => row.topic === 'Momentum')
  if (group) group.factors = factorRules(savedFactors(snapshot), momentum)
  return { rows: rows.filter(row => row !== momentum), legend: guideLegend(inputs) }
}

// Describe the saved scoring method without copying prices, notes or results into the explanation.
export function assessmentInputs(review, snapshot) {
  const trade = Boolean(snapshot.trade)
  const factors = savedFactors(snapshot)
  const rsi = factors.find(factor => factor.id === 'rsi_extreme')
  const rsiLabel = rsi?.source === 'rsi14_sma14' ? 'RSI14 smoothed with SMA14' : 'RSI14'
  const momentum = factors.some(factor => factor.slowdown) ? 'Squeeze Momentum direction and pace' : 'Squeeze Momentum'
  const saved = savedClassification(review, snapshot)
  if (saved) return classifiedInputs(saved.groups, review, snapshot, rsiLabel, momentum)

  // Earlier reviews have a method guide but no per-review classification.
  const inputs = []
  const independent = review.result?.independent_review
  const hasOverall = Boolean(review.result?.overall_assessment)
  const atEntry = trade && snapshot.catalog?.readout?.hold_closes === 0
  function add(title, description, primary, market, overall) {
    const roles = [primary]
    if (independent) roles.push(market)
    if (hasOverall) roles.push(overall)
    inputs.push([title, description, roles])
  }
  const technical = atEntry ? 'Context' : 'Signal'
  add('Four factors', `Python scores completed H4 candles using two closes vs EMA20, EMA20 vs SMA190, ${rsiLabel}, and ${momentum}.`,
    technical, technical, technical)
  if (trade) {
    const expanded = snapshot.version === 'trade_coach_evidence_v8'
    add('Trade alignment', atEntry
      ? 'Until a new H4 candle closes, the coach uses the entry score and your reason for entering.'
      : expanded
        ? 'The latest H4 score sets alignment with your direction. The coach compares it with entry and the full trade-to-date average.'
        : 'The latest H4 score sets alignment with your direction. The coach compares it with the entry score, up to six recent closes and the trade-to-date average.',
    technical, technical, technical)
    if (expanded && !atEntry) {
      add('Score history', 'Up to 30 individual H4 scores and factor points, with detailed indicators for the latest six. Earlier closes are grouped into up to five summaries. Full-trade counts, streaks and factor changes show persistence.',
        'Context', 'Context', 'Context')
    }
    add('Trade premise', 'Your entry reasoning and notes, price, estimated pips, and any initial stop and target.',
      'Context', 'Context', 'Context')
  } else {
    const scores = review.score_context
    const session = snapshot.prior_session_context ? 'prior session' : 'session'
    const windows = [scores?.full && 'full setup', scores?.custom && 'custom range', session, 'latest completed H4'].filter(Boolean)
    add('Score windows', `The AI checks your proposed direction against the ${new Intl.ListFormat('en').format(windows)} scores.`,
      'Signal', 'Signal', 'Signal')
    if (scores?.history?.version === 1) {
      const scope = scores.full ? 'full setup' : session
      const earlier = scores.history.earlier_score_blocks?.length ? ' Earlier closes are grouped into up to five summaries.' : ''
      add('Score history', `The AI uses up to 30 individual H4 scores and factor points through capture, with detailed indicators for up to the latest six.${earlier} It compares alignment counts and streaks for the ${scope} and custom range, and tracks factor changes across the ${scope}.`,
        'Context', 'Context', 'Context')
    }
    add('Setup notes & plan', 'Your chart notes, reference price and any planned entry, stop, target and reward-to-risk ratio.',
      'Context', 'Context', 'Context')
  }
  add('Price action', 'Price near support and resistance, zone history and any rejection, breakout or retest rules met at the latest close.',
    technical, technical, technical)
  if (hasOverall && formingEvidence(snapshot)) {
    add('Forming H4 candle', 'Body, wicks, zone tests, developing indicators and a hypothetical bias at the captured price. These can qualify the overall assessment while confirmation is pending.',
      '—', '—', 'Context')
  }
  add('Scheduled events', 'When available, the calendar provides timing context only.', 'Timing', '—', 'Timing')
  if (independent?.market_read) {
    add('H4 structure', 'Confirmed swing highs and lows.', '—', 'Signal', 'Signal')
    if (savedMarketContext(review, snapshot)?.version === 'review_context_v2') {
      add('Structure details', 'Swing persistence and age, breaks of structure (BOS), changes of character (CHoCH) and possible consolidation. These checks share evidence with price action and add no extra points.',
        '—', 'Context', 'Context')
    }
    add('Daily & weekly', 'Direction from the last three complete closes on each timeframe.', '—', 'Signal', 'Signal')
    add('Volatility', 'H4 ATR14 compared with its prior average.', '—', 'Context', 'Context')
    add('Official releases', 'Fed and ECB decisions, U.S. inflation and jobs figures recorded by the cutoff.' +
      (independent.news_read ? '' : ' No verified result was available.'), '—', 'Context', 'Context')
  }
  if (independent) {
    add('Counterargument & blind spots', 'The AI applies general trading principles to question the premise and identify missing confirmation.',
      '—', 'Context', 'Context')
  }
  return inputs
}

export const overallLabels = {
  strongly_supported: 'Strongly supported', strongly_contradicted: 'Strongly contradicted', neutral: 'Neutral',
  supported: 'Supported', contradicted: 'Contradicted', mixed: 'Mixed evidence', insufficient_evidence: 'Insufficient evidence',
}

export function formingEvidence(snapshot) {
  const bar = snapshot.forming_candle
  if (!bar || (!snapshot.trade && snapshot.mode !== 'live') || bar.complete !== false ||
      !(Date.parse(bar.open_time) <= Date.parse(bar.as_of) && Date.parse(bar.as_of) < Date.parse(bar.scheduled_close)) ||
      Date.parse(bar.as_of) !== Date.parse(snapshot.cutoff_at) || !bar.indicators || !bar.if_closed_now ||
      !Array.isArray(bar.zone_reads) || ![bar.open, bar.low, bar.high, bar.last].every(Number.isFinite)) return null
  const zones = bar.zone_reads.filter(zone => zone.state !== 'no_test')
  const breaks = zones.filter(zone => zone.state === 'possible_break')
  const wicks = zones.filter(zone => zone.state === 'wick_back')
  const focus = breaks[0] ?? wicks[0]
  let headline = 'Forming H4 candle'
  if (breaks.length > 1) headline = `Possible breaks at ${breaks.length} zones`
  else if (breaks.length) headline = `Possible break ${focus.kind === 'support' ? 'below support' : 'above resistance'}`
  else if (wicks.length) headline = `${focus.kind === 'support' ? 'Dip below support' : 'Move above resistance'} retraced`
  return { bar, zones, headline, hasAlert: Boolean(focus), focus: focus ?? zones[0],
    alertZone: zones.length > 1 && breaks.length < 2 ? focus?.label : null }
}

function reviewFacts(review, snapshot) {
  return new Map([...snapshot.catalog.facts, ...(review.score_context?.facts ?? [])].map(fact => [fact.id, fact]))
}

// Keep examples local to this assessment, even when two saved ranges reuse a fact ID.
export function strategyCitations(review, snapshot) {
  const facts = reviewFacts(review, snapshot)
  function cited(ids, role) {
    if (!Array.isArray(ids)) return []
    return [...new Set(ids)].map(id => facts.get(id))
      .filter(fact => fact?.role === role && typeof fact.text === 'string' && fact.text.trim())
  }
  return { supporting: cited(review.result.supporting_facts, 'supports'),
    conflicting: cited(review.result.conflicting_facts, 'conflicts') }
}

export function overallEvidence(review, snapshot) {
  const item = review.result?.overall_assessment
  if (!item || !Object.hasOwn(overallLabels, item.verdict) || typeof item.explanation !== 'string' ||
      !item.explanation.trim() || !Array.isArray(item.fact_ids) || !item.fact_ids.length ||
      !Array.isArray(item.context_ids) || !item.context_ids.length) return null
  const independent = independentEvidence(review, snapshot)
  if (!independent) return null
  const market = savedMarketContext(review, snapshot)
  const forming = formingEvidence(snapshot)
  const readings = {
    counterargument: ['Counterargument', independent.counterargument.explanation],
    blind_spots: ['Blind spots', independent.blindSpots.map(spot => spot.explanation).join(' ')],
  }
  for (const [key, label] of [['structure', 'H4 swing structure'], ['daily', 'Daily closes'], ['weekly', 'Weekly closes']]) {
    if (market?.[key].direction) readings[key] = [label, market[key].direction]
  }
  if (market?.volatility) readings.volatility = ['H4 ATR14', market.volatility.atr_pips.toFixed(1) + ' pips']
  if (market?.version === 'review_context_v2') {
    readings.structure_detail = ['Structure details', structureSummary(market.structure)]
  }
  if (market?.newsRead) readings.news = ['Official releases', market.newsRead.explanation]
  if (forming) readings.forming = ['Forming H4', forming.headline + ' · Unconfirmed']
  const facts = reviewFacts(review, snapshot)
  const cited = item.fact_ids.map(id => facts.get(id))
  if (!cited.every(fact => typeof fact?.text === 'string' && fact.text.trim()) ||
      !item.context_ids.every(id => Object.hasOwn(readings, id))) return null
  const pending = snapshot.catalog.readout?.hold_closes === 0
  const weighting = savedWeighting(review, snapshot)
  if (!weighting && (review.prompt_version?.endsWith('_weighting') || review.prompt_version?.endsWith('_overrides') ||
      (snapshot.trade ? snapshot : review.score_context)?.weighting ||
      ['strongly_supported', 'strongly_contradicted', 'neutral'].includes(item.verdict))) return null
  const label = pending ? 'Awaiting H4 close' : overallLabels[item.verdict]
  const overrides = weighting?.overrides
  const adjusted = overrides && item.verdict !== weighting.verdict
  const opinion = item.second_opinion
  let advisory = null
  if (overrides && typeof opinion?.would_downgrade === 'boolean' &&
      (!opinion.would_downgrade || overrides.one_step) && typeof opinion.explanation === 'string' &&
      Array.isArray(opinion.fact_ids) && opinion.fact_ids.every(id => facts.get(id)?.text) &&
      Array.isArray(opinion.context_ids) && opinion.context_ids.every(id => ['structure', 'daily', 'weekly'].includes(id) && readings[id]) &&
      Array.isArray(opinion.rule_ids) && opinion.rule_ids.every(id => overrides.triggers.includes(id)) &&
      (opinion.fact_ids.length || opinion.context_ids.length || opinion.rule_ids.length)) {
    advisory = { ...opinion, hypothetical: opinion.would_downgrade ? overrides.one_step : weighting.verdict,
      facts: opinion.fact_ids.map(id => facts.get(id).text),
      readings: opinion.context_ids.map(id => readings[id].join(' · ')) }
  }
  return { verdict: item.verdict, tone: item.verdict.replace('strongly_', ''), weighting,
    adjusted, advisory,
    label: adjusted ? label + ' · Adjusted' : Number.isFinite(weighting?.score) ? label + ' · ' + signedPoints(weighting.score) + '/100' : label,
    classification: savedClassification(review, snapshot),
    explanation: item.explanation, cited, readings: item.context_ids.map(id => [...readings[id], id]) }
}

// A saved setup can have several assessments that reuse the same fact IDs for different ranges.
export function independentEvidence(review, snapshot) {
  const data = review.result?.independent_review
  if (!data) return null
  const facts = reviewFacts(review, snapshot)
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
