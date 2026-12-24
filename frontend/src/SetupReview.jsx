import { useMemo, useRef, useState } from 'react'
import MarketReview from './MarketReview.jsx'
import TradeEventCard from './TradeEventCard.jsx'
import { setupCalendar } from './tradeEvents.js'
import TradeCandleScoreTable from './TradeCandleScoreTable.jsx'
import useFullSetupScore from './useFullSetupScore.js'
import SetupRangeControls from './SetupRangeControls.jsx'
import { rangeLabel, setupRange } from './setupRange.js'
import { chartStamp, chartTime } from './marketChartData.js'
import './TradeCoach.css'
import './TradeScores.css'
import { ZoneHistoryCard } from './SetupZoneHistory.jsx'
import { AssessmentRecord, IndependentReview, OverallAssessment } from './CoachEvidence.jsx'
import SetupZoneEvidence from './SetupZoneEvidence.jsx'
import { MarketCandleDetails } from './MarketEvidence.jsx'
import SavedTradePlan from './SetupTradePlan.jsx'
import { savedAssessmentEvidence, setupTime } from './setupEvaluation.js'
import { setupChartSnapshot } from './setupHistory.js'
import { scoreDirection, scoreNumber, signedScore } from './tradeScores.js'

const labels = { supported: 'Supported', contradicted: 'Contradicted', mixed: 'Mixed evidence', insufficient_evidence: 'Insufficient evidence' }
const displayPrice = value => Number.isFinite(value) ? value.toFixed(5) : '—'

function EvidenceList({ title, items }) {
  if (!items.length) return null
  return <div className="se-evidence-group">
    {title && <h4>{title}</h4>}
    <ul>{items.map(item => <li key={item.id}>{item.text}</li>)}</ul>
  </div>
}

function ScoreValue({ score, showDirection = false }) {
  if (!score?.complete || !Number.isFinite(score.net_score)) return 'Unavailable'
  const tone = { bullish: 'se-supported', bearish: 'se-contradicted' }[score.direction]
  return <span className={tone}>
    {showDirection && scoreDirection(score.direction) + ' · '}{signedScore(score.net_score)}
  </span>
}

function AssessmentScores({ context, windows }) {
  const { custom } = context
  return <details className="se-assessment-scores">
    <summary>Saved range · {custom.candle_count} H4 {custom.candle_count === 1 ? 'candle' : 'candles'}
      <span>{rangeLabel(custom.start)} – {rangeLabel(custom.end)} ET</span>
    </summary>
    <p>All windows end {chartStamp(chartTime(custom.end))}.</p>
    <div className="se-score-scroll" role="region" aria-label="Saved score windows" tabIndex={0}>
      <table aria-label="Scores used for this assessment">
        <thead><tr><th scope="col">Window</th><th scope="col">Start · ET</th><th scope="col">Candles</th><th scope="col">Net</th></tr></thead>
        <tbody>{windows.map(([name, score]) => <tr key={name}>
          <th scope="row">{name}</th>
          {score ? <>
            <td>{rangeLabel(score.start)}</td><td>{score.candle_count}</td>
            <td><ScoreValue score={score} /></td>
          </> : <td colSpan={3}>Unavailable</td>}
        </tr>)}</tbody>
      </table>
    </div>
    {context.source === 'reconstructed' && <p>Earlier scores were reconstructed for this assessment.</p>}
  </details>
}

function Assessment({ attempt, snapshot }) {
  const { result, score_context: scores } = attempt
  const { windows, supporting, conflicting, context, watch, invalidations } = savedAssessmentEvidence(attempt, snapshot)
  return <article className="se-assessment">
    <div className="coach-takeaway">
      {result.overall_assessment && <div className="coach-verdict-line">
        <h4>Setup assessment</h4><Verdict result={result} />
      </div>}
      <p className="se-explanation">{result.explanation}</p>
      {result.score_comparison && <div className="coach-concern">
        <h4>Score comparison</h4><p>{result.score_comparison}</p>
      </div>}
    </div>
    {scores ? <dl className="se-assessed-scores" aria-label="Saved four-factor net scores">
      {windows.map(([name, score]) => <div key={name}>
        <dt>{name}</dt><dd><ScoreValue score={score} showDirection /></dd>
      </div>)}
    </dl> : <p className="se-help">Earlier assessment · No custom range was recorded.</p>}
    <IndependentReview review={attempt} snapshot={snapshot} />
    <div className="coach-review-details">
      {scores && <AssessmentScores context={scores} windows={windows} />}
      <SetupZoneEvidence context={scores} comparison={result.zone_comparison} priorSession={snapshot.prior_session_context} />
      {(supporting.length > 0 || conflicting.length > 0) && <details>
        <summary>Supporting and conflicting evidence</summary>
        <EvidenceList title="Supporting evidence" items={supporting} />
        <EvidenceList title="Conflicting evidence" items={conflicting} />
      </details>}
      {(watch.length > 0 || invalidations.length > 0) && <details>
        <summary>What to watch and possible invalidation</summary>
        <EvidenceList title="Conditions to monitor" items={watch} />
        <EvidenceList title="Possible invalidation scenarios" items={invalidations} />
      </details>}
      {context.length > 0 && <details>
        <summary>Price and setup context</summary>
        <EvidenceList items={context} />
      </details>}
      <AssessmentRecord review={attempt} snapshot={snapshot} />
    </div>
  </article>
}

function Verdict({ result }) {
  return <strong className={`se-verdict se-${result.assessment}`}>{labels[result.assessment]}</strong>
}

function SavedAssessments({ completed, snapshot, renderRangeNotice }) {
  const [selectedId, setSelectedId] = useState(completed[0].id)
  const attempt = completed.find(item => item.id === selectedId) ?? completed[0]
  return <section className="se-ai-reviews" aria-label="Saved AI assessments">
    <div className="se-row">
      {attempt.result.overall_assessment ? <span className="se-help">Saved assessment</span> : <Verdict result={attempt.result} />}
      {completed.length > 1 ?
        <select aria-label="Saved assessments" value={attempt.id} onChange={event => setSelectedId(event.target.value)}>
          {completed.map((item, index) => <option key={item.id} value={item.id}>
            {index === 0 ? 'Latest' : `#${completed.length - index}`} · {setupTime(item.completed_at)}
          </option>)}
        </select> :
        <span className="se-help">Assessed {setupTime(attempt.completed_at)}</span>}
    </div>
    {attempt.result.overall_assessment && <OverallAssessment key={`overall-${attempt.id}`} review={attempt} snapshot={snapshot} />}
    {renderRangeNotice(attempt)}
    <Assessment key={attempt.id} attempt={attempt} snapshot={snapshot} />
  </section>
}

function AssessmentCard({ snapshot, rangeStart, action, busy, error, completed, help, renderRangeNotice, children }) {
  const dialog = useRef(null)
  const trigger = useRef(null)
  const [expanded, setExpanded] = useState(false)
  const latest = completed[0]
  function expand() {
    setExpanded(true)
    dialog.current.showModal()
  }
  function handleClose(event) {
    // Zone evidence can open a second dialog inside the expanded assessment.
    if (event.target !== dialog.current || dialog.current.open) return
    setExpanded(false)
    trigger.current?.focus({ preventScroll: true })
  }
  return <section className="se-card se-ai" aria-label="AI setup assessment">
    <div className="se-row se-ai-title">
      <h3>AI setup assessment</h3>
      <button type="button" ref={trigger} aria-haspopup="dialog" aria-label="Expand AI setup assessment"
        onClick={expand}>Expand <span aria-hidden="true">↗</span></button>
    </div>
    {latest ? <div className="se-ai-preview">
      {latest.result.overall_assessment ?
        <OverallAssessment review={latest} snapshot={snapshot} compact>
          <span className="se-help">{setupTime(latest.completed_at)}</span>
        </OverallAssessment> : <>
          <div className="se-row">
            <Verdict result={latest.result} />
            <span className="se-help">{setupTime(latest.completed_at)}</span>
          </div>
          <p>{latest.result.explanation}</p>
        </>}
    </div> : help}
    {renderRangeNotice(latest)}
    {children}
    {action}
    <dialog ref={dialog} className="coach-dialog se-ai-dialog" aria-label="AI setup assessment" onClose={handleClose}>
      <header className="se-row">
        <div>
          <h3 title={snapshot.entry.title}>AI setup assessment · {snapshot.entry.title || 'EUR/USD setup'}</h3>
          <span>{snapshot.entry.direction === 'long' ? 'Long' : 'Short'} · Cutoff {setupTime(snapshot.cutoff_at)}</span>
        </div>
        <button type="button" onClick={() => dialog.current.close()}>Close</button>
      </header>
      {expanded && <div className="se-ai-body" key={latest?.id}>
        {busy && <p className="se-notice" role="status">{busy}</p>}
        {error && <p className="se-error" role="alert">{error}</p>}
        {children}
        {(!latest || !action) && help}
        {latest && <SavedAssessments completed={completed} snapshot={snapshot} renderRangeNotice={renderRangeNotice} />}
        {action && <footer className="se-row">
          {rangeStart && <span className="se-help">Selected start for next assessment · {rangeLabel(rangeStart)} ET</span>}
          {action}
        </footer>}
      </div>}
    </dialog>
  </section>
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

function SetupScore({ title, score, full, onEvidence, children }) {
  const available = Number.isFinite(score?.net_score) && score.direction !== 'insufficient_data'
  const tone = score?.direction === 'bullish' ? 'se-supported' : score?.direction === 'bearish' ? 'se-contradicted' : ''
  return <div className="se-score">
    <div className="se-row"><h4>{title}</h4>
      {score && <button type="button" aria-label={`View evidence for ${title}`} onClick={onEvidence}>Evidence <span aria-hidden="true">↓</span></button>}
    </div>
    {available ? <>
      <strong>Avg. net <span className={tone}>{signedScore(score.net_score)}</span></strong>
      <p><span className={tone}>{scoreDirection(score.direction)}</span>
        {' · '}{score.candle_count} H4 {score.candle_count === 1 ? 'candle' : 'candles'}
      </p>
      <small>Bull {scoreNumber(score.bullish_points)} · Bear {scoreNumber(score.bearish_points)}</small>
    </> : full && !score && !full.error ? <strong role="status">Loading score…</strong> : <strong>Unavailable</strong>}
    {full?.data && <small>{full.data.history_count} earlier + {score.candle_count - full.data.history_count} in session
      {full.reconstructed && ' · Reconstructed'}</small>}
    {children}
    {full?.error && <small role="alert">{full.error} {full.retry && <button type="button" onClick={full.retry}>Retry</button>}</small>}
  </div>
}

function ScoreEvidence({ title, data, detailsRef, reconstructed, children }) {
  if (!data) return null
  const { summary, candles } = data
  return <details className="se-full-score" ref={detailsRef}>
    <summary>{title} score evidence · {summary.candle_count} H4 {summary.candle_count === 1 ? 'candle' : 'candles'}</summary>
    <p>{chartStamp(chartTime(candles[0].open_time))} – {chartStamp(chartTime(candles.at(-1).close_time))}</p>
    {children}
    {reconstructed && <p>Reconstructed from saved prices and strategy rules. Older indicator history was loaded separately. The original setup is unchanged.</p>}
    {!summary.complete && <p className="se-error">Some four-factor checks were unavailable. The average requires every candle in this range.</p>}
    <TradeCandleScoreTable key={candles[0].open_time} label={`${title} candle scores`} caption="Four-factor points by completed H4 candle"
      candles={candles} average={summary} averageLabel={`${title} average`} />
  </details>
}

function SetupDetails({ snapshot, full, fullRef, range, rangeRef, zoneDetails }) {
  const { entry, market_data: market, catalog, trade_plan: plan } = snapshot
  return <div className="se-card se-details">
    <ScoreEvidence title="Full setup" data={full.data} detailsRef={fullRef} reconstructed={full.reconstructed}>
      <p>Each close has equal weight. The first {full.data?.history_count} candles precede the {snapshot.prior_session_context ? 'prior' : 'captured'} session.
        {' '}The final {snapshot.rule_evaluation.candles.length} {snapshot.rule_evaluation.candles.length === 1 ? 'row uses' : 'rows use'} its saved scores.
        {' '}Forming and later candles are excluded.</p>
    </ScoreEvidence>
    <ScoreEvidence title="Custom range" data={range} detailsRef={rangeRef}
      reconstructed={full.reconstructed && range?.candles.length > snapshot.rule_evaluation.candles.length}>
      <p>Each H4 candle from the selected open through the last captured close has equal weight. Forming and later candles are excluded.</p>
    </ScoreEvidence>
    {entry.observations && <details className="se-observations"><summary>Saved observations</summary><p>{entry.observations}</p></details>}
    {plan && <details><summary>Trade plan details</summary><SavedTradePlan plan={plan} /></details>}
    {zoneDetails}
    {market.candles.length > 0 && <MarketCandleDetails snapshot={market} setup />}
    <details><summary>Missing confirmation &amp; limits ({catalog.limitations.length})</summary>
      <ul>{catalog.limitations.map(text => <li key={text}>{text}</li>)}</ul>
    </details>
    <details><summary>All calculated evidence</summary>
      <ul>{catalog.facts.map(item => <li key={item.id}>{item.text}</li>)}</ul>
    </details>
  </div>
}

export default function SetupReview({ record, active, disabled, busy, error, onRecordTrade, onDelete, onEvaluate, onCheckStatus, onEdit, onOpenVersion }) {
  const { snapshot, evaluations } = record
  const calendar = setupCalendar(record)
  const archived = Boolean(record.versions && record.versions[0].id !== record.id)
  const latest = evaluations?.[0]
  const completed = evaluations?.filter(item => item.status === 'completed') ?? []
  const evaluation = snapshot.rule_evaluation
  const full = useFullSetupScore(record, active && Boolean(evaluation))
  const chartSnapshot = useMemo(() => setupChartSnapshot(snapshot, false, full.data ?? null), [snapshot, full.data])
  const fullRef = useRef(null)
  const rangeRef = useRef(null)
  const startButton = useRef(null)
  const preference = `setupRangeStart:${record.id}`
  const [origin, setOrigin] = useState(() => {
    try { return localStorage.getItem(preference) } catch { return null }
  })
  const candlePreference = `setupFutureCandles:${record.id}`
  const [showFuture, setShowFuture] = useState(() => {
    try { return localStorage.getItem(candlePreference) !== 'hidden' } catch { return true }
  })
  function toggleFuture() {
    setShowFuture(!showFuture)
    try { localStorage.setItem(candlePreference, showFuture ? 'hidden' : 'shown') } catch { /* Keep this view until the setup closes. */ }
  }
  const [rangeMode, setRangeMode] = useState('closed')
  const picking = rangeMode === 'pick' || rangeMode === 'invalid'
  const candles = full.data?.candles ?? evaluation?.candles
  const summaries = full.data?.range_scores ?? record.range_scores
  const range = setupRange(candles, summaries, origin)
  const loadingScores = !full.data && !full.error
  function renderRangeNotice(attempt) {
    const start = attempt?.score_context?.custom?.start
    if (!start || !range || loadingScores || start === range.start) return null
    return <p className="se-range-notice" role="status">
      Reviewed from {rangeLabel(start)} ET{' '}
      {summaries[start] && <button type="button" onClick={() => changeOrigin(start)}>Use saved start</button>}
    </p>
  }
  function changeOrigin(time) {
    setOrigin(time)
    setRangeMode('edit')
    try { localStorage.setItem(preference, time) } catch { /* Keep this selection for the current visit. */ }
  }
  function pickOrigin(time) {
    const candle = candles.find(row => chartTime(row.open_time) === time)
    if (!candle) {
      setRangeMode('invalid')
      return false
    }
    changeOrigin(candle.open_time)
    return true
  }
  function closeRange() {
    setRangeMode('closed')
    startButton.current?.focus({ preventScroll: true })
  }
  function showEvidence(ref) {
    const details = ref.current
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
    reference: snapshot.reference_price, lastClose: snapshot.market_data.candles.at(-1)?.close,
  }

  return <>
    <SetupOverview record={record} disabled={disabled} onRecordTrade={onRecordTrade} onDelete={onDelete}
      onEdit={onEdit} onOpenVersion={onOpenVersion} archived={archived} />
    <div className="se-review-grid">
      {evaluation && <div className="se-scores">
        <SetupScore title="Full setup score" score={full.data?.summary} full={full} onEvidence={() => showEvidence(fullRef)} />
        <SetupScore title="Custom range score" score={range?.summary} onEvidence={() => showEvidence(rangeRef)}>
          {range && <button type="button" className="se-range-start" ref={startButton}
            aria-expanded={rangeMode !== 'closed'} onClick={() => rangeMode === 'closed' ? setRangeMode('edit') : closeRange()}>
            Start · {rangeLabel(range.start)} ET <span aria-hidden="true">{rangeMode === 'closed' ? '▾' : '▴'}</span>
          </button>}
        </SetupScore>
      </div>}
      {selectedZone && <ZoneHistoryCard {...zoneHistory} />}
      <TradeEventCard calendar={calendar} />
      <AssessmentCard snapshot={snapshot} rangeStart={range?.start} busy={busy} error={error} completed={completed} renderRangeNotice={renderRangeNotice}
        action={!archived && <button type="button" className="se-primary" disabled={disabled || loadingScores || !range}
          onClick={() => onEvaluate(range.start, full.data?.reconstruction_key)}>
          {latest ? 'Request another assessment' : 'Generate AI assessment'}
        </button>}
        help={!full.error || archived ? <p className="se-help">{archived
          ? latest ? 'Assessments for this earlier version.' : 'No assessment was requested for this version.'
          : loadingScores ? 'Loading score history…'
          : snapshot.zones?.some(zone => zone.origin_at && zone.patterns)
            ? 'Compares zone reactions before and within your custom range, using saved scores and events at capture.'
            : 'Reviews all four score windows, setup evidence and available events at the cutoff.'}</p> : null}>
        {!archived && full.error && <p className="se-help">Full setup unavailable. Only saved session candles can be assessed.</p>}
        {latest?.status === 'failed' && <p className="se-error" role="alert">{latest.error_message}</p>}
        {latest?.status === 'pending' && <p className="se-notice">An assessment is pending. <button type="button" disabled={disabled} onClick={onCheckStatus}>Check status</button> If interrupted, a new attempt is available after five minutes.</p>}
      </AssessmentCard>
    </div>
    {range && rangeMode !== 'closed' && <SetupRangeControls range={range} candles={candles} onChange={changeOrigin}
      onClose={closeRange} picking={picking} onTogglePick={() => setRangeMode(picking ? 'edit' : 'pick')}
      invalidPick={rangeMode === 'invalid'} />}
    {active && <div className="se-market"><MarketReview includeAfter snapshot={chartSnapshot} calendar={calendar.data}
      futureCandles={{ shown: showFuture, toggle: toggleFuture }}
      evaluation={evaluation} zoneHistory={zoneHistory} onPickRangeStart={picking ? pickOrigin : undefined}
      rangeStart={range && (rangeMode !== 'closed' || range.candles.length > 1) ? chartTime(range.start) : null}
      renderSetupDetails={zoneDetails => <SetupDetails snapshot={snapshot} full={full} fullRef={fullRef}
        range={range} rangeRef={rangeRef} zoneDetails={zoneDetails} />} /></div>}
  </>
}
