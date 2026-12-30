import { componentNames, overrideNames } from './assessmentWeighting.js'
import { reviewStamp } from './reviewDetails.js'
import { scoreHistory } from './reviewScoreHistory.js'

// Record keys can be reordered when the database serializes a saved review.
// The values and array order must still match the selected attempt.
function sameRecord(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameRecord(a[key], b[key]))
}

export const windowNames = { full: 'Full setup', custom: 'Custom range', session: 'Session', latest: 'Latest H4' }

export function savedWindows(context) {
  if (!context) return
  const entries = ['source', ...Object.keys(windowNames), 'history']
    .filter(key => Object.hasOwn(context, key)).map(key => [key, context[key]])
  return entries.length ? Object.fromEntries(entries) : undefined
}

export function matchingCalculations(data, review, snapshot) {
  const source = snapshot.trade ? snapshot : review.score_context
  const windows = !snapshot.trade && savedWindows(source)
  const overlaps = (a, b) => a == null || b == null || sameRecord(a, b)
  return overlaps(data.weighting, source?.weighting) &&
    (snapshot.trade
      ? overlaps(data.readout, snapshot.catalog?.readout) && overlaps(data.trade_revision, snapshot.trade_revision) &&
        overlaps(data.trade?.entry_at, snapshot.trade.entry_at) && overlaps(data.trade?.direction, snapshot.trade.direction)
      : overlaps(data.direction, snapshot.entry?.direction) && overlaps(data.score_windows, windows))
}

// Match the request's individual scores to the frozen candles. Prices only
// establish the time window. They never supply missing scores or indicators.
export function capturedHistory(data, snapshot) {
  const trade = Boolean(snapshot.trade)
  const windows = data.score_windows
  const history = trade ? data.readout : windows?.history
  if (!history) return null
  const count = trade ? history.hold_closes : history.alignment?.total
  if (!Number.isInteger(count) || count <= 0) return null
  let rows, recent
  if (trade) {
    rows = snapshot.full_trade?.candles
    recent = recentTradeScores(data)
    if (!(Date.parse(rows?.[0]?.close_time) > Date.parse(snapshot.trade.entry_at))) return null
  } else {
    const scope = windows.full ?? windows.session
    if (history.version !== 1 || count !== scope?.candle_count || !Array.isArray(snapshot.source_candles)) return null
    rows = snapshot.source_candles.filter(row => row?.complete !== false &&
      Date.parse(row.close_time) <= Date.parse(snapshot.data_through)).slice(-count)
    if (Date.parse(rows[0]?.open_time) !== Date.parse(scope.start) ||
        Date.parse(scope.end) !== Date.parse(snapshot.data_through)) return null
    recent = history.recent_candles
  }
  return rows?.length === count ? scoreHistory(snapshot, rows, recent, history.earlier_score_blocks) : null
}

const dates = (start, end) => [start, end, start && reviewStamp(start), end && reviewStamp(end)].join(' ')
const recentTradeScores = data => (data.facts ?? []).filter(f => f.evidence?.scope === 'recent').map(f => f.evidence.result)

// Calculations have no fact IDs. Their placement and search terms must not
// create citations, even when a related window or rule was explicitly cited.
export function calculationRows(data, assessment, overall) {
  const rows = []
  function add(calc, topic, text, detail, terms = []) {
    rows.push({ group: 'calculations', calc, topic, text, detail, terms: terms.join(' '),
      id: null, citations: [], here: false })
  }
  const weighting = overall?.weighting
  if (weighting && sameRecord(data.weighting, weighting)) {
    const { components, overrides } = weighting
    add('weighting', 'Weighted periods', 'Overall score · Components and period allocations', weighting,
      ['weighting coverage points base applied weight', ...components.map(c =>
        [c.key, componentNames[c.key], dates(c.start, c.end), ...(c.fact_ids ?? [])].join(' '))])
    if (overrides) {
      const status = overrides.triggers.length ? 'Matched rules and saved inputs' : 'No rule triggered'
      add('checks', 'Recent H4 scores', 'Overall override checks · ' + status, weighting,
        [...Object.values(overrideNames), ...overrides.recent.map(r => dates(null, r.close_time)),
          ...overrides.critical_zones.map(z => z.id)])
    }
  }
  const rules = data.rule_set ?? data.strategy
  if (Array.isArray(rules?.factors) && rules.factors.length) add('ruleset', 'Four factors', 'Saved four-factor rules and point limits', rules,
    [rules.name, rules.id, ...rules.factors.map(f => f.name)])
  const windows = data.score_windows
  if (windows && Object.keys(windowNames).some(key => windows[key])) {
    const { full, custom, session, latest, source } = windows
    add('windows', 'Score windows', 'Setup score comparison · Overlapping H4 windows',
      { full, custom, session, latest, source }, Object.entries(windowNames).filter(([key]) => windows[key])
        .map(([key, name]) => name + ' ' + dates(windows[key].start, windows[key].end)))
  }
  const readout = data.readout
  if (readout) {
    const { strategy_alignment, market_net_score, hold_closes, price_action } = readout
    add('alignment', 'Four factors', 'Trade alignment at the cutoff', { strategy_alignment, market_net_score, hold_closes })
    if (price_action) add('price', 'Price action', 'Trade price action and zone coverage', price_action)
  }
  const history = readout ?? windows?.history
  if (windows?.history || readout?.hold_alignment || readout?.earlier_score_blocks?.length || readout?.factor_history?.length) {
    const scope = readout ? 'Trade' : 'Setup'
    const recent = readout ? recentTradeScores(data) : history.recent_candles
    add('history', 'Score history', scope + ' score history · H4 closes, alignment and factor changes', history,
      ['streaks earlier summaries', ...(recent ?? []).map(c => c?.candle_id + ' ' + dates(c?.open_time, c?.close_time)),
        ...(history.earlier_score_blocks ?? []).map(b => dates(b.first_close, b.last_close))])
  }
  if (assessment === 'overall' && data.overall_basis?.limitation) {
    add('limit', 'Counterargument & blind spots', 'Overall assessment limitation', { limitation: data.overall_basis.limitation })
  }
  return rows
}
