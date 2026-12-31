import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { API } from './api.js'
import { chartStamp, chartTime } from './marketChartData.js'
import { drawnZone, localInputTime } from './setupDrawing.js'
import { tradeCopyAvailable, tradeCopyCutoff, tradeZoneChoices } from './tradeZones.js'
import { entryChartFields, entryChartPosition, entryChartWindow, exitChartPosition, tradeEditWindow, previewTradeExit, pickTradeField, pickTradeOrigin, tradePriceLevels } from './tradeEntryChart.js'

const MarketChart = lazy(() => import('./MarketChart.jsx'))
const noZones = []

export default function TradeEntryChart({active, guideRuleSet, form, onEdit, cutoff, linkedZones = noZones,
  disabled, editing = false, zonesOnly = false, initialTimeline, exitAt, chartRef, picker, onPickerChange:setPicker, onChartReady}) {
  const [visible,setVisible] = useState(true)
  const [around,setAround] = useState(() => cutoff ? localInputTime(cutoff) : '')
  const [request,setRequest] = useState(() => ({at:cutoff || null, timeline:tradeEditWindow(initialTimeline)}))
  const [loaded,setLoaded] = useState(null)
  const [fetchError,setFetchError] = useState(null)
  const [selection,setSelection] = useState(null)
  const {tool, feedback, originKey} = picker
  const source = request.timeline ?? (loaded?.request === request ? loaded.snapshot : null)
  const chart = useMemo(() => previewTradeExit(source, exitAt), [source, exitAt])
  const ready = Boolean(active && visible && chart)
  useEffect(() => { onChartReady(ready) }, [onChartReady, ready])
  const error = fetchError?.request === request ? fetchError.message : ''
  const {direction,entryPrice,stopLoss,takeProfit,zoneBoundary,entryAt} = form
  const zones = editing ? form.reviewZones : form.entryZones
  const fillTime = editing && entryAt === localInputTime(cutoff) ? cutoff : entryAt
  const entry = entryChartPosition(chart?.candles ?? [], fillTime)
  const exit = exitChartPosition(chart?.candles ?? [], exitAt, fillTime)
  const chosenTime = selection?.entryAt === entryAt ? selection?.time : null
  const selected = chosenTime ?? entry?.time ?? loaded?.selected
  const candle = chart?.candles.find(row=>chartTime(row.open_time)===selected)
  const setSelected = time => setSelection({time,entryAt})
  const loadEntry = entry?.outside && request.entryAt !== entryAt && Boolean(chart || error)
  const allZones = useMemo(() => tradeZoneChoices(linkedZones, form.entryZoneCorrections ?? [], zones),
    [linkedZones, form.entryZoneCorrections, zones])
  const copyCutoff = tradeCopyCutoff(editing, fillTime, exitAt)
  const visibleZones = useMemo(() => allZones.filter(zone => tradeCopyAvailable(zone, copyCutoff)), [allZones, copyCutoff])
  const originZone = originKey && allZones.find(zone => zone.key === originKey)
  const entryOrigin = originKey && (!editing || form.entryZoneCorrections.some(zone => zone?.key === originKey))
  const zoneTool = tool === 'support' || tool === 'resistance'
  const maxZones = allZones.length >= 8
  const levels = useMemo(() => tradePriceLevels({direction, entryPrice, stopLoss, takeProfit}),
    [direction, entryPrice, stopLoss, takeProfit])

  useEffect(() => {
    if (!active || !visible || request.timeline) return
    const controller = new AbortController()
    let disposed = false
    const timeout = setTimeout(()=>controller.abort(),90000)
    async function load() {
      try {
        const query = request.at ? '?' + new URLSearchParams({at:request.at}) : ''
        const response = await fetch(`${API}/trade-entry-chart${query}`,{signal:controller.signal,cache:'no-store'})
        const data = await response.json().catch(()=>null)
        if (!response.ok) throw new Error(typeof data?.detail==='string' ? data.detail : 'Could not load the entry chart.')
        const result = entryChartWindow(data,request.at)
        if (!disposed) {
          setLoaded({...result,request})
          setSelection(null)
          setFetchError(null)
        }
      } catch (err) {
        if (!disposed) setFetchError({request,message:err.name==='AbortError' ? 'The chart request timed out.' : err.message})
      } finally {clearTimeout(timeout)}
    }
    load()
    return () => {disposed=true; clearTimeout(timeout); controller.abort()}
  },[active,visible,request])

  useEffect(() => {
    if (!active || !visible || !loadEntry) return
    const timer = setTimeout(() => {
      setAround(entryAt)
      setRequest({at:new Date(entryAt).toISOString(),entryAt})
    }, 500)
    return () => clearTimeout(timer)
  }, [active,visible,loadEntry,entryAt])

  function chooseTool(next) {
    setPicker({tool:next})
    if (zoneBoundary != null) onEdit({zoneBoundary:null})
  }
  function loadWindow(latest=false) {
    const time = around && !latest ? new Date(around) : null
    if (time && (!Number.isFinite(time.getTime()) || time.getTime()>Date.now())) {
      setPicker({...picker,feedback:'Choose a past chart time.'})
      return
    }
    if (latest) setAround('')
    chooseTool(null); setRequest({at:time ? time.toISOString() : null,entryAt})
  }
  function applyPoint(point) {
    if (disabled || !tool || !point?.candle) return
    try {
      setSelected(chartTime(point.candle.open_time))
      if (originKey) {
        onEdit(pickTradeOrigin(form, originKey, point.candle, fillTime))
        setPicker({feedback:(originZone?.label || 'Zone') + ' origin set to ' + chartStamp(chartTime(point.candle.open_time)) + '.'})
      } else if (zoneTool) {
        if (zoneBoundary == null) {
          onEdit({zoneBoundary:point.price})
          return
        }
        const zone = drawnZone(tool,zoneBoundary,point.price,allZones,crypto.randomUUID())
        if (!zone) throw new Error('Choose a valid zone range. Up to eight zones can be saved.')
        const next = [...zones,zone]
        onEdit(editing ? {reviewZones:next, zonesEdited:true, zoneBoundary:null} : {entryZones:next, zoneBoundary:null})
        setPicker({feedback:zone.label + ' added.'})
      } else {
        const patch = pickTradeField(tool,point.price)
        onEdit(patch)
        setPicker({feedback:entryChartFields[tool] + ' set to ' + patch[tool] + '.'})
      }
    } catch (err) {setPicker({...picker,feedback:err.message})}
  }
  return <section ref={chartRef} tabIndex={-1} className="trade-entry-chart" aria-label={editing ? 'Trade edit chart' : 'Trade entry chart picker'}
    onKeyDown={e=>{if (e.key==='Escape' && tool) {e.preventDefault(); chooseTool(null)}}}>
    <div className="trade-row">
      <h4>{zonesOnly ? 'Mark your zones' : 'Pick from chart'}</h4>
      {!editing && <button type="button" aria-expanded={visible}
        onClick={()=>{setVisible(!visible);chooseTool(null)}}>{visible ? 'Hide chart' : 'Show chart'}</button>}
    </div>
    {visible && <>
      {!editing && <div className="trade-window-controls"><label>Chart around · {Intl.DateTimeFormat().resolvedOptions().timeZone}
        <input type="datetime-local" value={around} onChange={e=>setAround(e.target.value)} /></label>
        <button type="button" onClick={()=>loadWindow()}>Load chart</button>
        {around && <button type="button" onClick={()=>loadWindow(true)}>Latest candles</button>}</div>}
      {error && <p role="alert" className="trade-error">{error} You can still edit the fields manually or reload the chart.</p>}
      {editing && error && <button type="button" onClick={()=>setRequest(current=>({...current}))}>Retry chart</button>}
      {!chart && !error && <p role="status">Loading EUR/USD candles…</p>}
      {chart && entry && entry.time === null && !loadEntry &&
        <p className="trade-help" role="status">No H4 candle in this chart covers the entry time.</p>}
      {chart && <>
        <div className="trade-pick-tools" role="group" aria-label="Field to set on chart">
          {Object.entries({...(zonesOnly ? {} : entryChartFields),support:'Draw support',resistance:'Draw resistance'}).map(([key,label])=>
            <button key={key} type="button" disabled={disabled || (maxZones && ['support','resistance'].includes(key))}
              aria-pressed={tool===key} onClick={()=>chooseTool(tool===key ? null : key)}>{label}</button>)}
          {tool && <button type="button" onClick={()=>chooseTool(null)}>Cancel selection</button>}
        </div>
        <p className="trade-help" role="status">{originKey ?
          `Select a completed H4 candle${entryOrigin ? ' that closed by entry' : ''} to set the origin of ${originZone?.label || 'this zone'}.` :
          zoneTool ? (zoneBoundary == null ? 'Tap the first boundary of the ' + tool + ' zone.' :
          'First boundary ' + zoneBoundary.toFixed(5) + '. Tap the second boundary.') : tool ?
          'Tap the price pane to set ' + entryChartFields[tool].toLowerCase() + '.' :
          zonesOnly ? 'Tap two prices to draw a zone, or enter the levels manually.' :
          'Pick a stop or target with one tap. To draw a zone, tap its two price boundaries in either order.'}</p>
      </>}
      <p className="trade-pick-feedback" role="status">{feedback}</p>
      {chart && active && <Suspense fallback={<p role="status">Opening chart…</p>}>
        <MarketChart snapshot={chart} guideRuleSet={guideRuleSet} selectedTime={chosenTime} defaultTime={selected} onSelect={setSelected} entryPosition={entry} exitPosition={exit} compactMarkers={editing} priceLevels={levels} draftZones={visibleZones}
          drawing={tool && !disabled ? {kind:tool,first:zoneBoundary} : null} onDrawingPoint={applyPoint} />
        {tool && candle && <div className="trade-pick-tools" role="group" aria-label="Use selected candle">
          {originKey ? <button type="button" disabled={disabled} onClick={()=>applyPoint({candle})}>Use selected candle as origin</button>
            : ['open','high','low','close'].map(key=><button type="button" key={key} disabled={disabled}
              onClick={()=>applyPoint({candle,price:candle[key]})}>Use {key==='close' && candle.complete===false ? 'latest' : key} · {candle[key].toFixed(5)}</button>)}
        </div>}
      </Suspense>}
    </>}
  </section>
}
