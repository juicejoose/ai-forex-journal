import { useMemo, useRef, useState } from 'react'
import MarketReview from './MarketReview.jsx'
import TradeCandleScoreTable from './TradeCandleScoreTable.jsx'
import useFullSetupScore from './useFullSetupScore.js'
import { chartStamp, chartTime } from './marketChartData.js'
import './TradeScores.css'
import { ZoneHistoryCard } from './SetupZoneHistory.jsx'
import SavedTradePlan from './SetupTradePlan.jsx'
import { referencedItems, setupTime } from './setupEvaluation.js'
import { setupChartSnapshot } from './setupHistory.js'
import { scoreDirection, scoreNumber, signedScore } from './tradeScores.js'

const labels = { supported: 'Supported', contradicted: 'Contradicted', mixed: 'Mixed evidence', insufficient_evidence: 'Insufficient evidence' }
const displayPrice = value => Number.isFinite(value) ? value.toFixed(5) : '—'

function EvidenceList({ title, ids, items }) {
  const selected = referencedItems(ids, items)
  return selected.length > 0 && <div className="se-evidence-group">
    <h4>{title}</h4><ul>{selected.map(item => <li key={item.id}>{item.text}</li>)}</ul>
  </div>
}

function Assessment({ attempt, catalog }) {
  const result = attempt.result
  return <article className="se-assessment">
    <div className="se-row"><strong className={`se-verdict se-${result.assessment}`}>{labels[result.assessment]}</strong>
      <span className="se-help">{setupTime(attempt.completed_at)}</span></div>
    <p className="se-explanation">{result.explanation}</p>
    <div className="se-evidence-grid">
      <EvidenceList title="Supporting evidence" ids={result.supporting_facts} items={catalog.facts} />
      <EvidenceList title="Conflicting evidence" ids={result.conflicting_facts} items={catalog.facts} />
    </div>
    <EvidenceList title="Price and setup context" ids={result.context_facts} items={catalog.facts} />
    <EvidenceList title="Conditions to monitor" ids={result.watch_conditions} items={catalog.conditions} />
    <EvidenceList title="Possible invalidation scenarios" ids={result.invalidation_conditions} items={catalog.conditions} />
    <details className="se-help"><summary>Assessment record</summary>
      <p>Model: {attempt.provider_model || attempt.requested_model} · Prompt: {attempt.prompt_version}</p>
      <p>This interpretation uses the saved snapshot. It does not change your strategy scores.</p>
    </details>
  </article>
}

function SetupOverview({ record, disabled, onRecordTrade, onDelete, onEdit, onOpenVersion, archived }) {
  const { snapshot } = record
  const { entry, mode, cutoff_at, reference_price: reference, quote, trade_plan: plan } = snapshot
  const { title, direction } = entry
  const version = snapshot.rule_evaluation?.rule_set?.version
  return <section className="se-card se-overview">
    <div className="se-row">
      <div className="se-overview-title">
        <h3>{title || 'Saved setup'}</h3>
        <span className="se-badge"><strong className={direction === 'long' ? 'se-long' : 'se-short'}>
          {direction === 'long' ? 'Long' : 'Short'}
        </strong> · {mode === 'live' ? 'Captured live' : 'Historical'}</span>
        <span className="se-badge">{plan ? 'Planned trade' : 'Market setup'}</span>
        {version != null && <span className="se-help">Four-factor v{version}</span>}
      </div>
      {record.versions && <select className="se-version" aria-label="Setup version" value={record.id} disabled={disabled}
        onChange={event => onOpenVersion(event.target.value)}>
        {record.versions.map((item, index) => <option key={item.id} value={item.id}>
          Version {item.version} · {index === 0 ? 'Latest' : setupTime(item.created_at)}
        </option>)}
      </select>}
      {archived ? <span className="se-help">Earlier version · Read only</span> : <>
        <button type="button" disabled={disabled} onClick={onEdit}>Edit setup</button>
        <button type="button" className="se-primary" disabled={disabled} onClick={() => onRecordTrade(record)}>Record trade</button>
        <button type="button" className="se-delete-link" disabled={disabled}
          onClick={event => onDelete({ id: record.id, title, direction, cutoff_at, mode, version: record.versions?.[0].version }, event.currentTarget)}>Delete setup</button>
      </>}
    </div>
    <dl className="se-metrics">
      <div><dt>Evidence cutoff</dt><dd>{setupTime(cutoff_at)}</dd></div>
      <div><dt>Last completed H4</dt><dd>{setupTime(snapshot.data_through)}</dd></div>
      <div><dt>{reference.basis === 'quote_midpoint' ? 'Practice quote midpoint' : 'Reference · last H4 close'}</dt>
        <dd>{displayPrice(reference.value)}{reference.basis === 'quote_midpoint' && <small>{setupTime(reference.time)}</small>}</dd></div>
      {plan && <>
        <div><dt>Planned entry</dt><dd>{plan.entry_price}</dd></div>
        <div><dt>Stop loss</dt><dd>{plan.stop_loss}</dd></div>
        <div><dt>Take profit</dt><dd>{plan.take_profit}</dd></div>
        <div><dt>Reward / risk</dt><dd>{plan.reward_to_risk_display} : 1</dd></div>
      </>}
    </dl>
    {quote.status === 'available' && <p className="se-help">Practice bid {displayPrice(quote.bid)} · ask {displayPrice(quote.ask)}. The quote does not affect four-factor scores.</p>}
    {quote.reason && <p className="se-help">{quote.reason} Using the last completed close.</p>}
    {snapshot.prior_session_context && <p className="se-notice">No H4 candle had closed in this session. Scores reflect the previous completed session.</p>}
    {snapshot.edited_at && <p className="se-help">Inputs edited {setupTime(snapshot.edited_at)}. Market evidence and strategy scores are fixed at the original cutoff.</p>}
    {snapshot.preview_id && !snapshot.edited_at && <p className="se-help">Fixed chart preview at the evidence cutoff. You finalized your inputs at {setupTime(snapshot.finalized_at)}.</p>}
    {mode === 'historical' && <p className="se-notice">Historical reconstruction. Market data stops at the cutoff. You entered any zones, notes and trade plan afterward.</p>}
  </section>
}

function SetupScore({ title, score, full, onEvidence }) {
  const average = Boolean(full)
  const available = Number.isFinite(score?.net_score) && score.direction !== 'insufficient_data'
  const tone = score?.direction === 'bullish' ? 'se-supported' : score?.direction === 'bearish' ? 'se-contradicted' : ''
  return <div className="se-score">
    <div className="se-row"><h4>{title}</h4>
      {score && <button type="button" aria-label={`View evidence for ${title}`} onClick={onEvidence}>Evidence <span aria-hidden="true">↓</span></button>}
    </div>
    {available ? <>
      <strong>{average ? 'Avg. net' : 'Net'} <span className={tone}>{signedScore(score.net_score)}</span></strong>
      <p><span className={tone}>{scoreDirection(score.direction)}</span>
        {average && <> · {score.candle_count} H4 candles</>}
      </p>
      <small>Bull {scoreNumber(score.bullish_points)} · Bear {scoreNumber(score.bearish_points)}</small>
    </> : full && !score && !full.error ? <strong role="status">Loading score…</strong> : <strong>Unavailable</strong>}
    {full?.data && <small>{full.data.history_count} earlier + {score.candle_count - full.data.history_count} in session
      {full.reconstructed && ' · Reconstructed'}</small>}
    {full?.error && <small role="alert">{full.error} {full.retry && <button type="button" onClick={full.retry}>Retry</button>}</small>}
  </div>
}

function SetupDetails({ snapshot, full, fullRef }) {
  const { entry, zones, catalog, trade_plan: plan } = snapshot
  return <div className="se-card se-details">
    {full.data && <details className="se-full-score" ref={fullRef}>
      <summary>Full setup score evidence · {full.data.summary.candle_count} H4 candles</summary>
      <p>{chartStamp(chartTime(full.data.candles[0].open_time))} – {chartStamp(chartTime(full.data.candles.at(-1).close_time))}</p>
      <p>Each close has equal weight. The first {full.data.history_count} candles precede the {snapshot.prior_session_context ? 'prior' : 'captured'} session.
        {' '}The final {snapshot.rule_evaluation.candles.length} {snapshot.rule_evaluation.candles.length === 1 ? 'row uses' : 'rows use'} its saved scores.
        {' '}Forming and later candles are excluded.</p>
      {full.reconstructed && <p>Reconstructed from saved prices and strategy rules. Older indicator history was loaded separately. The original setup is unchanged.</p>}
      {!full.data.summary.complete && <p className="se-error">Some four-factor checks were unavailable. The full average requires every candle.</p>}
      <TradeCandleScoreTable label="Full setup candle scores" caption="Four-factor points by completed H4 candle"
        candles={full.data.candles} average={full.data.summary} averageLabel="Full setup average" />
    </details>}
    {entry.observations && <details className="se-observations"><summary>Saved observations</summary><p>{entry.observations}</p></details>}
    {plan && <details><summary>Trade plan details</summary><SavedTradePlan plan={plan} /></details>}
    {zones.length > 0 && <details><summary>Support &amp; resistance ({zones.length})</summary>
      <div className="se-zone-results">{zones.map(zone => <div key={zone.id}>
        <strong>{zone.label} <span className="se-help">· {zone.kind} · {zone.timeframe}</span></strong>
        <p>{zone.lower}–{zone.upper}</p><p className="se-help">Reference is {zone.price_position} · {zone.distance_pips.toFixed(1)} pips from edge. Last completed close is {zone.last_close_position}.</p>
      </div>)}</div>
    </details>}
    <details><summary>Missing confirmation &amp; limits ({catalog.limitations.length})</summary>
      <ul>{catalog.limitations.map(text => <li key={text}>{text}</li>)}</ul>
    </details>
    <details><summary>All calculated evidence</summary>
      <ul>{catalog.facts.map(item => <li key={item.id}>{item.text}</li>)}</ul>
    </details>
  </div>
}

export default function SetupReview({ record, active, disabled, onRecordTrade, onDelete, onEvaluate, onCheckStatus, onEdit, onOpenVersion }) {
  const { snapshot, evaluations } = record
  const archived = Boolean(record.versions && record.versions[0].id !== record.id)
  const latest = evaluations?.[0]
  const completed = evaluations?.filter(item => item.status === 'completed') ?? []
  const evaluation = snapshot.rule_evaluation
  const full = useFullSetupScore(record, active && Boolean(evaluation))
  const chartSnapshot = useMemo(() => setupChartSnapshot(snapshot, false, full.data ?? null), [snapshot, full.data])
  const fullRef = useRef(null)
  function showFullEvidence() {
    const details = fullRef.current
    if (!details) return
    details.open = true
    details.querySelector('summary').focus({ preventScroll: true })
    details.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  const [zoneId, setZoneId] = useState(null)
  const detailsRef = useRef(null)
  const zones = snapshot.zones
  const selectedZone = zones.find(zone => zone.id === zoneId) ?? zones[0]
  const zoneHistory = {
    zones, selectedZone, detailsRef, onZoneChange: setZoneId, allSelected: zoneId === 'all',
  }
  const breakdownRef = useRef(null)
  function showEvidence() {
    breakdownRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    breakdownRef.current?.focus({ preventScroll: true })
  }

  return <>
    <SetupOverview record={record} disabled={disabled} onRecordTrade={onRecordTrade} onDelete={onDelete}
      onEdit={onEdit} onOpenVersion={onOpenVersion} archived={archived} />
    <div className="se-review-grid">
      {evaluation && <div className="se-scores">
        <SetupScore title="Full setup score" score={full.data?.summary} full={full} onEvidence={showFullEvidence} />
        <SetupScore title="Latest closed H4" score={evaluation.candles?.at(-1)} onEvidence={showEvidence} />
      </div>}
      {selectedZone && <ZoneHistoryCard {...zoneHistory} />}
      <section className="se-card se-ai" aria-label="AI setup assessment">
        <div className="se-row"><h3>AI setup assessment</h3>
          {!archived && <button type="button" className="se-primary" disabled={disabled} onClick={onEvaluate}>{latest ? 'Request another assessment' : 'Generate AI assessment'}</button>}</div>
        <p className="se-help">{archived
          ? latest ? 'Assessments for this earlier version.' : 'No assessment was requested for this version.'
          : 'Uses the saved session scores and setup evidence. The full setup average is separate.'}</p>
        {latest?.status === 'failed' && <p className="se-error" role="alert">{latest.error_message}</p>}
        {latest?.status === 'pending' && <p className="se-notice">An assessment is pending. <button type="button" disabled={disabled} onClick={onCheckStatus}>Check status</button> If interrupted, a new attempt is available after five minutes.</p>}
        {completed.length > 0 && <div className="se-ai-reviews" role="region" aria-label="Saved AI assessments" tabIndex={0}>
          <Assessment key={completed[0].id} attempt={completed[0]} catalog={snapshot.catalog} />
          {completed.length > 1 && <details><summary>Earlier assessments ({completed.length - 1})</summary>{completed.slice(1).map(item => <Assessment key={item.id} attempt={item} catalog={snapshot.catalog} />)}</details>}
        </div>}
      </section>
    </div>
    {active && <div className="se-market"><MarketReview includeAfter showPriceSummary={false} snapshot={chartSnapshot}
      evaluation={evaluation} zoneHistory={zoneHistory} breakdownRef={breakdownRef}>
      <SetupDetails snapshot={snapshot} full={full} fullRef={fullRef} />
    </MarketReview></div>}
  </>
}
