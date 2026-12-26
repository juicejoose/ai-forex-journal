import { addTradeWindows, entryPosition } from './tradeCoachTimeline.js'
import { formingEvidence } from './assessmentInputs.js'
import { chartTime, validCandle } from './marketChartData.js'
import { breakName, savedMarketContext } from './reviewMarketContext.js'
import { addHistoryWindows, scoreHistory } from './reviewScoreHistory.js'
import { zonePriceBand } from './ZoneBands.js'

const h4 = 4 * 3600

// Only read the frozen snapshot. The main chart can have refreshed prices and later bars.
function savedPrices(snapshot, through) {
  const market = snapshot.market_data
  const source = snapshot.source_candles ?? [
    ...(market?.chart_context?.candles ?? []), ...(market?.candles ?? []),
  ]
  if (!Array.isArray(source)) return []
  const earlier = snapshot.trade ? snapshot.earlier_zone_candles : null
  const prices = Array.isArray(earlier) ? earlier.concat(source) : source
  const rows = prices.filter(row => row?.complete !== false && validCandle(row) &&
    chartTime(row.close_time) <= through && chartTime(row.close_time) - chartTime(row.open_time) === h4)
  if (chartTime(rows.at(-1)?.close_time) !== through ||
    rows.some((row, index) => index && chartTime(row.open_time) < chartTime(rows[index - 1].close_time))) return []
  return rows
}

function addSetupWindows(snapshot, scores, add) {
  const sessionName = snapshot.prior_session_context ? 'Prior session' : 'Session'
  const sessionDetail = snapshot.prior_session_context
    ? 'No H4 candle had closed in the new session. The assessment used the previous completed session.'
    : 'Python supplied the session score and the four factor results for each completed H4 candle.'
  if (scores) {
    add('full', 'Full setup', scores.full, 'The broadest four-factor average covers the earlier H4 candles and the saved session.')
    add('custom', 'Custom range', scores.custom, 'Python averaged the scores from your saved start through the last completed H4.')
    add('session', sessionName, scores.session, sessionDetail)
    add('latest', 'Latest H4', scores.latest, 'The most recent completed H4 provides the latest four-factor reading and confirmed zone checks.')
  } else {
    // Older reviews predate selectable ranges. Only show the saved session evidence.
    const session = snapshot.rule_evaluation?.candles
    if (session?.length) {
      const end = session.at(-1).close_time
      add('session', sessionName, { start: session[0].open_time, end, candle_count: session.length, complete: true }, sessionDetail)
      add('latest', 'Latest H4', { start: session.at(-1).open_time, end, candle_count: 1, complete: true },
        'The last completed candle in the saved session.')
    }
  }
}

// Mark the pivot itself, only after its confirmation candle is in the frozen window.
function swingMarkers(structure, bars) {
  const markers = []
  const index = new Map(bars.map((row, i) => [chartTime(row.close_time), i]))
  function confirmed(time, stamp, key, price) {
    const i = index.get(chartTime(time))
    return i >= 2 && bars[i][key] === price && index.get(chartTime(stamp)) === i + 2
  }
  for (const key of ['high', 'low']) {
    for (const point of structure[key + 's']) {
      if (!confirmed(point.candle_close, point.confirmed_at, key, point.price)) continue
      const bar = bars[index.get(chartTime(point.candle_close))]
      markers.push({ time: chartTime(bar.open_time), shape: 'circle', color: '#568be0',
        position: key === 'high' ? 'aboveBar' : 'belowBar' })
    }
  }
  const event = structure.breaks.at(-1)
  if (event) {
    const up = event.direction === 'up'
    const bar = bars[index.get(chartTime(event.break_close))]
    if (bar?.close === event.close && confirmed(event.swing_close, event.confirmed_at, up ? 'high' : 'low', event.level)) {
      markers.push({ time: chartTime(bar.open_time), shape: 'square', color: '#a274df',
        position: up ? 'aboveBar' : 'belowBar' })
    }
  }
  return markers.sort((a, b) => a.time - b.time)
}

export function assessmentTimeline(review, snapshot, assessment = 'overall') {
  const trade = snapshot.trade
  const entered = chartTime(trade?.entry_at)
  const through = chartTime(snapshot.data_through)
  const cutoff = chartTime(snapshot.cutoff_at)
  if (through === null || cutoff === null || through > cutoff) return null
  if (trade && (entered === null || entered > cutoff)) return null
  const closed = savedPrices(snapshot, through)
  if (!closed.length) return null
  const scores = review.score_context
  const opens = new Map(closed.map((row, index) => [chartTime(row.open_time), index]))
  const closes = new Map(closed.map((row, index) => [chartTime(row.close_time), index]))
  const windows = []
  const missing = []

  // Match both ends and the saved count. A weekend is a gap in time, not extra candles.
  function add(id, label, window, detail, context = false, zone = null, markers = undefined) {
    if (!window) return
    const first = opens.get(chartTime(window.start)) ?? -1
    const last = closes.get(chartTime(window.end)) ?? -1
    if (first < 0 || last < first ||
        (!context && (!Number.isInteger(window.candle_count) || window.complete !== true ||
          (id !== 'entry' && last !== closed.length - 1))) ||
        (window.candle_count != null && window.candle_count !== last - first + 1)) {
      missing.push(label)
      return
    }
    windows.push({ id, label, first, last, detail, context, band: zone && zonePriceBand(zone), markers })
  }

  let setupHistory = null
  if (trade) addTradeWindows(snapshot, closed, add, missing)
  else {
    addSetupWindows(snapshot, scores, add)
    const history = scores?.history
    if (history?.version === 1) {
      const scope = scores.full ?? scores.session
      const n = history.alignment?.total
      const rows = closed.slice(-n)
      if (Number.isInteger(n) && n > 0 && n === rows.length && n === scope?.candle_count &&
          chartTime(scope.start) === chartTime(rows[0].open_time) && chartTime(scope.end) === through) {
        setupHistory = scoreHistory(snapshot, rows, history.recent_candles, history.earlier_score_blocks)
      }
      if (setupHistory) addHistoryWindows(setupHistory, rows, add)
      else missing.push('Score history')
    }
  }

  const market = assessment === 'strategy' ? null : savedMarketContext(review, snapshot)
  const count = market?.structure.bars
  if (Number.isInteger(count) && count > 0) {
    const markers = market.version === 'review_context_v2' ? swingMarkers(market.structure, closed.slice(-count)) : []
    const labels = [
      markers.some(m => m.shape === 'circle') && 'Dots mark confirmed swing highs and lows.',
      markers.some(m => m.shape === 'square') && 'The square marks the latest break (' + breakName(market.structure.breaks.at(-1)) + ').',
    ].filter(Boolean)
    add('structure', 'H4 structure', { start: closed.at(-count)?.open_time, end: snapshot.data_through, candle_count: count },
      labels.length ? labels.join(' ') : 'Python checked for confirmed swing highs and lows in this window. They add no strategy points.',
      true, null, markers)
  }
  const zones = trade
    ? (snapshot.catalog?.facts ?? []).map(fact => fact.evidence?.zone).filter(zone => zone?.patterns?.windows)
    : Object.values(scores?.zone_reviews ?? {})
  for (const zone of zones) {
    const history = zone.history
    if (!history?.coverage_start) continue
    const retrospective = trade && (snapshot.zone_source === 'review_annotations' ||
      ['entry_correction', 'trade_edit'].includes(zone.provenance))
    add('zone-' + zone.id, zone.label, { start: history.coverage_start, end: history.coverage_end },
      (history.status === 'partial_history' ? 'Partial history. ' : '') +
      (retrospective ? 'This level was added or corrected later. ' : '') +
      (trade ? 'The coach received ' + zone.kind + ' visits and patterns grouped by closes through entry and after entry.'
        : 'The assessment compared visits and patterns at this ' + zone.kind + ' zone before and during the saved custom range.'), true, zone)
  }
  if (!windows.length) return null

  const offset = Math.min(...windows.map(item => item.first))
  const candles = closed.slice(offset)
  const rows = windows.map(item => {
    const first = item.first - offset, last = item.last - offset
    // Restrict the price band to the same saved history as the highlighted H4 candles.
    const band = item.band && { ...item.band, start: first, end: last }
    return { ...item, first, last, band }
  })
  const bar = assessment === 'overall' && review.result?.overall_assessment && formingEvidence(snapshot)?.bar
  if (bar && chartTime(bar.open_time) >= through && validCandle({ ...bar, close_time: bar.scheduled_close, close: bar.last })) {
    const index = candles.length
    candles.push({ ...bar, close_time: bar.as_of, close: bar.last })
    rows.push({ id: 'forming', label: 'Forming H4', first: index, last: index, context: true,
      detail: 'The overall assessment could use this partial candle up to the cutoff. It earned no points and cannot confirm a zone pattern.' +
        (bar.overlaps_entry ? ' Part of it formed before entry.' : '') })
  }
  return { candles, rows, missing, through, cutoff, entered, setupHistory,
    entryPosition: trade ? entryPosition(candles, entered) : null }
}
