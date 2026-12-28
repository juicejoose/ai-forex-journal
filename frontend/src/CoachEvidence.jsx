import { useState } from 'react'
import { formingEvidence, overallEvidence } from './assessmentInputs.js'
import { displayFact, reviewStamp } from './reviewDetails.js'
import { patternLabel } from './setupPatterns.js'

const names = { ema20: 'EMA20', sma190: 'SMA190', rsi14: 'RSI14', rsi14_sma14: 'RSI14 SMA14', entry_reason: 'Reason for entry',
  ema_sma_distance: 'EMA/SMA distance', rsi_signal: 'RSI signal', factor_id: 'Factor ID',
  net_score: 'Market net', result: 'Score details', readout: 'Strategy and price action' }
const enums = new Set(['scope', 'role', 'outcome', 'direction', 'kind', 'method', 'relation', 'status',
  'source', 'basis', 'pace', 'strategy_alignment', 'price_position', 'window', 'zone_source'])
const isoStamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const literalFields = new Set(['entry_reason', 'entry_observations', 'review_observations', 'chart_observations',
  'observations', 'label', 'name', 'title', 'notes', 'excerpt'])
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 5 })
const label = key => names[key] ?? key.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase())
const nested = value => value !== null && typeof value === 'object'

function SavedValue({field, value}) {
  if (value == null || value === '') return 'Not recorded'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') {
    const text = field.endsWith('_percent') ? `${Number(value.toFixed(2))}%`
      : value !== 0 && Math.abs(value) < 0.00001 ? String(value) : decimal.format(value)
    const tone = value > 0 && field === 'bearish_points' ? 'trade-negative'
      : value > 0 && field === 'bullish_points' ? 'trade-positive'
      : field === 'net_score' && value !== 0 ? (value > 0 ? 'trade-positive' : 'trade-negative') : undefined
    return <span className={tone} title={String(value)}>{text}</span>
  }
  if (literalFields.has(field)) return value
  if (field === 'text') return displayFact(value)
  if (isoStamp.test(value)) return <time dateTime={value} title={value}>{reviewStamp(value)}</time>
  return enums.has(field) ? label(value) : value
}

export function EvidenceDisclosure({summary, children}) {
  const [expanded, setExpanded] = useState(false)
  return <details className="coach-disclosure" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{summary}</summary>{expanded && children}
  </details>
}

export function OverallPreview({ review, snapshot, children }) {
  const overall = overallEvidence(review, snapshot)
  const forming = formingEvidence(snapshot)
  if (!overall) return <div className="coach-overall-missing">
    <span>Overall assessment unavailable · Check saved evidence</span>{children}
  </div>
  return <section className="coach-overall is-compact" aria-label="Overall AI assessment">
    <div className="coach-overall-top">
      <div className="coach-verdict-line">
        <b>{overall.weighting?.overrides ? 'Official' : overall.weighting ? 'Weighted' : 'Overall'}</b>
        <span className={`coach-verdict is-${overall.tone}`}>{overall.label}</span>
      </div>
      {children}
    </div>
    <p className="coach-excerpt">{overall.explanation}</p>
    {forming?.hasAlert && <small className="coach-forming-alert">{forming.headline} · Unconfirmed</small>}
  </section>
}

function PatternWindow({name, period, matches, matchLabel, formatTime}) {
  const [limit, setLimit] = useState(25)
  const events = period.events
  if (!events.length) return null
  return <EvidenceDisclosure summary={name + ' · ' + events.length + (events.length === 1 ? ' pattern' : ' patterns')}>
    <div className="trade-score-table" role="region" aria-label={name + ' patterns'} tabIndex={0}>
      <table><caption>Newest first · Times refer to completed H4 closes</caption>
        <thead><tr>{['Event', 'Closed', 'Pattern', 'Close', 'Linked breakout'].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{events.slice(-limit).reverse().map(event => <tr key={event.id}>
          <th scope="row">{event.id}</th><td>{formatTime(event.close_time)}</td>
          <td>{patternLabel(event)}{matches.some(m => m.event_id === event.id) && <strong> · {matchLabel}</strong>}</td>
          <td>{event.close.toFixed(5)}</td><td>{event.breakout_id ?? '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {events.length > limit && <button type="button" onClick={() => setLimit(n => n + 25)}>Show older patterns</button>}
  </EvidenceDisclosure>
}

export function ZoneHistoryDetails({ history, periods, matches, setup = false, formatTime = reviewStamp }) {
  const previous = setup ? history.last_visit_before_range : history.last_visit_through_entry
  const anchorLabel = setup ? 'Last visit before range' : 'Last visit as of entry'
  return <>
    {periods.map(p => <PatternWindow key={p.name} name={p.name} period={p} matches={matches}
      formatTime={formatTime} matchLabel={setup ? 'At capture' : 'At review'} />)}
    {previous && <EvidenceDisclosure summary={anchorLabel + ' · ' + formatTime(previous.last_candle.close_time)}>
      <EvidenceFields value={previous} />
    </EvidenceDisclosure>}
    {history.recent_visits.length > 0 && <EvidenceDisclosure summary={'Recent visits at review (' + history.recent_visits.length + ')'}>
      {history.recent_visits.slice().reverse().map(visit => <EvidenceDisclosure key={visit.id}
        summary={visit.id + ' · ' + formatTime(visit.last_candle.close_time) + ' · last close ' + visit.last_close_position}>
        <EvidenceFields value={visit} />
      </EvidenceDisclosure>)}
    </EvidenceDisclosure>}
  </>
}

export function EvidenceFields({value}) {
  if (Array.isArray(value)) {
    if (!value.length) return <p className="trade-help">None recorded</p>
    if (value.every(item => item?.candle_id && item.open_time && item.close_time && item.values &&
        Object.keys(item).every(key => ['candle_id', 'open_time', 'close_time', 'values'].includes(key)) &&
        Object.values(item.values).every(v => !nested(v)))) {
      const indicators = [...new Set(value.flatMap(row => Object.keys(row.values)))]
      return <div className="trade-score-table" role="region" aria-label="Saved indicator readings" tabIndex={0}>
        <table><caption>Indicator readings used for this factor</caption>
          <thead><tr>{['Candle', 'Opened', 'Closed', ...indicators.map(label)].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
          <tbody>{value.map(row => <tr key={row.candle_id}><th scope="row">{row.candle_id}</th>
            <td><SavedValue field="open_time" value={row.open_time} /></td><td><SavedValue field="close_time" value={row.close_time} /></td>
            {indicators.map(key => <td key={key}><SavedValue field={key} value={row.values[key]} /></td>)}
          </tr>)}</tbody>
        </table></div>
    }
    return <ul className="coach-field-list">{value.map((item, index) => <li key={index}>
      {nested(item) ? <EvidenceDisclosure summary={item.name || item.label || item.candle_id || item.id || `Item ${index + 1}`}>
        <EvidenceFields value={item} /></EvidenceDisclosure> : <SavedValue field="" value={item} />}
    </li>)}</ul>
  }
  const fields = Object.entries(value)
  if (!fields.length) return <p className="trade-help">None recorded</p>
  const scalars = fields.filter(([, item]) => !nested(item))
  return <>{scalars.length > 0 && <dl className="coach-fields">{scalars.map(([key, item]) =>
    <div key={key}><dt>{label(key)}</dt><dd><SavedValue field={key} value={item} /></dd></div>)}</dl>}
    {fields.filter(([, item]) => nested(item)).map(([key, item]) =>
      <EvidenceDisclosure key={key} summary={label(key) + (Array.isArray(item) ? ` (${item.length})` : '')}>
        <EvidenceFields value={item} /></EvidenceDisclosure>)}
  </>
}

export function FactDetails({evidence}) {
  const { result, ...metadata } = evidence
  return <>{Object.keys(metadata).length > 0 && <EvidenceFields value={metadata} />}
    {result?.direction === 'insufficient_data' && <p className="trade-help">Factor coverage is incomplete. The recorded subtotals are excluded from the alignment score.</p>}
    {result && <EvidenceFields value={result} />}</>
}
