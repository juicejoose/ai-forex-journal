import { strategyMethod } from './reviewDecision.js'
import { strategyCitations } from './assessmentInputs.js'
import { factorBadge, factorData } from './reviewFactorData.js'
import { netScoreDisplay, tradeReviewWindows } from './reviewScores.js'
import { hasZoneReactions, zoneReactions } from './reviewZoneReactions.js'
import { citedItems, displayFact, reviewStamp, savedReviewFacts } from './reviewDetails.js'
import { alignmentChange, premiseStatus } from './tradeCoach.js'
import { reviewCalendars } from './tradeEvents.js'
import { signedScore } from './tradeScores.js'
import { patternLabel, patternNames } from './setupPatterns.js'
import { savedZonePeriods } from './reviewZoneComparison.js'
import { priceBeforeEntry } from './reviewPrices.js'

const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')
const readings = { close: 'Close', ema20: 'EMA20', sma190: 'SMA190', rsi14: 'RSI14',
  rsi14_sma14: 'RSI MA', momentum: 'Momentum' }

function factorNodes(review, snapshot) {
  const saved = factorData(review, snapshot)
  const rules = snapshot.rule_set ?? snapshot.rule_evaluation?.rule_set
  const row = saved?.row
  const net = netScoreDisplay(row)?.net
  const nodes = []
  const definitions = rules?.factors?.filter(rule => rule?.name && (rule.bullish || rule.bearish)) ?? []
  if (definitions.length) {
    nodes.push({ id: 'factor-rules', title: 'Strategy rules', target: 'inputs', subsection: 'guide',
      summary: count(definitions.length, 'factor') + (rules.max_points ? ' · Up to ' + rules.max_points + ' points' : ''),
      value: rules.version ? 'v' + rules.version : undefined,
      rows: definitions.map(rule => [rule.name + (Number.isFinite(rule.points) ? ' · ' + count(rule.points, 'pt') : ''),
        [rule.bullish && 'Bullish · ' + rule.bullish, rule.bearish && 'Bearish · ' + rule.bearish].filter(Boolean).join('\n')]) })
  }
  const rows = (row?.factors ?? []).map(factor => {
    const evidence = (factor.evidence ?? []).map(item => {
      const values = Object.entries(item.values ?? {}).filter(([, n]) => Number.isFinite(n))
        .map(([key, n]) => (readings[key] ?? key) + ' ' + n.toFixed(key.startsWith('rsi') ? 2 : 5))
      return values.length && reviewStamp(item.close_time) + ' · ' + values.join(' · ')
    })
    return [factor.name + ' · ' + factorBadge(factor), [factor.reason, ...evidence].filter(Boolean).join('\n')]
  })
  if (row) rows.push(['Closed', reviewStamp(row.close_time)])
  return [...nodes, { id: 'factor-net', title: saved?.label ?? 'H4 score', target: row ? 'factors' : 'inputs',
    subsection: row ? undefined : 'evidence',
    value: signedScore(net), tone: net > 0 ? 'positive' : net < 0 ? 'negative' : undefined,
    summary: Number.isFinite(row?.bullish_points) && Number.isFinite(row?.bearish_points)
      ? row.bullish_points + ' bullish − ' + row.bearish_points + ' bearish'
      : row ? 'Bullish points minus bearish points' : 'No verified breakdown at this cutoff',
    rows: rows.length ? rows : [['Saved readings', 'Individual factor results are unavailable for this review.']] }]
}

function scoreWindows(review, snapshot, windows) {
  const trade = Boolean(snapshot.trade)
  const scores = windows ?? (trade ? tradeReviewWindows(snapshot) : [])
  const rows = scores.map(([name, score]) => [name, netScoreDisplay(score)
    ? signedScore(score.net_score) + (score.candle_count ? ' · ' + count(score.candle_count, 'H4 close') : '')
    : 'Unavailable'])
  if (!rows.length) return null
  const history = review.score_context?.history
  const run = trade ? review.hold_alignment?.latest_run : history?.alignment?.latest_run
  const recent = trade ? snapshot.recent_candles : history?.recent_candles
  const blocks = trade ? snapshot.catalog?.readout?.earlier_score_blocks : history?.earlier_score_blocks
  if (recent?.length) rows.push(['Score history', count(recent.length, 'individual score') +
    (blocks?.length ? ' · ' + count(blocks.length, 'earlier group') : '')])
  const change = trade && alignmentChange(snapshot)
  if (change) rows.push(['Alignment since entry', change])
  if (run) rows.push(['Latest run', count(run.count, 'H4 close') + ' · ' + run.status])
  rows.push(['Candle selection', trade
    ? 'Entry uses the last completed H4 at entry. The trade average gives equal weight to closes after entry through the cutoff.'
    : 'These saved windows overlap. The AI compares their scores without adding them together.'])
  return { id: 'score-windows', title: trade ? 'Changes since entry' : 'Score windows',
    target: trade ? 'changes' : 'range', summary: scores.map(([name]) => name).join(' · '), rows }
}

function priceAction(review, snapshot, method) {
  if (!hasZoneReactions(review, snapshot)) return null
  const zones = snapshot.zones ?? Object.values(review.score_context.zone_reviews)
  const { matches, message, partial } = zoneReactions(review, snapshot)
  const rules = zones.find(z => z.patterns?.rules)?.patterns.rules
  const rows = matches.map(m => [m.label, patternLabel(m.event) + ' · ' + m.role])
  if (message) rows.push(['At the close', message])
  for (const [key, label] of [['rejection', 'Rejection'], ['breakout', 'Breakout'], ['retest', 'Held retest'], ['invalidation', 'Invalidation']]) {
    if (rules?.[key]) rows.push([label, rules[key]])
  }
  rows.push(['History', 'Earlier visits and proximity alone cannot confirm a reaction at this close.'])
  if (partial) rows.push(['Coverage', 'Some zones have incomplete history.'])
  return { id: 'zone-action', title: 'Price action', target: 'reactions',
    summary: method.priceAction ?? (matches.length ? count(matches.length, 'current reaction') : partial ? 'Limited zone history' : message),
    value: count(zones.length, 'zone'), rows }
}

function zoneHistory(review, snapshot) {
  const trade = Boolean(snapshot.trade)
  const zones = trade ? (snapshot.catalog?.facts ?? []).map(f => f.evidence?.zone).filter(z => z?.patterns?.windows)
    : Object.values(review.score_context?.zone_reviews ?? {})
  if (!zones.length) return null
  const rows = zones.flatMap(zone => {
    const visits = zone.history?.visit_count
    const level = [zone.kind, zone.lower && zone.upper && zone.lower + '–' + zone.upper,
      Number.isInteger(visits) ? count(visits, 'observed visit') : 'Visit history unavailable']
    const periods = zone.patterns?.windows ? savedZonePeriods(zone, trade) : []
    return [[zone.label ?? zone.id, level.filter(Boolean).join(' · ')], ...periods.map(period => {
      const events = Object.entries(patternNames).filter(([key]) => period.counts?.[key] > 0)
        .map(([key, label]) => label + ' ' + period.counts[key])
      return [period.name, period.eligible_closes && period.counts
        ? count(period.eligible_closes, 'eligible close') + ' · ' + (events.join(' · ') || 'No matches')
        : 'No eligible closes']
    })]
  })
  rows.push(['Timing', 'A close exactly at ' + (trade ? 'entry' : 'the range start') +
    ' belongs to the earlier period. Each pattern counts when confirmed. Visits add no points.'])
  return { id: 'zone-history', title: 'Zone history', target: 'zones', rows,
    summary: trade ? 'Through entry and since entry' : 'Before and within the saved range' }
}

function planContext(review, snapshot) {
  const { trade, trade_plan: plan, reference_price: price } = snapshot
  const rows = [[trade ? 'Entry' : 'Planned entry', trade?.entry_price ?? plan?.entry_price],
    ['Initial stop', trade?.initial_stop_loss ?? plan?.stop_loss],
    ['Initial target', trade?.initial_take_profit ?? plan?.take_profit],
    ['Reward / risk', plan?.reward_to_risk_display], ['Entry reasoning', trade?.entry_reason],
    ['Observations', trade?.entry_observations ?? snapshot.entry?.observations],
    ['Review notes', snapshot.review_observations]].filter(([, value]) => value != null && value !== '')
    .map(([label, value]) => [label, String(value)])
  if (Number.isFinite(price?.value)) rows.push(['Reference', price.value.toFixed(5) + ' · ' + reviewStamp(price.time)])
  if (priceBeforeEntry(snapshot)) rows.push(['Estimated result', 'Unavailable. The reference price predates entry.'])
  else if (snapshot.unrealized?.pips != null) rows.push(['Estimated result', snapshot.unrealized.pips + ' pips before spread and fees. This does not grade the entry.'])
  for (const { title, calendar } of reviewCalendars(review, snapshot)) {
    rows.push(['Calendar · ' + title, count(calendar.data.upcoming.length, 'saved upcoming event') + ' · Timing only'])
  }
  return rows.length && { id: 'plan', title: trade ? 'Trade context' : 'Setup context', target: 'context',
    summary: trade ? 'Recorded entry and review inputs' : plan ? 'Proposed plan · No assumed fill' : 'Market setup · No assumed fill', rows }
}

function interpretation(review, snapshot, method) {
  const { result } = review
  const trade = Boolean(snapshot.trade)
  const checks = result.premise_checks ?? []
  const facts = savedReviewFacts(review, snapshot)
  const cited = (ids, label, source = facts) => citedItems(ids, source).map(f => [label + ' · ' + f.id, displayFact(f.text)])
  const { supporting, conflicting } = snapshot.catalog?.facts
    ? strategyCitations(review, snapshot) : { supporting: [], conflicting: [] }
  const support = [...supporting.map(f => ['Support · ' + f.id, displayFact(f.text)]),
    ...conflicting.map(f => ['Conflict · ' + f.id, displayFact(f.text)])]
  const context = [...cited(result.change_facts, 'Change'), ...cited(result.context_facts, 'Context')]
  const watch = [...cited(result.watch_conditions, 'Watch', snapshot.catalog?.conditions),
    ...cited(result.invalidation_conditions, 'Invalidation', snapshot.catalog?.conditions)]
  const rows = [['Summary', result.summary ?? result.explanation], ['Main concern', result.main_concern],
    ['Score comparison', result.score_comparison], ['Zone comparison', result.zone_comparison]].filter(([, text]) => text)
  if (!trade || method.source === 'Earlier AI assessment') rows.unshift([method.source, method.rule])
  if (method.detail) rows.push(['How to read it', method.detail])
  return [
    checks.length && { id: 'premise-checks', title: 'Entry premise', target: 'premise',
      summary: count(checks.length, 'claim') + ' checked against saved evidence',
      rows: checks.map(c => [(premiseStatus[c.status] ?? c.status) + (c.window === 'at_entry' ? ' · At entry' : ' · Since entry'),
        '“' + c.excerpt + '” ' + c.explanation]) },
    rows.length && { id: 'interpretation', title: trade ? 'Trade interpretation' : 'Setup interpretation',
      summary: method.label, rows, target: result.overall_assessment ? 'strategy' : 'overview' },
    support.length && { id: 'citations', title: 'Support & conflict', target: 'support', summary: count(support.length, 'cited fact'), rows: support },
    context.length && { id: 'cited-context', title: trade ? 'Changes & context' : 'Setup observations',
      target: result.change_facts?.length ? 'changes' : 'context', summary: count(context.length, 'cited fact'), rows: context },
    watch.length && { id: 'watch-checks', title: 'Watch & invalidation', target: 'watch',
      summary: count(watch.length, 'possible future check'), rows: watch },
  ].filter(Boolean)
}

export function strategyTree({ review, snapshot, windows }) {
  const method = strategyMethod(review, snapshot)
  return { title: snapshot.trade ? 'Trade assessment' : 'Setup assessment', summary: method.label,
    guide: {
      calculation: snapshot.trade && method.source !== 'Earlier AI assessment'
        ? method.rule
        : 'Python scores the four factors on completed H4 candles. Positive nets are bullish and negative nets are bearish.',
      interpretation: snapshot.trade
        ? 'The AI checks your entry reasoning against the saved evidence and explains any change in alignment.'
        : 'The AI checks your proposed direction against the strategy scores and zone reactions to choose a setup label.',
    },
    calculation: [...factorNodes(review, snapshot), scoreWindows(review, snapshot, windows),
      priceAction(review, snapshot, method), zoneHistory(review, snapshot), planContext(review, snapshot)].filter(Boolean),
    interpretation: interpretation(review, snapshot, method) }
}
