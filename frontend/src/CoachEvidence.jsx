import { useState } from 'react'
import { assessmentInputs, formingEvidence, overallEvidence } from './assessmentInputs.js'
import { setupTime } from './setupEvaluation.js'
import { patternLabel } from './setupPatterns.js'

const names = { ema20: 'EMA20', sma190: 'SMA190', rsi14: 'RSI14', rsi14_sma14: 'RSI14 SMA14', entry_reason: 'Reason for entry',
  ema_sma_distance: 'EMA/SMA distance', rsi_signal: 'RSI signal', factor_id: 'Factor ID',
  net_score: 'Market net', result: 'Score details', readout: 'Strategy and price action' }
const enums = new Set(['scope', 'role', 'outcome', 'direction', 'kind', 'method', 'relation', 'status',
  'source', 'basis', 'pace', 'strategy_alignment', 'price_position', 'window', 'zone_source'])
const isoStamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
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
  if (isoStamp.test(value)) return <time dateTime={value} title={value}>{setupTime(value)}</time>
  return enums.has(field) ? label(value) : value
}

export function EvidenceDisclosure({summary, children}) {
  const [expanded, setExpanded] = useState(false)
  return <details className="coach-disclosure" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{summary}</summary>{expanded && children}
  </details>
}

function Observation({ item, label }) {
  return <div className="coach-observation">
    <h4>{label}</h4>
    <p>{item.explanation}</p>
    <ul aria-label={`Cited facts for ${label}`}>{item.cited.map(fact => <li key={fact.id}>{fact.text}</li>)}</ul>
  </div>
}

export function Counterargument({ evidence }) {
  const { counterargument, blindSpots, check } = evidence
  return <div className="coach-challenge">
    <Observation label="Counterargument" item={counterargument} />
    {blindSpots.map((item, index) => <Observation key={index} item={item}
      label={blindSpots.length === 1 ? 'Blind spot' : `Blind spot ${index + 1}`} />)}
    {check && <div className="coach-next-check">
      <h4>{check.kind === 'invalidation' ? 'Possible invalidation' : 'What to monitor'}</h4>
      <p>{check.text}</p>
    </div>}
  </div>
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
        <b>Overall</b>
        <span className={`coach-verdict is-${overall.verdict}`}>{overall.label}</span>
      </div>
      {children}
    </div>
    <p className="coach-excerpt">{overall.explanation}</p>
    {forming?.hasAlert && <small className="coach-forming-alert">{forming.headline} · Unconfirmed</small>}
  </section>
}

export function AssessmentGuide({ review, snapshot }) {
  const primary = snapshot.trade ? 'Trade' : 'Setup'
  const columns = [[primary, primary + ' assessment']]
  if (review.result.independent_review) columns.push(['Market', 'Independent perspective'])
  if (review.result.overall_assessment) columns.push(['Overall', 'Overall AI assessment'])
  return <div className="coach-guide">
    <p className="coach-record-note">This table shows how each analysis can use the evidence saved at the cutoff.
      {columns.length === 3 && ' The overall verdict weighs both analyses without adding points.'}</p>
    <table className="coach-inputs">
      <caption>Inputs by assessment type</caption>
      <thead><tr><th scope="col">Input</th>{columns.map(([short, full]) =>
        <th key={short} scope="col" aria-label={full}><span>{full}</span><span>{short}</span></th>
      )}</tr></thead>
      {assessmentInputs(review, snapshot).map(([topic, description, roles]) =>
        <tbody key={topic}>
          <tr>
            <th scope="row">{topic}</th>
            {roles.map((role, i) => <td key={columns[i][0]} data-role={role}>{role}</td>)}
          </tr>
          <tr><td colSpan={roles.length + 1}>{description}</td></tr>
        </tbody>
      )}
    </table>
    <p className="coach-record-note">Signals can support or oppose your direction. Context can qualify the interpretation.
      Timing flags scheduled events. A dash means the analysis excludes that input.</p>
    {review.result.independent_review && <p className="coach-record-note">Market refers to the independent market perspective.</p>}
  </div>
}

export function AssessmentRecord({ review, snapshot, ruleSet }) {
  const completed = review.status === 'completed'
  // Trade reviews freeze updated_at when they finish. Setups store completed_at separately.
  const timestamp = completed ? review.completed_at ?? review.updated_at : review.created_at
  const requested = review.requested_model
  const model = review.provider_model
  return <>
    <dl className="coach-fields">
      <div><dt>{completed ? 'Assessed' : 'Requested'}</dt><dd>{timestamp ? setupTime(timestamp) : 'Not recorded'}</dd></div>
      <div><dt>Evidence cutoff</dt><dd>{setupTime(snapshot.cutoff_at)}</dd></div>
      <div><dt>Last completed H4</dt><dd>{setupTime(snapshot.data_through)}</dd></div>
      {ruleSet && <div><dt>Four factors</dt><dd>v{ruleSet.version}, revision {ruleSet.revision}</dd></div>}
      {model && <div><dt>Model</dt><dd>{model}</dd></div>}
      {(!model || (requested && requested !== model)) &&
        <div><dt>Requested model</dt><dd>{requested || 'Not recorded'}</dd></div>}
      <div><dt>Prompt</dt><dd>{review.prompt_version || 'Not recorded'}</dd></div>
    </dl>
    {completed && <p className="coach-record-note">This interpretation uses the saved snapshot. It does not change your strategy scores.</p>}
  </>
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

export function ZoneHistoryDetails({ history, periods, matches, setup = false, formatTime = setupTime }) {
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

function EvidenceFields({value}) {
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

function FactDetails({evidence}) {
  const { result, ...metadata } = evidence
  return <>{Object.keys(metadata).length > 0 && <EvidenceFields value={metadata} />}
    {result?.direction === 'insufficient_data' && <p className="trade-help">Factor coverage is incomplete. The recorded subtotals are excluded from the alignment score.</p>}
    {result && <EvidenceFields value={result} />}</>
}

export function EvidenceList({title, ids, catalog, conditions=false}) {
  const entries = conditions ? catalog.conditions : catalog.facts
  return ids?.length > 0 && <section><h4>{title}</h4><ul className="coach-evidence-list">{ids.map(id => {
    const item = entries.find(value => value.id === id)
    return <li key={id}><p>{item?.text ?? 'Evidence unavailable'}</p>
      {item?.evidence && Object.keys(item.evidence).length > 0 &&
        <EvidenceDisclosure summary={`Saved evidence · ${id}`}><FactDetails evidence={item.evidence} /></EvidenceDisclosure>}
    </li>
  })}</ul></section>
}

export function CapturedEvidence({snapshot}) {
  const { facts, conditions, limitations, ...other } = snapshot.catalog
  const entryProximity = snapshot.premise_evidence?.filter(fact => fact.kind === 'entry_zone_proximity')
  const zones = { saved_entry_setup: 'Saved entry setup', trade_entry_zones: 'Recorded with the trade',
    setup_and_trade_entry_zones: 'Linked setup and trade entry', saved_trade_zones: 'Saved trade zones, including later edits', review_annotations: 'Supplied at this review' }
  return <>
    <h4>Review inputs</h4>
    <EvidenceFields value={{ entry_reason: snapshot.trade.entry_reason, entry_observations: snapshot.trade.entry_observations,
      review_observations: snapshot.review_observations, zones: zones[snapshot.zone_source] ?? snapshot.zone_source }} />
    {snapshot.entry_zones_corrected && <p className="trade-help">Entry checks use the original zones. Checks since entry use the corrected levels.</p>}
    {entryProximity?.length > 0 && <section><h4>Entry distance to saved zones</h4>
      <ul className="coach-evidence-list">{entryProximity.map(fact =>
        <li key={fact.id}><time dateTime={fact.through}>{setupTime(fact.through)}</time> · {fact.text}</li>)}</ul>
    </section>}
    <h4>Captured facts ({facts.length})</h4>
    {facts.map(({id, text, evidence, ...metadata}) => <EvidenceDisclosure key={id} summary={`${id} · ${text}`}>
      <EvidenceFields value={metadata} />{evidence && <FactDetails evidence={evidence} />}
    </EvidenceDisclosure>)}
    <h4>Conditions</h4>
    {(conditions ?? []).map(({id, text, ...metadata}) => <EvidenceDisclosure key={id} summary={`${id} · ${text}`}>
      <EvidenceFields value={metadata} /></EvidenceDisclosure>)}
    {Object.keys(other).length > 0 && <EvidenceFields value={other} />}
    {limitations?.length > 0 && <EvidenceDisclosure summary="Saved limitations"><ul>{limitations.map(text => <li key={text}>{text}</li>)}</ul></EvidenceDisclosure>}
  </>
}
