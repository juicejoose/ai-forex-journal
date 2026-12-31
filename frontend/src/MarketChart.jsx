import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { CandlestickSeries, LineSeries, HistogramSeries, LineStyle, CrosshairMode, createChart, createSeriesMarkers } from 'lightweight-charts'
import { buildChartData, candleLabel, chartMarkerDisplay, chartNumber, chartStamp, chartTick, chartTime, formingColor, formingMarker, indicatorSeries } from './marketChartData.js'
import { factorDescription } from './strategyDescriptions.js'
import { formatChange, changeTone } from './journalCalendar.js'
import { allZoneMarkers, zoneBoundaryLines, zoneChartMarkers, zoneHistoryBands } from './setupHistory.js'
import { chartShadeBounds, defaultChartRange, restoreDefaultView, rightOffset, zoomedRange, zoomOutStep } from './chartView.js'
import { ChartMarkerRows } from './ChartMarkerRows.js'
import { ZoneBands, zoneColor } from './ZoneBands.js'
import { roleBands, roleColor } from './zoneRoleChart.js'
import { roleLabel, savedRole } from './zoneRoles.js'
import { zoneTestsByCandle } from './zoneTesting.js'
import { draftBands, drawingPoint, savedSetupBands } from './setupDrawing.js'
import { eventsByCandle } from './tradeEvents.js'
import { tradeTimelineMarkers, timelineCandleState } from './tradeTimeline.js'
import './MarketChart.css'

const colors = { up: '#249c79', down: '#d65e70', ema: '#598cec', sma: '#249c79', ma: '#ab78e5', raw: '#84949d', event: '#ff4500' }
const momentumColors = { lime: '#2bbf91', green: '#217e68', red: '#e36578', maroon: '#9e4a63' }
const directions = { bullish: 'Bullish lean', bearish: 'Bearish lean', mixed: 'Mixed', neutral: 'Neutral', insufficient_data: 'Insufficient data' }
const points = value => Number.isFinite(value) ? String(value) : '—'
// Use the same target heights for the chart proportions and the overlay labels.
const priceHeight = 450
const indicatorHeight = 134
const paneSizes = { '--mc-price-height': priceHeight + 'px', '--mc-indicator-height': indicatorHeight + 'px' }

function positionShade(overlay, bounds) {
  if (!overlay) return
  overlay.style.display = bounds ? 'block' : 'none'
  if (!bounds) return
  overlay.style.left = `${bounds.left}px`
  overlay.style.width = `${bounds.width}px`
  overlay.style.borderLeftWidth = bounds.showEdge ? '1px' : '0'
}

function ChartEvents({byCandle, selectedTime, onSelect}) {
  if (!byCandle.size) return null
  const selectedEvents = byCandle.get(selectedTime)
  return <div className="mc-events" style={{'--event-color': colors.event}}>
    <label>
      <span>Economic events</span>
      <select value={selectedEvents ? selectedTime : ''} onChange={e => onSelect(Number(e.target.value))}>
        <option value="" disabled>Choose an event candle</option>
        {Array.from(byCandle, ([time, events]) =>
          <option key={time} value={time}>{chartStamp(chartTime(events[0].at))} · {events.map(e => e.title).join(' / ')}</option>)}
      </select>
    </label>
    {selectedEvents && <ul>{selectedEvents.map(event => <li key={event.at + event.currency + event.title}>
      <time dateTime={event.at}>{chartStamp(chartTime(event.at))}</time> · {event.currency} · <a href={event.url} target="_blank" rel="noreferrer">{event.title}</a>
      {event.release && <> · Published {chartStamp(chartTime(event.release.at))} · <a href={event.release.url} target="_blank" rel="noreferrer">{event.release.result || 'Published decision'}</a></>}
    </li>)}</ul>}
  </div>
}

function SelectedCandle({ row, hasEvaluation, tradeTimeline, entryChart }) {
  if (!row) return null
  const { candle, score } = row
  const indicators = candle.indicators ?? {}
  const squeeze = indicators.squeeze ?? {}
  const change = (candle.close - candle.open) / candle.open * 100
  return <div className="mc-selection">
    <div className="mc-selection-heading">
      <div><p className="jv-eyebrow">{entryChart || tradeTimeline || candle.complete === false || candle.timeline_phase === 'after_review' ? timelineCandleState(candle).toUpperCase() : row.analyzed ? 'SELECTED CANDLE' : score ? 'FULL SETUP · EARLIER CANDLE' : 'EARLIER CONTEXT · OUTSIDE REVIEW'}</p>
        <h4>{score?.candle_id ? `${score.candle_id} · ` : ''}{candleLabel(candle)}</h4></div>
      <strong className={`jv-tone-${changeTone(change)}`}>{formatChange(change)}</strong>
    </div>
    <dl className="mc-values">
      {['open', 'high', 'low', 'close'].map(key => <div key={key}><dt>{key === 'close' && candle.complete === false ? 'Latest' : key}</dt><dd>{chartNumber(candle[key])}</dd></div>)}
      <div><dt>EMA20</dt><dd>{chartNumber(indicators.ema20)}</dd></div>
      <div><dt>SMA190</dt><dd>{chartNumber(indicators.sma190)}</dd></div>
      <div><dt>RSI14</dt><dd>{chartNumber(indicators.rsi14, 2)}</dd></div>
      <div><dt>RSI MA · SMA14</dt><dd>{chartNumber(indicators.rsi14_sma14, 2)}</dd></div>
      <div><dt>Momentum</dt><dd>{chartNumber(squeeze.momentum)}</dd></div>
      <div><dt>Squeeze</dt><dd>{squeeze.state ?? 'Unavailable'}{squeeze.released ? ' · Released' : ''}</dd></div>
    </dl>
    {score ? <>
      <div className="mc-score-line"><strong>{directions[score.direction] ?? 'Unavailable'}</strong>
        <span><b className="ss-bullish">{points(score.bullish_points)} bull</b> / <b className="ss-bearish">{points(score.bearish_points)} bear</b></span>
        <span>Net {score.direction === 'insufficient_data' ? 'unavailable' : points(score.net_score)}</span></div>
      {score.factors && <div className="mc-factors">{score.factors.map(factor => <div key={factor.factor_id}>
        <span>{factor.name}</span><strong className={`ss-${factor.outcome}`}>{factor.outcome === 'bullish' ? `+${factor.bullish_points} Bull`
          : factor.outcome === 'bearish' ? `+${factor.bearish_points} Bear` : factor.outcome === 'neutral' ? 'Neither' : 'Unavailable'}</strong>
        <small>{factorDescription(factor)}</small></div>)}</div>}
    </> : !entryChart && <p className="mc-help">{candle.complete === false ? 'Forming candle: prices and indicators are provisional. It has no strategy score and is excluded from saved AI analysis.' : candle.timeline_phase === 'after_review' ? 'Later candles are chart context only. They do not contribute to the saved review or its strategy scores.' : tradeTimeline ? 'Timeline indicators are market context only. The entry assessment uses its own frozen evidence.' : !row.analyzed ? 'This candle is outside the period in the session or range breakdown.'
      : hasEvaluation ? 'Strategy results are unavailable for this candle.' : 'Written strategy review · this journal has no Python factor scores.'}</p>}
  </div>
}

export default function MarketChart({ snapshot, evaluation, guideRuleSet, selectedTime, defaultTime, onSelect, rangeStart, zoneOverlay, allZones, showZoneCloses = false, showZonePatterns = false, frozen = false, draftZones, drawing, onDrawingPoint, tradeTimeline = false, controlsAbovePlot = tradeTimeline, priceLevels, entryPosition, exitPosition, compactMarkers = false, calendar, futureCandles, headerAction }) {
  const id = useId()
  const hostRef = useRef(null)
  const shadeRef = useRef(null)
  const futureShadeRef = useRef(null)
  const apiRef = useRef(null)
  const selectRef = useRef(onSelect)
  const drawingRef = useRef(null)
  const [rawRsi, setRawRsi] = useState(true)
  const [hovered, setHovered] = useState(null)
  const showFuture = futureCandles?.shown
  const model = useMemo(() => buildChartData(snapshot, evaluation, guideRuleSet), [snapshot, evaluation, guideRuleSet])
  const hasFutureContext = showFuture && model.endIndex >= 0 && model.endIndex < model.rows.length - 1
  // During a market closure a new trade can have only pre-entry history.
  const zoneModel = useMemo(() => tradeTimeline && model.endIndex < 0
    ? { ...model, startIndex: 0, endIndex: model.historyCount - 1 } : model, [model, tradeTimeline])
  const combined = useMemo(() => allZones && allZoneMarkers(allZones, zoneModel, showZoneCloses, showZonePatterns),
    [allZones, zoneModel, showZoneCloses, showZonePatterns])
  const levels = useMemo(() => zoneOverlay ? [zoneOverlay]
    : allZones?.map(zone => ({ ...zone, label: `${zone.id} · ${zone.label}` })), [zoneOverlay, allZones])
  const historyBands = useMemo(() => zoneHistoryBands(levels, zoneModel), [levels, zoneModel])
  const testsByTime = useMemo(() => zoneTestsByCandle(levels, zoneModel), [levels, zoneModel])
  const setupBands = useMemo(() => levels && !tradeTimeline ? savedSetupBands(levels, model.rows) : null,
    [levels, tradeTimeline, model.rows])
  const referenceZones = setupBands?.filter(band => band.referenceOnly) ?? []
  const roles = useMemo(() => new Map(levels?.map(zone => [zone.label, savedRole(zone)])), [levels])
  const calendarMarkers = useMemo(() => eventsByCandle(calendar, model.rows), [calendar, model])
  const hasRows = model.rows.length > 0
  const formingRow = model.rows.find(row => row.candle.complete === false)
  const formingAsOf = formingRow?.candle.as_of ?? snapshot?.as_of ?? snapshot?.chart_followup?.as_of
  const showRaw = rawRsi || !model.hasRsiMa || model.rsiSource === 'RSI14'
  const selected = useMemo(() => model.rows.find(row => row.time === selectedTime)
    ?? model.rows.find(row => row.time === defaultTime) ?? model.rows.at(-1), [model, selectedTime, defaultTime])
  const selectedIndex = model.rows.indexOf(selected)
  const hoveredRow = drawing ? null : model.rows.find(row => row.time === hovered)
  const inspected = hoveredRow ?? selected
  const markerTime = drawing ? null : hoveredRow?.time ?? selectedTime
  const entryChart = snapshot?.analysis_kind === 'trade_entry_chart'
  const entryOpen = entryPosition?.time
  const entryAt = entryPosition?.at
  const exitOpen = exitPosition?.time
  const exitAt = exitPosition?.at
  const period = tradeTimeline ? 'Trade' : snapshot?.analysis_kind === 'custom_range' ? 'Range' : 'Session'
  const partial = snapshot?.analysis_kind === 'intraday' && !snapshot.session?.complete
  const identity = tradeTimeline ? `trade-${snapshot.trade_id}` : `${snapshot?.analysis_kind ?? 'daily'}-${snapshot?.session?.start_utc}-${snapshot?.session?.end_utc}`

  useEffect(() => { selectRef.current = onSelect }, [onSelect])

  useEffect(() => { drawingRef.current = drawing ? onDrawingPoint : null }, [drawing, onDrawingPoint])

  // Create once per review. Subsequent Today polls replace data without resetting zoom.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const theme = () => {
      const style = getComputedStyle(host)
      return { background: { color: style.getPropertyValue('--bg').trim() },
        textColor: style.getPropertyValue('--text').trim() }
    }
    const chart = createChart(host, {
      autoSize: true, layout: { ...theme(), fontSize: 11, attributionLogo: true,
        panes: { enableResize: false, separatorColor: 'rgba(130,130,150,0.15)' } },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(130,130,150,0.12)' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderVisible: false, minimumWidth: 76 },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, tickMarkFormatter: chartTick,
        rightOffset, shiftVisibleRangeOnNewBar: false },
      localization: { locale: 'en-US', timeFormatter: chartStamp },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true },
    })
    const priceFormat = { type: 'price', precision: 5, minMove: 0.00001 }
    const lineOptions = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: true, priceFormat }
    const markerRows = new ChartMarkerRows()
    const candles = chart.addSeries(CandlestickSeries, { upColor: colors.up, downColor: colors.down,
      autoscaleInfoProvider: original => markerRows.fit(original()),
      wickUpColor: colors.up, wickDownColor: colors.down, borderVisible: false, priceFormat,
      priceLineVisible: true, priceLineStyle: LineStyle.Dotted })
    const ema = chart.addSeries(LineSeries, { ...lineOptions, color: colors.ema, lineWidth: 2 })
    const sma = chart.addSeries(LineSeries, { ...lineOptions, color: colors.sma, lineWidth: 2 })
    const zoneOptions = { ...lineOptions, color: '#d8a64b', lineWidth: 1, lineStyle: LineStyle.Dashed,
      crosshairMarkerVisible: false, autoscaleInfoProvider: () => null }
    const rsiMa = chart.addSeries(LineSeries, { ...lineOptions, color: colors.ma, lineWidth: 2,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, 1)
    const rsi = chart.addSeries(LineSeries, { ...lineOptions, color: colors.raw, lineWidth: 1,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 } }, 1)
    rsiMa.priceScale().applyOptions({ autoScale: true, scaleMargins: { top: 0.05, bottom: 0.05 } })
    const momentum = chart.addSeries(HistogramSeries, { ...lineOptions, base: 0 }, 2)
    // Set price padding after creating the panes so the indicators keep their own scales.
    candles.priceScale().applyOptions({ scaleMargins: { top: 0.14, bottom: 0.08 } })
    momentum.createPriceLine({ price: 0, color: '#87919d', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false })
    chart.panes()[0].setStretchFactor(priceHeight)
    chart.panes()[1].setStretchFactor(indicatorHeight)
    chart.panes()[2].setStretchFactor(indicatorHeight)
    const markers = createSeriesMarkers(candles, [])
    const zoneBands = new ZoneBands()
    candles.attachPrimitive(zoneBands)
    candles.attachPrimitive(markerRows)
    const state = { chart, candles, ema, sma, zoneOptions, zoneLines: [], rsiMa, rsi, momentum, markers, markerRows, zoneBands, rows: [], guides: [], levels: [], initialized: false }
    function shade() {
      const bounds = chartShadeBounds(chart.timeScale(), state, state.showFuture)
      positionShade(shadeRef.current, bounds.review)
      positionShade(futureShadeRef.current, bounds.future)
    }
    state.shade = shade
    apiRef.current = state
    const handleClick = event => {
      if (drawingRef.current) {
        const point = drawingPoint(event, state.rows, y => candles.coordinateToPrice(y))
        if (point) drawingRef.current(point)
        return
      }
      if (typeof event.time === 'number' && state.rows.some(row => row.time === event.time)) selectRef.current?.(event.time)
    }
    const handleHover = event => setHovered(typeof event.time === 'number' ? event.time : null)
    chart.subscribeClick(handleClick)
    chart.subscribeCrosshairMove(handleHover)
    chart.timeScale().subscribeVisibleLogicalRangeChange(shade)
    chart.timeScale().subscribeSizeChange(shade)
    const preference = window.matchMedia('(prefers-color-scheme: dark)')
    const updateTheme = () => chart.applyOptions({ layout: theme() })
    preference.addEventListener('change', updateTheme)
    return () => {
      preference.removeEventListener('change', updateTheme)
      chart.unsubscribeClick(handleClick)
      chart.unsubscribeCrosshairMove(handleHover)
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(shade)
      chart.timeScale().unsubscribeSizeChange(shade)
      chart.remove()
      apiRef.current = null
    }
  }, [identity, hasRows])

  useEffect(() => {
    const api = apiRef.current
    if (!api || !model.rows.length) return
    const { rows } = model
    const range = api.chart.timeScale().getVisibleLogicalRange()
    const previousFirst = api.rows?.[0]?.time
    const shiftedBy = previousFirst === undefined ? 0 : Math.max(0, rows.findIndex(row => row.time === previousFirst))
    const expandedContext = snapshot?.chart_context?.reconstructed_context === true
    api.rows = rows
    api.startIndex = model.startIndex
    api.endIndex = model.endIndex
    api.candles.setData(rows.map(({ time, candle }) => ({ time, open: candle.open, high: candle.high, low: candle.low, close: candle.close, ...(candle.complete === false ? {borderVisible:true,borderColor:'#d8a64b',wickColor:'#d8a64b'} : {}) })))
    api.ema.setData(indicatorSeries(rows, values => values.ema20))
    api.sma.setData(indicatorSeries(rows, values => values.sma190))
    api.rsiMa.setData(indicatorSeries(rows, values => values.rsi14_sma14))
    api.rsi.setData(indicatorSeries(rows, values => values.rsi14))
    api.momentum.setData(indicatorSeries(rows, values => values.squeeze?.momentum).map((point, index) => ({
      ...point, color: momentumColors[rows[index].candle.indicators?.squeeze?.histogram_color] ?? colors.raw,
    })))
    for (const guide of api.guides) guide.series.removePriceLine(guide.line)
    const guideSeries = model.rsiSource === 'RSI MA' ? api.rsiMa : api.rsi
    // Fit both the visible readings and their strategy thresholds in the RSI pane.
    const levels = model.guides.map(guide => guide.value)
    const fitThresholds = original => {
      const info = original()
      if (!info?.priceRange) return info
      return { ...info, priceRange: {
        minValue: Math.min(info.priceRange.minValue, ...levels),
        maxValue: Math.max(info.priceRange.maxValue, ...levels),
      } }
    }
    for (const series of [api.rsiMa, api.rsi]) {
      series.applyOptions({ autoscaleInfoProvider: series === guideSeries && levels.length ? fitThresholds : null })
    }
    api.guides = model.guides.map(guide => ({ series: guideSeries, line: guideSeries.createPriceLine({
      price: guide.value, color: guide.proximity ? '#94808b' : '#78659b', lineWidth: 1,
      lineStyle: guide.proximity ? LineStyle.Dotted : LineStyle.Dashed, axisLabelVisible: true,
    }) }))
    if (!api.initialized || (expandedContext && !api.contextExpanded) || api.showFuture !== showFuture) {
      api.chart.timeScale().setVisibleLogicalRange(defaultChartRange(rows.length))
      api.initialized = true
    } else if (range) api.chart.timeScale().setVisibleLogicalRange({from:range.from+shiftedBy,to:range.to+shiftedBy})
    api.showFuture = showFuture
    api.contextExpanded = expandedContext
    api.shade()
  }, [model, identity, showFuture, snapshot?.chart_context?.reconstructed_context])

  useEffect(() => { apiRef.current?.rsi.applyOptions({ visible: showRaw }) }, [showRaw, identity])

  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    const lines = zoneBoundaryLines(levels, zoneModel)
    while (api.zoneLines.length > lines.length) api.chart.removeSeries(api.zoneLines.pop())
    lines.forEach((data, index) => {
      api.zoneLines[index] ??= api.chart.addSeries(LineSeries, api.zoneOptions)
      api.zoneLines[index].setData(data)
    })
  }, [levels, zoneModel, identity])

  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    for (const line of api.levels) api.candles.removePriceLine(line)
    api.levels = (priceLevels ?? []).map(level=>api.candles.createPriceLine({
      ...level, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true,
    }))
  }, [priceLevels, identity, hasRows])

  const markerDisplay = useMemo(() => {
    if (!selected) return chartMarkerDisplay([])
    const first = model.rows[model.startIndex]
    const markers = tradeTimeline ? tradeTimelineMarkers(snapshot, model.rows) : []
    if (period === 'Range' && first) {
      markers.push({ time: first.time, position: 'belowBar', shape: 'circle', color: colors.ma, text: 'Range start' })
    }
    if (rangeStart != null && rangeStart !== selected.time) {
      markers.push({ time: rangeStart, position: 'aboveBar', shape: 'arrowDown', color: colors.ema, text: 'Range start' })
    }
    markers.push({ time: selected.time, position: 'aboveBar', shape: 'arrowDown', color: colors.ma,
      text: selected.time === rangeStart ? 'Range start' : compactMarkers ? '' : selected.score?.candle_id ?? 'Selected' })
    if (entryOpen != null) markers.push({ time: entryOpen, position: 'belowBar', shape: 'arrowUp',
      color: colors.ema, text: compactMarkers ? 'Entry' : `Entry ${chartTick(entryAt, 3)}` })
    if (exitOpen != null) markers.push({ time: exitOpen, position: 'aboveBar', shape: 'arrowDown',
      color: '#d89a37', text: 'Exit' })
    if (!tradeTimeline && formingRow) markers.push(formingMarker(formingRow.time))
    const eventMarkers = Array.from(calendarMarkers, ([time, events]) => ({
      time, position: 'paneBottom', shape: 'circle', color: colors.event,
      text: events.map(event => `${event.currency} · ${event.title}`).join(' / '),
    }))
    // All zones already lists every event and zone name in the scrollable readout.
    const zoneMarkers = combined
      ? combined.markers.map(marker => ({ ...marker, text: '' }))
      : zoneChartMarkers(zoneOverlay, model.rows, showZoneCloses, showZonePatterns)
    return chartMarkerDisplay([...markers, ...eventMarkers, ...zoneMarkers])
  }, [selected, rangeStart, model, period, zoneOverlay, combined, showZoneCloses, showZonePatterns, tradeTimeline, snapshot, formingRow, entryOpen, entryAt, exitOpen, compactMarkers, calendarMarkers])
  const activeLabels = markerDisplay.labels.get(markerTime)

  useEffect(() => {
    const api = apiRef.current
    if (!api || !selected) return
    api.markers.setMarkers(markerDisplay.symbols)
    api.markerRows.setMarkers(markerDisplay.bottom)
    const range = api.chart.timeScale().getVisibleLogicalRange()
    if (api.lastSelection !== selected.time && range && (selectedIndex < range.from || selectedIndex > range.to)) {
      const span = range.to - range.from
      api.chart.timeScale().setVisibleLogicalRange({ from: selectedIndex - span / 2, to: selectedIndex + span / 2 })
    }
    api.lastSelection = selected.time
  }, [selected, selectedIndex, identity, markerDisplay])

  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    if (setupBands) {
      api.zoneBands.setBands(roleBands(setupBands, levels, model.rows), { history: true })
      return
    }
    const bands = draftBands(draftZones ?? [], model.rows)
    if (Number.isFinite(drawing?.first) && model.rows.length) bands.push({
      lower: drawing.first, upper: drawing.first, start: 0, end: model.rows.length-1, kind: drawing.kind, label: 'First boundary',
    })
    // Only the history supplied by the trade timeline may recolor a trade zone.
    api.zoneBands.setBands(tradeTimeline ? roleBands(bands, allZones ?? levels, model.rows) : bands)
  }, [setupBands, draftZones, drawing, model, identity, tradeTimeline, allZones, levels])

  useEffect(() => {
    const api = apiRef.current
    if (!api) return
    api.chart.applyOptions({ handleScroll: { pressedMouseMove: !drawing, horzTouchDrag: !drawing },
      handleScale: { pinch: !drawing, axisPressedMouseMove: !drawing } })
  }, [drawing, hasRows, identity])

  function focusPeriod() {
    if (tradeTimeline && model.endIndex >= 0) onSelect?.(model.rows[model.endIndex].time)
    const padding = tradeTimeline ? Math.max(3, model.reviewedCount * 0.08) : 0
    apiRef.current?.chart.timeScale().setVisibleLogicalRange({ from: model.startIndex - 0.5 - padding, to: model.endIndex + 0.8 + padding })
  }
  function focusZone() {
    const first = Math.min(...historyBands.map(band => band.start))
    const last = Math.max(...historyBands.map(band => band.end))
    apiRef.current?.chart.timeScale().setVisibleLogicalRange({ from: first - 2, to: last + 2 })
  }
  function zoom(multiplier) {
    const scale = apiRef.current?.chart.timeScale()
    const range = scale?.getVisibleLogicalRange()
    if (!range) return
    scale.setVisibleLogicalRange(zoomedRange(range, multiplier))
  }
  if (!model.rows.length) return null

  const chartControls = (
    <div className="mc-toolbar" role="group" aria-label="Chart view">
      {futureCandles && <button type="button" onClick={() => {
        setHovered(null)
        futureCandles.toggle()
      }}>{showFuture ? 'Hide future candles' : 'Show future candles'}</button>}
      {!entryChart && !frozen && <button type="button" onClick={focusPeriod} disabled={model.startIndex >= model.rows.length}>{tradeTimeline ? 'Focus trade' : `${period} only`}</button>}
      {historyBands.length > 0 && <button type="button" onClick={focusZone}>Zone window</button>}
      <button type="button" onClick={() => restoreDefaultView(apiRef.current?.chart, model.rows.length)}>Default view</button>
      <span className="mc-zoom">
        <button type="button" aria-label="Zoom in" onClick={() => zoom(0.7)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoom(zoomOutStep)}>−</button>
      </span>
    </div>
  )
  const zoneNotes = [...(testsByTime.get(inspected?.time) ?? []), ...(combined?.byTime.get(markerTime) ?? [])]
  const candleDetails = (
    <>
      <p className="mc-readout">{inspected && <>{candleLabel(inspected.candle)}{(tradeTimeline || inspected.candle.complete === false || inspected.candle.timeline_phase === 'after_review') && ` · ${timelineCandleState(inspected.candle)}`} · {inspected.candle.complete === false ? 'Latest' : 'Close'} <b>{chartNumber(inspected.candle.close)}</b> · {model.hasRsiMa ? 'RSI MA' : 'RSI14'} <b>{chartNumber(inspected.candle.indicators?.[model.hasRsiMa ? 'rsi14_sma14' : 'rsi14'], 2)}</b> · Momentum <b>{chartNumber(inspected.candle.indicators?.squeeze?.momentum)}</b></>}</p>
      {formingRow && <p className="mc-forming-note"><strong><span aria-hidden="true" style={{ color: formingColor }}>○</span> Forming H4</strong> · provisional prices and indicators · no strategy points{formingAsOf && ` · updated ${chartStamp(Date.parse(formingAsOf)/1000)}`}{frozen && ' · live context outside the captured assessment'}</p>}
      {(combined || testsByTime.size > 0) && <div className={combined ? 'mc-zone-readout' : 'mc-zone-readout mc-test-readout'} role="region" aria-label="Zone events for this candle" tabIndex={0}>
        {zoneNotes.length ? zoneNotes.map((event, i) => <span key={i}>{event}</span>) :
          (testsByTime.size || combined?.byTime.size ? 'Hover over or select a candle to see zone tests and events.' : 'No saved zone events in this chart window.')}
      </div>}
    </>
  )
  return <section className={`market-chart${drawing ? ' mc-drawing' : ''}`} aria-labelledby={`${id}-heading`}>
    <header className="mc-header"><div><h3 id={`${id}-heading`}>{tradeTimeline ? 'Trade market chart' : 'Market chart'}</h3>
      <p>EUR/USD · H4 · New York time</p></div>
      {headerAction}
      {!controlsAbovePlot && chartControls}
    </header>
    <div className="mc-legend"><span style={{ '--series-color': colors.ema }}>EMA20</span><span style={{ '--series-color': colors.sma }}>SMA190</span>
      {model.hasRsiMa && <span style={{ '--series-color': colors.ma }}>RSI MA · SMA14</span>}
      {showRaw && <span style={{ '--series-color': colors.raw }}>RSI14</span>}
      {entryOpen != null && <span style={{ '--series-color': colors.ema }}>Entry · {chartStamp(entryAt)}</span>}
      {exitOpen != null && <span style={{ '--series-color': '#d89a37' }}>Exit · {chartStamp(exitAt)}</span>}
      {!entryChart && <span className="mc-period-key">{tradeTimeline ? 'candles during trade' : `${period.toLowerCase()} under review`}</span>}
      {hasFutureContext && <span className="mc-future-key">After cutoff · context only</span>}
      {(setupBands ?? historyBands).map(band => {
        const role = roles.get(band.label)
        return role ? <span className="mc-zone-role" key={band.label} style={{ '--series-color': roleColor(role) }}>
          {band.label} · {role.role && role.original_role !== role.role &&
            (role.original_role === 'support' ? 'Support → ' : 'Resistance → ')}{roleLabel(role)} at cutoff</span> :
          <span key={band.label} style={{ '--series-color': tradeTimeline ? '#d8a64b' : zoneColor(band.kind) }}>
            {zoneOverlay && 'User zone · '}{band.label}</span>
      })}</div>
    {[...roles.values()].some(role => role?.events?.length || role?.state === 'unknown') &&
      <p className="mc-help">Bands change after the H4 close · Green support · Red resistance · Amber potential · Gray reference only</p>}
    {referenceZones.length > 0 && <p className="mc-help">Zones without observed history · {referenceZones.map(band => band.label).join(', ')}</p>}
    {controlsAbovePlot ? (
      <div className="mc-plot-bar">
        <div className="mc-plot-info">{candleDetails}</div>
        {chartControls}
      </div>
    ) : candleDetails}
    <div className="mc-plot-wrap" style={paneSizes}>
      <div ref={hostRef} className="mc-plot" aria-label="Interactive price, RSI and momentum chart. Use the candle selector below for keyboard access." />
      <div ref={shadeRef} className="mc-period-shade" aria-hidden="true" />
      {hasFutureContext && <div ref={futureShadeRef} className="mc-period-shade mc-future-shade" aria-hidden="true" />}
      {activeLabels ? <div className="mc-pane-label mc-marker-labels">
        {activeLabels.map(({ color, text }, index) =>
          <span key={index} style={{ '--marker-color': color }}>{text}</span>)}
      </div> : <div className="mc-pane-label mc-price-label">PRICE · EMA20 / SMA190</div>}
      <div className="mc-pane-label mc-rsi-label">{model.hasRsiMa ? 'RSI · SMA14 SMOOTHING' : 'RSI14'}</div>
      <div className="mc-pane-label mc-momentum-label">SQUEEZE MOMENTUM</div>
    </div>
    <ChartEvents byCandle={calendarMarkers} selectedTime={selected?.time} onSelect={onSelect} />
    <div className="mc-chart-footer">
      <label><input type="checkbox" checked={showRaw} disabled={!model.hasRsiMa || model.rsiSource === 'RSI14'} onChange={event => setRawRsi(event.target.checked)} /> Show raw RSI14</label>
      <span>{model.guides.length ? `${model.rsiSource} levels · ${[...model.guides].sort((a,b) => a.value-b.value).map(guide => `${guide.value} ${guide.label.toLowerCase()}`).join(' · ')}` : 'RSI shown as market context'}</span>
    </div>
    {!entryChart && <><p className="mc-help">Hover over a candle to see its marker labels. Click or tap to select it. Drag sideways to explore and pinch or use + / − to zoom. The purple band marks {tradeTimeline ? 'candles overlapping the trade' : snapshot.setupScores ? 'the captured session' : 'the reviewed candles'}.</p>
    <p className="mc-help">{model.historyCount} earlier candles {snapshot.setupScores ? 'in the full setup score' : 'for context'} · {model.reviewedCount} {tradeTimeline ? 'trade candles' : 'reviewed candles'}.{model.followingCount > 0 && ` ${model.followingCount} candles after ${tradeTimeline ? 'exit' : 'review'}.`}
      {showFuture === false && ' Future candles hidden. The chart ends at the last completed H4 at capture.'}
      {partial && (frozen ? ` ${6 - model.reviewedCount} pending at capture; this saved snapshot stays fixed.`
        : ` ${6 - model.reviewedCount} pending; the chart updates after completed-candle refreshes.`)}
      {!snapshot.chart_context && ' This older snapshot has limited saved history.'}</p></>}
    {snapshot.chart_context?.extended_zone_history && <p className="mc-help">Extended history uses saved OHLC candles. Saved indicator lines cover the available saved context candles and reviewed session; older readings remain unavailable. Zone markers describe observations, not trade signals.</p>}
    <div className="mc-picker"><label htmlFor={`${id}-candle`}>Selected candle</label>
      <div><button type="button" aria-label="Previous candle" disabled={selectedIndex <= 0} onClick={() => onSelect(model.rows[selectedIndex - 1].time)}>←</button>
        <select id={`${id}-candle`} value={selected?.time ?? ''} onChange={event => onSelect(Number(event.target.value))}>
          {model.rows.map(row => <option key={row.time} value={row.time}>{(entryChart || row.candle.complete === false || ['after_exit','after_review'].includes(row.candle.timeline_phase)) ? timelineCandleState(row.candle) : row.analyzed ? row.score?.candle_id ?? (tradeTimeline ? timelineCandleState(row.candle) : 'Review') : 'Context'} · {candleLabel(row.candle)}</option>)}
        </select>
        <button type="button" aria-label="Next candle" disabled={selectedIndex >= model.rows.length - 1} onClick={() => onSelect(model.rows[selectedIndex + 1].time)}>→</button>
      </div>
    </div>
    <SelectedCandle row={selected} hasEvaluation={Boolean(evaluation)} tradeTimeline={tradeTimeline} entryChart={entryChart} />
    <p className="mc-attribution">TradingView Lightweight Charts™ · Copyright (с) 2025 <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView, Inc.</a></p>
  </section>
}
