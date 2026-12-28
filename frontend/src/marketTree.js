import { displayFact, marketAssessmentName, reviewStamp } from './reviewDetails.js'
import { ageLabel, breakName } from './reviewMarketContext.js'
import { netScoreDisplay } from './reviewScores.js'
import { signedScore } from './tradeScores.js'

const trend = value => ({ rising: 'Rising', falling: 'Falling', mixed: 'Mixed' })[value] ?? 'Unavailable'
const prices = (rows, key) => rows.map(p => p[key].toFixed(5)).join(' → ') || 'No complete readings'
const pips = n => Number.isFinite(n) ? n.toFixed(1) + ' pips' : 'Unavailable'

function marketEvidence({ structure, daily, weekly, volatility, news, version }) {
  const { bars, highs, lows, persistence, breaks, range_check: check } = structure
  const refined = version === 'review_context_v2'
  const latest = breaks?.at(-1)
  const reports = news?.reports ?? []
  const nodes = [{
    id: 'swings', title: 'Confirmed swings', target: 'structure', value: trend(structure.direction),
    summary: Number.isInteger(bars) ? bars + ' completed H4 candles' : 'Saved H4 highs and lows',
    rows: [
      ['Confirmation', 'A high or low must beat both neighbors on each side. Confirmation comes two closes later.'],
      ['Swing highs', prices(highs, 'price')], ['Swing lows', prices(lows, 'price')],
      ['Direction', 'Both pairs must rise or both must fall. Disagreement or equality is mixed. Missing pairs leave direction unknown.'],
    ],
  }]
  if (refined) {
    nodes[0].rows.push(['Persistence', persistence
      ? persistence.strength + ' · ' + persistence.high_steps + ' high steps and ' + persistence.low_steps + ' low steps.'
      : 'No matching trend sequence.'],
    ['Repetition', 'The shorter run sets the label. One step is emerging, two established and three or more persistent.'])
    nodes.push({
      id: 'breaks', title: 'Structural breaks', target: 'structure',
      summary: latest ? breakName(latest) + ' ' + ageLabel(latest.bars_ago) : 'No classified break in this window',
      rows: [
        ['Trigger', 'With a known prior trend, the first completed H4 close beyond a confirmed swing qualifies. Wicks and equality do not count.'],
        ['BOS', 'A break of structure continues the prior direction.'],
        ['CHoCH', 'A change of character challenges that direction. A reversal remains unconfirmed.'],
        ...breaks.map(event => [breakName(event) + ' ' + ageLabel(event.bars_ago),
          event.close.toFixed(5) + ' beyond ' + event.level.toFixed(5) + ' · ' + reviewStamp(event.break_close)]),
      ],
    })
  }
  nodes.push({
    id: 'volatility', title: 'Volatility & range', target: 'volatility',
    summary: 'ATR14 · ' + pips(volatility?.atr_pips),
    rows: [
      ['Movement size', 'Wilder ATR14 measures the typical H4 range. It cannot establish direction.'],
      ['Prior 20 ATRs', pips(volatility?.prior_mean_pips) + (Number.isFinite(volatility?.ratio) ? ' · Current ' + volatility.ratio.toFixed(2) + '× the mean.' : '')],
      ...(check ? [['Six candles', 'The high–low span was ' + pips(check.range_pips) + ' versus twice the preceding ATR at ' + pips(check.limit_pips) + '.'],
        ['Range test', check.possible_range ? 'Possible consolidation.' : 'Above the threshold. A trend remains unconfirmed.']] : []),
    ],
  }, {
    id: 'higher', title: 'Daily & weekly', target: 'higher',
    summary: 'Daily ' + trend(daily.direction).toLowerCase() + ' · Weekly ' + trend(weekly.direction).toLowerCase(),
    rows: [
      ['Daily closes', prices(daily.periods, 'close')], ['Weekly closes', prices(weekly.periods, 'close')],
      ['Periods', 'Days end at 5 PM New York time. Weeks require every scheduled H4 candle.'],
      ['Direction', 'Three complete closes must rise or fall strictly. Otherwise direction is mixed or unavailable.'],
    ],
  }, {
    id: 'releases', title: 'Official releases', target: 'releases',
    summary: reports.length ? reports.length + (reports.length === 1 ? ' verified report' : ' verified reports') : 'No verified reports at cutoff',
    rows: [
      ['Coverage', (news?.days ? news.days + ' days · ' : '') + 'Fed, ECB, US inflation and jobs. Sources can have gaps or revisions.'],
      ...reports.map(report => [report.title, report.result]),
      ['Limits', 'Published figures alone cannot establish a surprise, price reaction or cause.'],
    ],
  })
  return nodes
}

function interpretation(independent, market) {
  if (!independent) return [{
    id: 'missing-review', title: marketAssessmentName, summary: 'Saved citations unavailable',
    rows: [['Evidence', 'The saved interpretation could not be verified.']], target: 'record',
  }]
  const { perspective, counterargument, blindSpots, check } = independent
  const citations = item => item.cited.map(fact => [fact.id, displayFact(fact.text)])
  const nodes = [{
    id: 'perspective', title: marketAssessmentName, target: 'market', subsection: 'evidence',
    summary: 'Signal overlap and confirmation',
    rows: [
      ['Interpretation', perspective.explanation], ...citations(perspective),
      ['Boundary', 'The AI can use general principles to explain indicator lag and shared price inputs. Every market observation must come from the saved review. Later candles and live news are excluded.'],
    ],
  }]
  if (market) nodes.push({
    id: 'market-read', title: 'Market interpretation', target: 'structure', summary: 'Structure, timeframes and volatility',
    rows: [['Market read', market.marketRead],
      ...(market.newsRead ? [['Release context', market.newsRead.explanation]] : [])],
  })
  nodes.push({
    id: 'challenge', title: 'Counterargument', target: 'challenge',
    summary: blindSpots.length + (blindSpots.length === 1 ? ' blind spot' : ' blind spots') + (check ? ' · Follow-up saved' : ''),
    rows: [
      ['Challenge', counterargument.explanation], ...citations(counterargument),
      ...blindSpots.map((spot, index) => ['Blind spot ' + (index + 1), spot.explanation + ' · ' + spot.cited.map(f => f.id).join(', ')]),
      ...(check ? [['Future check', displayFact(check.text)]] : []),
      ['Influence', 'This perspective can inform the Overall explanation without casting a separate vote.'],
    ],
  })
  return nodes
}

export function marketTree({ snapshot, market, independent, windows = [] }) {
  const trade = Boolean(snapshot.trade)
  const calculation = [{
    id: 'cross-check', title: 'Strategy cross-check', target: 'factors',
    summary: trade ? 'Entry premise, hold history and zones' : 'Proposed direction, ranges and zones',
    rows: [
      ...windows.map(([label, score]) => [label, signedScore(netScoreDisplay(score)?.net)]),
      ['Four factors', 'The AI compares the saved strategy readings and zone evidence with the wider market. These readings can share the same price inputs.'],
    ],
  }]
  if (market) calculation.push(...marketEvidence(market))
  else calculation.push({ id: 'missing-market', title: 'Market evidence', target: 'record',
    summary: 'No verified market snapshot', rows: [['Coverage', 'The saved review has no verifiable market context at its cutoff.']] })
  return { title: marketAssessmentName, summary: 'Unscored second opinion',
    guide: {
      calculation: market
        ? 'Python measures H4 swings, daily and weekly direction, and volatility through the last completed close.'
        : 'Only the saved strategy evidence is available. This review lacks verified market readings.',
      interpretation: independent
        ? 'The AI tests the opposite case and flags missing confirmation. This perspective adds no points.'
        : 'The independent explanation could not be verified against its saved citations.',
    },
    calculation, interpretation: interpretation(independent, market) }
}
