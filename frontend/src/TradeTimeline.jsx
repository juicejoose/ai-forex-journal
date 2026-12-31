import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import { tradeZoneSelection, tradeZoneGroups } from './tradeZones.js'
import { ZoneHistoryCard, ZoneHistoryContent } from './SetupZoneHistory.jsx'
import { RoleBadge } from './ZoneRolePanel.jsx'
import { savedRole } from './zoneRoles.js'
import { patternLabel } from './setupPatterns.js'
import { API } from './api.js'
import { chartStamp, chartTime } from './marketChartData.js'
import TradeSessionScore, { TradeSessionEvidence } from './TradeSessionScore.jsx'
import useTodayView from './useTodayView.js'
import TradeEventCard from './TradeEventCard.jsx'
import { zonePriceFacts } from './setupHistory.js'
import useTradeScores from './useTradeScores.js'
import { TradeScoreCards,TradeScoreDetails } from './TradeScores.jsx'
import { validTradeTimeline,timelinePriceResult } from './tradeTimeline.js'
import { tradePriceLevels } from './tradeEntryChart.js'

const TradeCoach = lazy(() => import('./TradeCoach.jsx'))
const MarketChart = lazy(() => import('./MarketChart.jsx'))
const stamp = value => chartStamp(chartTime(value))

const zoneSources = {setup: 'Linked setup', entry: 'Trade entry', edits: 'Trade edit'}

function TradeChartZones({groups, count, editButton, corrected, history, selection, controls, closed, detailsRef}) {
  const showRoles = selection.zones.some(savedRole)
  return <details className="trade-chart-details zone-history" ref={detailsRef}>
    <summary>Support &amp; resistance · Zone history ({count})</summary>
    {editButton}
    {corrected && <p className="trade-help">Entry zone corrections are applied here. Original levels are under Entry reasoning &amp; observations.</p>}
    {count ? <div className="trade-score-table" tabIndex={0} role="region" aria-label="Saved chart zones">
      <table><thead><tr>
        {['Zone', ...(showRoles ? ['Original role', closed ? 'Role at exit' : 'Latest role'] : ['Type']),
          'Price range', 'Timeframe', 'Source', 'Origin (New York)', 'Last H4 close', 'Last H4 range'].map(label =>
          <th key={label} scope="col">{label}</th>)}
      </tr></thead><tbody>
        {Object.entries(groups).flatMap(([source, zones]) => zones.map(zone => {
          const current = selection.zones.find(item => item.label === zone.label)
          const facts = current?.last_close_position && zonePriceFacts(current, {basis:'last_completed_close'}, history.last_close)
          return <tr key={source + ':' + zone.label}>
            <th scope="row">{current && current.id + ' · '}{zone.label}</th>
            <td>{zone.kind === 'support' ? 'Support' : 'Resistance'}</td>
            {showRoles && <td>{savedRole(current) ? <RoleBadge value={savedRole(current)} /> : '—'}</td>}
            <td>{zone.lower}–{zone.upper}</td>
            <td>{zone.timeframe}</td><td>{current?.provenance === 'entry_correction' ? 'Entry correction' : zoneSources[source]}</td>
            <td>{zone.origin_at ? <time dateTime={zone.origin_at}>{stamp(zone.origin_at)}</time> : 'Unspecified'}</td>
            <td>{facts?.[0][1] ?? '—'}</td><td>{facts?.[1][1] ?? '—'}</td>
          </tr>
        }))}
      </tbody></table>
    </div> : <p className="trade-help">No support or resistance zones are saved for this trade.</p>}
    {selection.selectedZone && <>
      <p className="trade-help">{closed ? 'Last H4 close by exit' : 'Latest H4 close'} · {history.last_close.toFixed(5)} · {stamp(history.data_through)}. History includes up to 160 candles before entry and completed candles during the trade. Later edits apply retrospectively.</p>
      <ZoneHistoryContent {...selection} {...controls} trade />
    </>}
  </details>
}

export default function TradeTimeline({ record, active, calendar, zoneEditButton, onPriceResult, onCoachBusyChange, onCoachDirtyChange, onOpenTodayBreakdown, children }) {
  const zoneGroups = useMemo(() => tradeZoneGroups(record.context), [record.context])
  const scores=useTradeScores(record,active)
  const priceCallback=useRef(onPriceResult)
  useEffect(()=>{priceCallback.current=onPriceResult},[onPriceResult])
  const evidenceId=useId()
  const entryEvidenceRef=useRef(null), fullEvidenceRef=useRef(null), sessionEvidenceRef=useRef(null)
  const evidenceIds={entry:`${evidenceId}-entry`,full:`${evidenceId}-full`,session:`${evidenceId}-session`}
  function showEvidence(kind) {
    const target={entry:entryEvidenceRef,full:fullEvidenceRef,session:sessionEvidenceRef}[kind].current
    const details=target?.closest('details')
    if (!details) return
    details.open=true
    target.focus({preventScroll:true})
    target.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
  }
  const [view, setView] = useState(null)
  const [selected, setSelected] = useState(null)
  const [zoneId, setZoneId] = useState('all')
  const [showCloses, setShowCloses] = useState(false)
  const [showPatterns, setShowPatterns] = useState(true)
  const detailsRef = useRef(null)
  const chartRef = useRef(null)
  const savedZones = useMemo(() => Object.values(zoneGroups).flat(), [zoneGroups])
  const {zones, selectedZone, allSelected, bands, overlays} = useMemo(
    () => tradeZoneSelection(savedZones, view?.zone_history, zoneId), [savedZones, view, zoneId])
  const selection = {zones, selectedZone, allSelected, onZoneChange: setZoneId}
  const latestMatch = !allSelected && selectedZone?.patterns?.events?.at(-1)
  function selectZoneCandle(time) {
    setSelected(time)
    chartRef.current?.scrollIntoView({block:'start', behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
  }
  const [error, setError] = useState('')
  const [fetching, setFetching] = useState(false)
  const [reload, setReload] = useState(0)
  const isOpen = record.status === 'open'
  const {direction, entry_price: entryPrice} = record.entry
  const levels = useMemo(() => tradePriceLevels({direction, entryPrice}), [direction, entryPrice])
  const session = useTodayView(active && isOpen, reload)
  const id = record.id, revision = record.revision ?? 0, exitAt = record.exit?.exit_at ?? null

  useEffect(() => {
    if (!active) return
    let disposed = false, inFlight = false, controller
    async function refresh() {
      if (disposed || inFlight || document.visibilityState === 'hidden') return
      inFlight = true
      controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 90000)
      setFetching(true)
      try {
        const response = await fetch(`${API}/trades/${id}/timeline`, { signal: controller.signal, cache: 'no-store' })
        const data = await response.json().catch(() => null)
        if (!response.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Could not load the trade timeline.')
        if (!validTradeTimeline(data, id, exitAt, revision)) throw new Error('The trade changed or its chart response is unsupported. Reopen the trade to refresh its details.')
        if (!disposed) { setView(data); setError(''); priceCallback.current?.({tradeId:id,result:timelinePriceResult(data),timeline:data,error:false}) }
      } catch (err) {
        if (!disposed) priceCallback.current?.({tradeId:id,result:null,error:true})
        if (!disposed) setError(err.name === 'AbortError' ? 'The chart refresh timed out. Please retry.' : err.message)
      } finally {
        clearTimeout(timeout)
        inFlight = false
        if (!disposed) setFetching(false)
      }
    }
    function visibility() { if (document.visibilityState === 'visible') refresh() }
    refresh()
    const poll = !exitAt ? setInterval(refresh, 60000) : null
    document.addEventListener('visibilitychange', visibility)
    return () => { disposed = true; controller?.abort(); clearInterval(poll); document.removeEventListener('visibilitychange', visibility) }
  }, [id, revision, exitAt, active, reload])

  return <section className="trade-card trade-timeline" aria-label="Trade timeline">
    <div className="trade-timeline-toolbar">
      <p className="trade-help">{view ? `Checked ${stamp(view.as_of)}` : 'Trade timeline'} · {exitAt ? 'Refresh for later candles' : 'Updates every minute'} · OANDA midpoint</p>
      <button type="button" onClick={() => {setReload(value => value + 1);scores.refresh()}} disabled={fetching}>{fetching ? 'Refreshing chart…' : 'Refresh chart'}</button>
    </div>
    {error && <p className="trade-error" role="alert">{error} {view && 'Showing the last successful chart; it may be outdated.'}</p>}
    {!view && !error && <p role="status">Loading the trade’s candles and indicators…</p>}
    <TradeScoreCards scores={scores} record={record} evidenceIds={evidenceIds} onShowEvidence={showEvidence}
      sessionCard={isOpen && <TradeSessionScore session={session} evidenceId={evidenceIds.session} onShowEvidence={()=>showEvidence('session')} />}
      zoneCard={<ZoneHistoryCard detailsRef={detailsRef} {...selection} actionLabel="Evidence"
        emptyMessage={!savedZones.length ? 'No zones saved. Open Evidence to add support or resistance.'
          : !view && !error ? 'Loading zone history…' : 'Zone history unavailable. Refresh the chart to retry.'}>
        {latestMatch && <p><strong>Latest match</strong> · {patternLabel(latestMatch)}<br />{stamp(latestMatch.close_time)}</p>}
        {selectedZone && <p className="trade-zone-cutoff">{error ? 'Last successful chart' : isOpen ? 'Through' : 'Last close by exit'} · {stamp(view.zone_history.data_through)}</p>}
      </ZoneHistoryCard>}
      eventCard={isOpen && <TradeEventCard calendar={calendar} />}
      coach={<Suspense fallback={<div className="trade-coach-card" role="status">Loading AI Coach…</div>}>
        <TradeCoach record={record} active={active} latestClose={scores.error ? null : scores.value?.full_trade?.data_through ?? scores.value?.entry_score?.data_through} onBusyChange={onCoachBusyChange} onDirtyChange={onCoachDirtyChange} />
      </Suspense>}>
      {children}
    </TradeScoreCards>
    {view && <>
      {view.coverage.missing_candle_count > 0 && <p className="trade-error" role="status">{view.coverage.missing_candle_count} scheduled H4 candle(s) unavailable. See chart details below.</p>}
      {!view.candles.length && <p className="trade-help">No candle is available from entry onward yet. Showing earlier context.</p>}
      <div ref={chartRef} className="trade-chart-anchor">
        <Suspense fallback={<p role="status">Loading chart…</p>}>
          <MarketChart snapshot={view} guideRuleSet={scores.value?.rule_set} selectedTime={selected} onSelect={setSelected}
            priceLevels={levels} draftZones={bands} calendar={isOpen ? calendar.data : null} tradeTimeline
            zoneOverlay={!allSelected ? overlays[0] : undefined} allZones={allSelected && overlays.length ? overlays : undefined}
            showZoneCloses={showCloses} showZonePatterns={showPatterns} />
        </Suspense>
      </div>
      <details className="trade-chart-details"><summary>Chart details & timing</summary>
        <dl className="trade-metrics">{view.events.map(event => <div key={event.kind}><dt>{event.kind === 'entry' ? 'Entry' : 'Exit'} · actual fill</dt><dd>{event.price}<small>{stamp(event.at)}</small></dd></div>)}</dl>
        <p className="trade-help">Arrows mark the H4 candles containing each fill. Exact fill times are shown here and in the trade overview. Midpoint prices may differ from your broker fills. A full entry candle may include prices from before entry.</p>
        {exitAt && <p className="trade-help">The chart includes {view.coverage.after_exit_count ?? 0} of up to {view.coverage.after_exit_target ?? 160} candles after exit for review. Refresh later for more candles if fewer are available; closed trades do not refresh automatically.</p>}
        {view.coverage.contains_post_exit_prices && <p className="trade-help">Your exit happened partway through an H4 candle. Its full prices include movement after exit and do not affect your recorded result.</p>}
        {view.coverage.forming_count > 0 && <p className="trade-help">Forming prices and indicators change until the candle closes. They never receive strategy points or change your saved entry assessment.</p>}
        {view.coverage.exit_candle_pending && <p className="trade-help">Refresh after the exit candle’s scheduled close to see the full candle.</p>}
        {view.coverage.missing_candle_count > 0 && <p className="trade-help">Missing candles start at {stamp(view.coverage.first_missing_open)}. This can reflect a market closure or data gap; prices are never filled in.</p>}
        {view.events.some(event => !event.candle_open_time) && <p className="trade-help">An entry or exit occurred outside available candles; no marker is placed on an unrelated candle.</p>}
      </details>
    </>}
    <TradeChartZones groups={zoneGroups} count={savedZones.length} editButton={zoneEditButton} corrected={Boolean(record.context?.entry_zone_corrections)}
      detailsRef={detailsRef} history={view?.zone_history} selection={selection} closed={!isOpen}
      controls={{showCloses, onShowCloses:setShowCloses, showPatterns, onShowPatterns:setShowPatterns, onSelect:selectZoneCandle}} />
    <TradeScoreDetails value={scores.value} entryRef={entryEvidenceRef} fullRef={fullEvidenceRef} evidenceIds={evidenceIds} />
    {isOpen && session.view && !session.dataError &&
      <TradeSessionEvidence view={session.view} evidenceId={evidenceIds.session} headingRef={sessionEvidenceRef} onOpenTodayBreakdown={onOpenTodayBreakdown} />}
  </section>
}
