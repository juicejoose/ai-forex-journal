import { independentEvidence } from './assessmentInputs.js'
import { chartTime } from './marketChartData.js'
import { earlierEvidence, inputRows } from './reviewInputData.js'
import { savedMarketContext } from './reviewMarketContext.js'
import { matches } from './reviewScoreHistory.js'
import { zoneReactions } from './reviewZoneReactions.js'

const roles = {
  Support: ['supports'], Conflict: ['conflicts'], Context: ['context', 'missing'],
  'Change since entry': ['change'], Watch: ['watch'], Invalidation: ['invalidation'],
}
const schedule = e => e.scope === 'economic_calendar' || Object.hasOwn(e, 'economic_calendar')

function singleBar(e, snapshot) {
  const { trade, entry_score, rule_evaluation } = snapshot
  const entry = chartTime(trade?.entry_at)
  const through = chartTime(snapshot.data_through)
  const cutoff = chartTime(snapshot.cutoff_at)
  if (through === null || cutoff === null || through > cutoff) return
  const candles = rule_evaluation?.candles
  let candle, windowId
  if (trade && e.scope === 'entry') {
    candle = entry_score?.candle
    if (entry === null || chartTime(candle?.close_time) > entry ||
        (entry_score?.data_through && chartTime(entry_score.data_through) !== chartTime(candle?.close_time))) return
    windowId = 'entry'
  } else if (e.scope === 'latest' || (trade && e.scope === 'current_factor')) {
    candle = trade ? snapshot.latest : candles?.at(-1)
    if (chartTime(candle?.close_time) !== through || (e.result?.candle_id && e.result.candle_id !== candle.candle_id) ||
        (e.result?.open_time && !matches(e.result, candle))) return
    if (e.scope === 'current_factor' && (!e.result?.factor_id ||
        !candle.factors?.some(f => f.factor_id === e.result.factor_id))) return
    windowId = trade && through <= entry && matches(candle, entry_score?.candle) ? 'entry' : 'latest'
  } else if (trade && e.scope === 'recent') {
    candle = snapshot.recent_candles?.find(row => matches(row, e.result))
    if (entry === null || chartTime(candle?.close_time) <= entry) return
  } else if (!trade && e.candle_id && e.factor_id) {
    const source = candles?.filter(row => row.candle_id === e.candle_id)
    if (source?.length !== 1 || (e.result?.factor_id && e.result.factor_id !== e.factor_id)) return
    candle = source[0]
    if (!candle.factors?.some(f => f.factor_id === e.factor_id)) return
  } else return

  const { open_time, close_time } = candle ?? {}
  const start = chartTime(open_time), end = chartTime(close_time)
  if (start === null || end === null || end <= start || end > through || candle.complete === false) return
  return { ...(windowId && { windowId }), bar: { open_time, close_time } }
}

// A citation to a summary never singles out its underlying events or candles.
function location(group, id, e, review, snapshot) {
  if (group === 'contexts') {
    if (['structure_detail', 'news'].includes(id)) return { summary: id }
    if (['structure', 'daily', 'weekly', 'volatility', 'forming'].includes(id)) return { windowId: id }
  }
  if (group === 'rules') return id === 'critical_zone' ? { summary: id } : { windowId: 'override-' + id }
  if (group !== 'facts') return
  if (schedule(e)) return { summary: 'schedule' }
  if (e.zone?.id) return { windowId: 'zone-' + e.zone.id }
  if (e.pattern_event && zoneReactions(review, snapshot).matches.some(match => match.id === id)) {
    return { windowId: 'reaction-' + id }
  }
  if (!snapshot.trade && ['full', 'custom'].includes(e.score_window)) return { windowId: e.score_window }
  if (!snapshot.trade && e.scope === 'summary') return { windowId: 'session' }
  if (snapshot.trade && e.scope === 'full_trade') return { windowId: 'hold' }
  return singleBar(e, snapshot)
}

function validUse(row, label, review, snapshot, overall, newsRead) {
  const { group, role, id, detail } = row
  const e = detail?.evidence ?? {}
  if (group === 'facts' && schedule(e) && label !== 'Context') return false
  if (group === 'reports') return newsRead?.fact_ids.includes(id)
  if (group === 'premise' || group === 'proximity') {
    const check = review.result.premise_checks[Number(label.split(' ').at(-1)) - 1]
    const end = chartTime(detail.through)
    const entry = chartTime(snapshot.trade?.entry_at)
    return entry !== null && check?.window === detail.window && end !== null &&
      end <= chartTime(snapshot.cutoff_at) && (detail.window === 'at_entry'
        ? end <= entry : detail.window === 'since_entry' && end > entry)
  }
  if (label === 'Second opinion') {
    const field = group === 'rules' ? 'rule_ids' : group === 'facts' ? 'fact_ids' : 'context_ids'
    return overall?.advisory?.[field]?.includes(id) && !Object.hasOwn(e, 'reference') && !Object.hasOwn(e, 'unrealized')
  }
  if (label === 'Verdict explanation') {
    return group === 'facts' ? overall?.cited?.some(f => f.id === id) : overall?.readings?.some(r => r[2] === id)
  }
  if (label === 'Follow-up check') return ['watch', 'invalidation'].includes(role)
  if (label === 'Change since entry' && !snapshot.trade) return false
  return !roles[label] || roles[label].includes(role)
}

// Keep references scoped to the selected response and its own frozen catalog.
export function timelineCitations(review, snapshot, assessment, overall) {
  if (!review?.result || (review.status && review.status !== 'completed') ||
      !Array.isArray(snapshot?.catalog?.facts) || (assessment === 'overall' && !overall)) return []
  const sources = [snapshot.catalog.facts, snapshot.catalog.conditions, review.score_context?.facts, snapshot.premise_evidence]
  if (sources.some(list => list != null && (!Array.isArray(list) || list.some(item => !item)))) return []
  if (assessment === 'market' && !independentEvidence(review, snapshot)) return []
  const newsRead = assessment === 'market' && savedMarketContext(review, snapshot)?.newsRead
  const data = earlierEvidence(review, snapshot)
  if (!newsRead) data.market_context = undefined
  if (assessment !== 'overall') data.weighting = undefined
  const rows = inputRows(data, review.result, assessment).filter(row => row.here)
  const namespace = group => ({ related: 'contexts', proximity: 'premise' }[group] ?? group)
  const citations = []
  for (const row of rows) {
    const group = namespace(row.group)
    const { id, text } = row
    if (typeof text !== 'string' || !text.trim() ||
        (['facts', 'conditions', 'premise'].includes(group) && typeof row.detail.text !== 'string')) continue
    if (rows.some(other => other !== row && other.id === id && namespace(other.group) === group)) continue
    const uses = row.citations.filter(c => c.assessment === assessment &&
      validUse(row, c.label, review, snapshot, overall, newsRead)).map(c => c.label)
    if (!uses.length) continue
    citations.push({ group, id, text, uses, ...location(group, id, row.detail?.evidence ?? {}, review, snapshot) })
  }
  return citations
}
