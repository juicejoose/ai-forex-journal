import { useState } from 'react'
import { assessmentInputs, formingEvidence, independentEvidence, overallEvidence } from './assessmentInputs.js'
import { setupTime } from './setupEvaluation.js'
import { patternLabel } from './setupPatterns.js'
import ReviewMarketContext from './ReviewMarketContext.jsx'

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

function Observation({ item, label, lead = false }) {
  return <div className="coach-observation">
    <h4>{label}{lead && <small>Unscored</small>}</h4>
    <p>{item.explanation}</p>
    <details>
      <summary aria-label={`Cited facts for ${label}`}>Cited facts ({item.cited.length})</summary>
      <ul>{item.cited.map(fact => <li key={fact.id}>{fact.text}</li>)}</ul>
    </details>
  </div>
}

export function IndependentReview({ review, snapshot }) {
  if (!review.result?.independent_review) return null
  const evidence = independentEvidence(review, snapshot)
  if (!evidence) return <p>Independent perspective unavailable because some saved evidence is missing.</p>
  const { perspective, counterargument, blindSpots, check } = evidence
  return <section className="independent-review" aria-label="Independent market perspective">
    <Observation label="Independent market perspective" item={perspective} lead />
    <ReviewMarketContext review={review} snapshot={snapshot} />
    <details className="coach-challenge">
      <summary>Counterargument &amp; blind spots</summary>
      <Observation label="Counterargument" item={counterargument} />
      {blindSpots.map((item, index) => <Observation key={index} item={item}
        label={blindSpots.length === 1 ? 'Blind spot' : `Blind spot ${index + 1}`} />)}
      {check && <div className="coach-next-check">
        <h4>{check.kind === 'invalidation' ? 'Possible invalidation' : 'What to monitor'}</h4>
        <p>{check.text}</p>
      </div>}
    </details>
  </section>
}

function formingZoneText(zone) {
  const side = zone.kind === 'support' ? 'below' : 'above'
  const distance = `${decimal.format(zone.beyond_pips)} ${zone.beyond_pips === 1 ? 'pip' : 'pips'} ${side} ${zone.kind}`
  switch (zone.state) {
    case 'possible_break': return `${distance} · Waiting for an H4 close`
    case 'wick_back': return `Wick ${side} ${zone.kind} · Price returned to or through the zone`
    case 'opened_beyond': return `Opened outside · Now ${distance}`
    case 'already_beyond': return `${distance} · Earlier break or prior close outside`
    case 'returned_to_zone': return 'Returned to the zone from outside'
    case 'testing': return 'Testing the zone or its edge'
    case 'moved_away': return 'Touched the zone and moved away'
    default: return 'No interaction recorded'
  }
}

const fixed = (value, digits = 5) => Number.isFinite(value) ? value.toFixed(digits) : '—'

function FormingObservation({ snapshot, compact }) {
  const saved = formingEvidence(snapshot)
  if (!saved) return !compact && snapshot.forming_candle === null
    ? <small className="coach-record-note">No fresh forming H4 candle was available at capture.</small> : null
  const { bar, zones, headline, hasAlert } = saved
  if (compact) return hasAlert && <small className="coach-forming-alert">{headline} · Unconfirmed</small>
  const { indicators, if_closed_now: score } = bar
  return <details className="coach-forming">
    <summary>{headline} <span>· Unconfirmed</span></summary>
    <small>Captured {setupTime(bar.as_of)} · Scheduled close {setupTime(bar.scheduled_close)}</small>
    {zones.length > 0 && <dl className="coach-fields">
      {zones.map(zone => <div key={zone.id}>
        <dt>{zone.label}<br />{fixed(+zone.lower)} – {fixed(+zone.upper)}</dt>
        <dd>{formingZoneText(zone)}</dd>
      </div>)}
    </dl>}
    <dl className="coach-fields">
      <div><dt>Open → last</dt><dd>{fixed(bar.open)} → {fixed(bar.last)}</dd></div>
      <div><dt>Low – high</dt><dd>{fixed(bar.low)} – {fixed(bar.high)}</dd></div>
      <div><dt>Body &amp; wicks</dt><dd>{bar.body_pips} pips · Upper {bar.upper_wick_pips} · Lower {bar.lower_wick_pips}</dd></div>
      <div><dt>EMA20 / SMA190</dt><dd>{fixed(indicators.ema20)} / {fixed(indicators.sma190)}</dd></div>
      <div><dt>RSI14 / RSI MA</dt><dd>{fixed(indicators.rsi14, 2)} / {fixed(indicators.rsi14_sma14, 2)}</dd></div>
      <div><dt>Momentum</dt><dd>{fixed(bar.previous_momentum)} → {fixed(bar.momentum)}
        {bar.momentum_change?.pace && <> · {label(bar.momentum_change.pace)}</>}</dd></div>
      <div><dt>If closed here</dt><dd>{score.net_score == null ? 'Insufficient data' :
        <>{label(score.direction)} · Net {score.net_score > 0 && '+'}{score.net_score}</>}</dd></div>
    </dl>
    <small>Excluded from official scores and confirmed zone history.
      {bar.overlaps_entry && ' Some of this candle formed before entry.'}</small>
  </details>
}

export function OverallAssessment({ review, snapshot, compact = false, children }) {
  const overall = overallEvidence(review, snapshot)
  if (!overall) return <div className="coach-overall-missing">
    <span>Overall assessment unavailable · Check saved evidence</span>{children}
  </div>
  return <section className={compact ? 'coach-overall is-compact' : 'coach-overall'} aria-label="Overall AI assessment">
    <div className="coach-overall-top">
      <div className="coach-verdict-line">
        {compact ? <b>Overall</b> : <h4>Overall AI assessment</h4>}
        <span className={`coach-verdict is-${overall.verdict}`}>{overall.label}</span>
      </div>
      {children}
    </div>
    <p className={compact ? 'coach-excerpt' : undefined}>{overall.explanation}</p>
    <FormingObservation snapshot={snapshot} compact={compact} />
    {!compact && <details>
      <summary>What shaped this verdict</summary>
      <ul>{overall.cited.map(fact => <li key={fact.id}>{fact.text}</li>)}</ul>
      <dl className="coach-fields">{overall.readings.map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </details>}
  </section>
}

function AssessmentGuide({ review, snapshot }) {
  const primary = snapshot.trade ? 'Trade' : 'Setup'
  const columns = [[primary, primary + ' assessment']]
  if (review.result.independent_review) columns.push(['Market', 'Independent perspective'])
  if (review.result.overall_assessment) columns.push(['Overall', 'Overall AI assessment'])
  return <details className="coach-guide">
    <summary>What the AI considers</summary>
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
  </details>
}

export function AssessmentRecord({ review, snapshot, ruleSet }) {
  const completed = review.status === 'completed'
  // Trade reviews freeze updated_at when they finish. Setups store completed_at separately.
  const timestamp = completed ? review.completed_at ?? review.updated_at : review.created_at
  const requested = review.requested_model
  const model = review.provider_model
  return <>
    <details>
      <summary>Assessment record</summary>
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
    </details>
    {completed && review.result && <AssessmentGuide review={review} snapshot={snapshot} />}
  </>
}

const patternNames = { rejection: 'Rejections', breakout: 'Breakouts', retest_held: 'Held retests',
  retest_invalidated: 'Invalidated retests' }
const tradeWindows = { through_entry: 'Through entry', since_entry: 'Since entry' }
const setupWindows = { before_range: 'Before range', in_range: 'In range' }

function PatternWindow({name, period, matches, matchLabel}) {
  const [limit, setLimit] = useState(25)
  const events = period.events
  if (!events.length) return null
  return <EvidenceDisclosure summary={name + ' · ' + events.length + (events.length === 1 ? ' pattern' : ' patterns')}>
    <div className="trade-score-table" role="region" aria-label={name + ' patterns'} tabIndex={0}>
      <table><caption>Newest first · Times refer to completed H4 closes</caption>
        <thead><tr>{['Event', 'Closed', 'Pattern', 'Close', 'Linked breakout'].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{events.slice(-limit).reverse().map(event => <tr key={event.id}>
          <th scope="row">{event.id}</th><td>{setupTime(event.close_time)}</td>
          <td>{patternLabel(event)}{matches.some(m => m.event_id === event.id) && <strong> · {matchLabel}</strong>}</td>
          <td>{event.close.toFixed(5)}</td><td>{event.breakout_id ?? '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {events.length > limit && <button type="button" onClick={() => setLimit(n => n + 25)}>Show older patterns</button>}
  </EvidenceDisclosure>
}

export function ZoneComparison({zone, matches, reviewOnly, entryAt, rangeStart}) {
  const {history, patterns} = zone
  const windows = rangeStart ? setupWindows : tradeWindows
  const previous = rangeStart ? history.last_visit_before_range : history.last_visit_through_entry
  const anchorLabel = rangeStart ? 'Last visit before range' : 'Last visit as of entry'
  const periods = Object.entries(windows).map(([key, name]) => ({name, ...patterns.windows[key]}))
  return <EvidenceDisclosure summary={zone.label + ' · ' + zone.kind + ' · ' + zone.lower + '–' + zone.upper}>
    {(reviewOnly || ['entry_correction', 'trade_edit'].includes(zone.provenance)) &&
      <p className="trade-help">This level was added or corrected later. Earlier reactions are retrospective.</p>}
    {!history.coverage_start ? <p>{history.status === 'not_requested'
      ? 'No origin supplied. Only price position is available.' : 'No completed H4 candles since this origin.'}</p> : <>
      <p>{setupTime(history.coverage_start)} – {setupTime(history.coverage_end)} · {history.visit_count} {history.visit_count === 1 ? 'visit' : 'visits'}</p>
      {!rangeStart && <p>Trade entry · {setupTime(entryAt)}</p>}
      {rangeStart && <p><strong>Latest captured H4</strong> · {zone.latest_match
        ? patternLabel(zone.latest_match) + (zone.latest_match.relation === 'supports' ? ' · Supports the setup' : ' · Conflicts with the setup')
        : patterns.status === 'covered' ? 'No directional match' : 'No directional match in the available history'}</p>}
      {history.status === 'partial_history' && <p className="coach-stale">Partial history. Earlier or missing candles may change the totals.</p>}
      <div className="trade-score-table coach-frequencies" role="region" aria-label={zone.label + ' pattern frequencies'} tabIndex={0}>
        <table><caption>Count and frequency per 100 eligible H4 closes</caption>
          <thead><tr><th scope="col">Pattern</th>{periods.map(p => <th key={p.name} scope="col">{p.name}</th>)}</tr></thead>
          <tbody><tr><th scope="row">Eligible closes</th>{periods.map(p => <td key={p.name}>{p.eligible_closes}</td>)}</tr>
            {Object.entries(patternNames).map(([key, name]) => <tr key={key}><th scope="row">{name}</th>
              {periods.map(p => <td key={p.name}>{p.counts
                ? <><strong>{p.counts[key]}</strong> <span>{p.per_100_closes[key]} per 100</span></> : '—'}</td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
      <p className="trade-help">A close counts when the previous H4 candle is available. {rangeStart
        ? 'A close at the start belongs to “Before range”.' : 'A close at entry belongs to “Through entry”.'} A dash means no eligible closes.</p>
      {periods.map(p => <PatternWindow key={p.name} name={p.name} period={p} matches={matches}
        matchLabel={rangeStart ? 'At capture' : 'Current'} />)}
      {previous && <EvidenceDisclosure summary={anchorLabel + ' · ' + setupTime(previous.last_candle.close_time)}>
        <EvidenceFields value={previous} />
      </EvidenceDisclosure>}
      {history.recent_visits.length > 0 && <EvidenceDisclosure summary={'Recent visits at review (' + history.recent_visits.length + ')'}>
        {history.recent_visits.slice().reverse().map(visit => <EvidenceDisclosure key={visit.id}
          summary={visit.id + ' · ' + setupTime(visit.last_candle.close_time) + ' · last close ' + visit.last_close_position}>
          <EvidenceFields value={visit} />
        </EvidenceDisclosure>)}
      </EvidenceDisclosure>}
    </>}
  </EvidenceDisclosure>
}

export function CoachZoneHistory({snapshot}) {
  const zones = snapshot.catalog.facts.map(fact => fact.evidence?.zone).filter(zone => zone?.patterns?.windows)
  if (!zones.length) return null
  return <EvidenceDisclosure summary="Zone history · before and since entry">
    {zones.map(zone => <ZoneComparison key={zone.id} zone={zone} entryAt={snapshot.trade.entry_at} matches={snapshot.catalog.readout.price_action.matches}
      reviewOnly={snapshot.zone_source === 'review_annotations'} />)}
  </EvidenceDisclosure>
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
  return <EvidenceDisclosure summary="All captured facts and original review inputs">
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
  </EvidenceDisclosure>
}
