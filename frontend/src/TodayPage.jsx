import { API } from './api.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MarketEvidence from './MarketEvidence.jsx'
import { MarketReviewContent } from './MarketReview.jsx'
import useChartContext from './useChartContext.js'
import JournalView from './JournalView.jsx'
import { journalEditsSaved } from './journalNames.js'
import { formingColor } from './marketChartData.js'
import { formatDay } from './journalCalendar.js'
import { latestTodayScore, validTodayEvidence, summaryIsBehind } from './todaySession.js'
import { scoreDirection, scoreNumber, signedScore } from './tradeScores.js'
import useTodayView from './useTodayView.js'
import useTradeCalendar from './useTradeCalendar.js'
import TradeEventCard from './TradeEventCard.jsx'
import './TodayPage.css'

const formingSymbol = <span aria-hidden="true" style={{ color: formingColor }}>○</span>
const stamp = value => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(value))
const clock = value => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(new Date(value))
async function responseData(response, fallback) {
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : fallback)
  return data
}

function TodayScoreCard({ view, dataError, fresh, onShowEvidence }) {
  const summary = view?.rule_evaluation?.summary
  const latest = latestTodayScore(view)
  const count = view?.session.candle_count
  const scored = summary?.complete && Number.isFinite(summary.net_score)
  return <section className="today-score" aria-label="Four-factor score">
    <header>
      <h3>Four-factor score</h3>
      <button type="button" className="jv-button" aria-label="View four-factor score evidence"
        disabled={!summary} onClick={onShowEvidence}>Evidence <span aria-hidden="true">↓</span></button>
    </header>
    {scored ? <div className="today-score-net">
      <p>Avg. net · {count} H4 {count === 1 ? 'close' : 'closes'}</p>
      <div className={`ss-${summary.direction}`}>
        <strong>{signedScore(summary.net_score)}</strong>
        <span>{scoreDirection(summary.direction)}</span>
      </div>
    </div> : <p>{!view ? (dataError ? 'Score unavailable' : 'Loading score…')
      : !count ? 'Awaiting the first H4 close.' : 'Average unavailable · Incomplete factor data.'}</p>}
    {count > 0 && <div className="today-score-latest">
      <span title="Net score for the latest completed H4 candle">Latest net{latest && ` · ${latest.candle_id}`}</span>
      {latest ? <span className={`ss-${latest.direction}`}>
        <strong>{signedScore(latest.net_score)}</strong> {scoreDirection(latest.direction)}
      </span> : <span>Unavailable</span>}
    </div>}
    {scored && <dl>
      <div><dt>Avg. bull</dt><dd className="ss-bullish">{scoreNumber(summary.bullish_points)}</dd></div>
      <div><dt>Avg. bear</dt><dd className="ss-bearish">{scoreNumber(summary.bearish_points)}</dd></div>
    </dl>}
    {view && (dataError || !fresh) && <p>Last snapshot · Refresh needed</p>}
  </section>
}

export default function TodayPage({ active, busy, onBusyChange, onDirtyChange, onSaved, breakdownRef }) {
  const {view, fetching, dataError, fresh, refresh, reload, completedReload} = useTodayView(active)
  const calendar = useTradeCalendar(active, reload)
  const scoreTable = useRef(null)
  const registerScoreTable = useCallback(node => {
    scoreTable.current = node
    breakdownRef?.(node)
  }, [breakdownRef])
  function showScoreEvidence() {
    const table = scoreTable.current
    if (!table) return
    table.focus({ preventScroll: true })
    table.scrollIntoView({ block: 'start' })
  }

  const snapshot = useMemo(() => {
    if (!active || !view) return null
    return view.market_data ?? {
      analysis_kind: 'intraday', candles: [],
      session: {...view.session, start_utc: view.session.start, end_utc: view.session.end},
    }
  }, [active, view])
  const formingAt = view?.slots.some(slot => slot.status === 'forming') ? view.as_of : null
  const context = useChartContext(snapshot, {formingAt, refreshKey:completedReload})
  const refreshing = fetching || context.loading
  const [notes, setNotes] = useState('')
  const [preview, setPreview] = useState(null)
  const [saved, setSaved] = useState(null)
  const [text, setText] = useState('')
  const [journalTitle, setJournalTitle] = useState('')
  const [action, setAction] = useState('')
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const isSaved = journalEditsSaved(saved, text, journalTitle)
  const dirty = preview !== null && !isSaved
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  const staleSummary = summaryIsBehind(preview, view)
  function pending(value) { setAction(value); onBusyChange(Boolean(value)) }
  async function generate() {
    if (busy || fetching || dataError || !fresh || !view?.snapshot_id) return
    if (dirty && !window.confirm('Replace this unsaved Today summary or your edits? Save first to keep them.')) return
    setError(''); pending('generate')
    try {
      const response = await fetch(`${API}/today/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshot_id: view.snapshot_id, notes: notes.trim() }) })
      const data = await responseData(response, 'Could not generate a summary. Your previous review is still here.')
      if (!data?.entry || typeof data.generation_id !== 'string' || typeof data.draft !== 'string' || !data.draft.trim() ||
          !validTodayEvidence(data.market_data, data.rule_evaluation)) throw new Error('The server did not return a valid Today summary.')
      setPreview(data); setSaved(null); setText(data.draft); setJournalTitle(''); setSaveError('')
    } catch (err) { setError(err.message) } finally { pending('') }
  }
  async function save() {
    if (busy || !preview || isSaved || !text.trim()) return
    setSaveError(''); pending('save')
    try {
      const response = await fetch(`${API}/journals${saved ? `/${saved.id}` : ''}`, { method: saved ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(saved ? { edited_draft: text.trim(), title: journalTitle.trim() }
          : { generation_id: preview.generation_id, edited_draft: text.trim(), title: journalTitle.trim() }) })
      const data = await responseData(response, 'Could not save this review. Your text is still here.')
      if (!Number.isInteger(data?.id) || data.title !== journalTitle.trim() || typeof data.edited_draft !== 'string' || !validTodayEvidence(data.market_data, data.rule_evaluation)) {
        throw new Error('The server did not confirm a valid saved review. Check Saved journals before retrying.')
      }
      setSaved(data); setText(data.edited_draft); setJournalTitle(data.title ?? ''); onSaved()
    } catch (err) { setSaveError(err.message) } finally { pending('') }
  }

  return <section id="today-panel" aria-label="Today" hidden={!active} tabIndex={0} className="today-page">
    {active && <>
      <header className="page-heading"><div><h2>Today</h2>
        <p>EUR/USD · H4 · Four-factor v8</p></div>
        <button className="jv-button jv-primary" type="button" onClick={refresh} disabled={refreshing || busy}>{refreshing ? 'Refreshing…' : 'Refresh data'}</button>
      </header>
      <div className="today-overview">
        <section className="today-session" aria-label="Session summary">
          {dataError && <p role="alert" className="jv-error" ref={!view ? breakdownRef : undefined} tabIndex={-1}>{dataError} {view && 'Showing the last successful snapshot; it may be outdated.'}</p>}
          {!view && !dataError && <p role="status">Loading today’s session…</p>}
          {view && <>
            <div className="today-window">
              <h3>{formatDay(view.journal_date)}</h3>
              <span className="today-coverage"><strong>{view.session.candle_count} / 6</strong> closed</span>
            </div>
            {!fresh && <p className="today-notice" role="status">Refresh needed · Last checked {stamp(view.as_of)}.</p>}
            {view.market_closure && <p className="today-notice" role="status">
              Market closed — {view.market_closure.name}. Reopens {stamp(view.market_closure.reopens_at)}.
              {snapshot?.data_through && <> Showing completed H4 data through {stamp(snapshot.data_through)}.</>}
            </p>}
            <ol className="today-slots" aria-label="Six session candles">{view.slots.map(slot => <li key={slot.candle_id} className={`today-slot today-${slot.status}`}
              aria-label={`${slot.candle_id} · ${clock(slot.open_time)} – ${clock(slot.close_time)} · ${slot.status === 'completed' ? 'Completed' : slot.status === 'forming' ? 'Forming, score pending' : 'Upcoming, pending'}`}>
              <span aria-hidden="true">{slot.status === 'completed' ? '✓' : slot.status === 'forming' ? formingSymbol : '·'}</span><strong aria-hidden="true">{slot.candle_id}</strong>
            </li>)}</ol>
            {view.market_data
              ? <MarketEvidence snapshot={snapshot} showCandleDetails={false} />
              : <div className="today-empty">
                  <h3 ref={breakdownRef} tabIndex={-1}>Waiting for the first completed candle</h3>
                  <p>The first H4 candle closes at {clock(view.slots[0].close_time)}. Scores and an AI review become available after that close. Previous-session candles provide indicator history only.</p>
                </div>}
            <details className="today-details">
              <summary>Session details <span>Updated {clock(view.as_of)} · Every minute</span></summary>
              <div>
                <p>{stamp(view.session.start)} → {stamp(view.session.end)}</p>
                <p>New York session · 5 PM to 5 PM. ✓ Completed · {formingSymbol} Forming · · Upcoming. Pending candles have no score.</p>
                <ol className="today-slot-times">{view.slots.map(slot => <li key={slot.candle_id}>
                  <strong>{slot.candle_id}</strong><span>{clock(slot.open_time)} – {clock(slot.close_time)}</span>
                  <span>{slot.status === 'completed' ? 'Completed' : slot.status === 'forming' ? 'Forming · score pending' : 'Upcoming · pending'}</span>
                </li>)}</ol>
                <p>Refreshes completed candles and the forming chart candle every minute while this page is visible. The backend must be running. AI summaries refresh only when you request them.</p>
              </div>
            </details>
          </>}
        </section>
        <TodayScoreCard view={view} dataError={dataError} fresh={fresh} onShowEvidence={showScoreEvidence} />
        <TradeEventCard calendar={calendar} title="Economic events" />
      </div>
      {context.error && <p role="alert" className="jv-error">{context.error} Chart data may be outdated. Use Refresh data to retry.</p>}
      {view && <MarketReviewContent snapshot={snapshot} chart={context.chart} calendar={calendar.data}
        evaluation={view.rule_evaluation} guideRuleSet={view.chart_rule_set} breakdownRef={registerScoreTable} />}
      <section className="today-ai" aria-labelledby="today-ai-heading"><div><p className="jv-eyebrow">YOUR SESSION REVIEW</p><h3 id="today-ai-heading">Generate when you’re ready</h3>
        <p>The AI uses completed candles and Python scores. Scheduled events provide timing context only, using the calendar recorded by the last completed H4 close.</p>
        {view?.market_data?.event_timing?.coverage === 'unavailable' && <p>No calendar was available at that close. The review will use market data and scores alone.</p>}
        {view?.market_data?.event_timing?.coverage === 'limited' && <p>Calendar coverage was limited at that close.</p>}</div>
        <label htmlFor="today-notes">Your observations <span>(optional)</span></label>
        <textarea id="today-notes" value={notes} maxLength={10000} rows={3} onChange={event => setNotes(event.target.value)} disabled={busy} placeholder="What would you like to review about the session so far?" />
        <div className="today-ai-actions"><span>{notes.length.toLocaleString()} / 10,000</span><button className="jv-button jv-primary" type="button" onClick={generate} disabled={busy || fetching || Boolean(dataError) || !fresh || !view?.snapshot_id}>
          {action === 'generate' ? 'Writing summary…' : preview ? 'Refresh AI summary' : 'Generate AI summary'}</button></div>
        {error && <p className="jv-error" role="alert">{error}</p>}
      </section>
      {staleSummary && <p className="today-notice" role="status">The live data has changed since this summary was generated. The review below still uses its original snapshot. Refresh the AI summary when ready.</p>}
      {saved && <p className="today-refresh">Saved as journal #{saved.id} in Saved journals for {formatDay(saved.journal_date)}. Reopen or delete it there.</p>}
      {preview && <JournalView key={preview.generation_id} preview={preview} savedJournal={saved} text={text} name={journalTitle} onNameChange={setJournalTitle} onChange={setText} onSave={save}
        busy={busy} saving={action === 'save'} isSaved={isSaved} error={saveError} showEvidence={false} />}
    </>}
  </section>
}
