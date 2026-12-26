import { useEffect, useMemo, useRef, useState } from 'react'
import { CandlestickSeries, LineStyle, createChart, createSeriesMarkers } from 'lightweight-charts'
import { chartShadeBounds } from './chartView.js'
import { chartStamp, chartTick, chartTime } from './marketChartData.js'
import { rangeLabel } from './setupRange.js'
import { assessmentTimeline } from './assessmentTimeline.js'
import { ZoneBands, zoneColor } from './ZoneBands.js'
import './AssessmentTimeline.css'

function EvidenceChart({ candles, active, focused, entryPosition, trade }) {
  const entryLine = useRef(null)
  const host = useRef(null)
  const highlight = useRef(null)
  const api = useRef(null)

  useEffect(() => {
    const style = getComputedStyle(host.current)
    const theme = () => ({
      background: { color: style.getPropertyValue('--bg').trim() },
      textColor: style.getPropertyValue('--text').trim(),
    })
    const chart = createChart(host.current, {
      autoSize: true, handleScroll: false, handleScale: false,
      layout: { ...theme(), fontSize: 11, attributionLogo: true },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, tickMarkFormatter: chartTick,
        minBarSpacing: 0.005, lockVisibleTimeRangeOnResize: true },
      localization: { locale: 'en-US', timeFormatter: chartStamp },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(130,130,150,0.15)' } },
    })
    const series = chart.addSeries(CandlestickSeries, {
      borderVisible: false, priceLineVisible: false, lastValueVisible: false,
      priceFormat: { type: 'price', precision: 5, minMove: 0.00001 },
    })
    const zones = new ZoneBands()
    series.attachPrimitive(zones)
    const entryPrice = Number(trade?.entry_price)
    let entryPriceLine = null
    if (Number.isFinite(entryPrice) && entryPrice > 0) {
      entryPriceLine = series.createPriceLine({ price: entryPrice, color: trade.direction === 'short' ? '#d65e70' : '#598cec',
        lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'Entry' })
    }
    const preference = window.matchMedia('(prefers-color-scheme: dark)')
    const updateTheme = () => chart.applyOptions({ layout: theme() })
    preference.addEventListener('change', updateTheme)
    const markers = createSeriesMarkers(series, [])
    api.current = { chart, series, zones, markers, entryPriceLine, margins: series.priceScale().options().scaleMargins }
    return () => {
      preference.removeEventListener('change', updateTheme)
      chart.remove()
      api.current = null
    }
  }, [trade])

  useEffect(() => {
    const { chart, series, zones, markers, entryPriceLine, margins } = api.current
    const scale = chart.timeScale()
    const rows = candles.map(({ open_time, open, high, low, close, complete }, index) => {
      const inside = index >= active.first && index <= active.last
      const color = complete === false ? '#d69b35' : !inside ? '#84949d88' : close >= open ? '#249c79' : '#d65e70'
      return { time: chartTime(open_time), open, high, low, close, color, wickColor: color }
    })
    const band = highlight.current
    const marker = entryLine.current
    function shade() {
      const { review } = chartShadeBounds(scale, { rows, startIndex: active.first, endIndex: active.last })
      const height = chart.panes()[0].getHeight() + 'px'
      const x = entryPosition == null ? null : scale.logicalToCoordinate(entryPosition)
      marker.hidden = x === null || x < 0 || x > scale.width()
      if (!marker.hidden) Object.assign(marker.style, { left: x + 'px', height })
      band.hidden = !review
      if (review) Object.assign(band.style, {
        left: review.left + 'px', width: review.width + 'px', height,
      })
    }
    // Leave room below support for the zone label and the chart attribution.
    series.priceScale().applyOptions({
      scaleMargins: active.band?.kind === 'support' ? { top: 0.12, bottom: 0.3 } : margins,
    })
    zones.setBands(active.band ? [active.band] : [], { history: true })
    series.setData(rows)
    markers.setMarkers(active.markers ?? [])
    entryPriceLine?.applyOptions({ title: active.markers?.length ? '' : 'Entry' })
    // Keep a few neighbors visible so even a single H4 has a readable scale.
    const start = focused ? Math.max(0, Math.min(active.first - 2, active.last - 10)) : 0
    const end = focused ? Math.min(rows.length - 1, active.last + 1) : rows.length - 1
    scale.setVisibleLogicalRange({ from: Math.min(start - 0.5, end - 6), to: end + 0.5 })
    scale.subscribeSizeChange(shade)
    scale.subscribeVisibleLogicalRangeChange(shade)
    shade()
    return () => {
      scale.unsubscribeSizeChange(shade)
      scale.unsubscribeVisibleLogicalRangeChange(shade)
    }
  }, [active, candles, focused, entryPosition, trade])

  return <div className="se-map-plot">
    <div ref={host} role="group" aria-label={'EUR/USD H4 chart highlighting ' + active.label} />
    <div ref={entryLine} className="se-map-entry" hidden aria-hidden="true" />
    <div ref={highlight} className="se-map-highlight" aria-hidden="true" />
  </div>
}

function TimelineRow({ item, candles, selected, onPick }) {
  const count = item.last - item.first + 1
  const type = item.id === 'forming' ? 'Forming' : item.context ? 'Context' : 'Score'
  return <button type="button" className="se-map-window" data-type={type}
    aria-pressed={selected} onClick={onPick}>
    <span className="se-map-name">{item.label}</span>
    <span className="se-map-date">{rangeLabel(candles[item.first].open_time)}</span>
    <span className="se-map-track" aria-hidden="true">
      <span style={{ right: (candles.length - 1 - item.last) * 100 / candles.length + '%',
        width: count * 100 / candles.length + '%' }} />
    </span>
    <span className="se-map-count">{type === 'Forming' ? 'Partial' : count + ' H4'}</span>
    <span className="se-map-tag">{item.context ? 'Context' : 'Score'}</span>
  </button>
}

export default function AssessmentTimeline({ review, snapshot, initialWindow, assessment = 'overall' }) {
  const model = useMemo(() => assessmentTimeline(review, snapshot, assessment), [review, snapshot, assessment])
  const trade = snapshot.trade
  const [selected, setSelected] = useState(initialWindow ?? (assessment === 'market' ? 'structure' : trade ? 'hold' : 'custom'))
  const [focused, setFocused] = useState(false)
  const chart = useRef(null)
  if (!model) return <p>There are no matching saved candles for this review.</p>
  const { rows, candles, through, cutoff, missing } = model
  const active = rows.find(row => row.id === selected) ?? rows[0]
  const { band } = active
  const forming = active.id === 'forming'
  function pick(id, event) {
    setSelected(id)
    const panel = chart.current.closest('.review-content')
    if (event.detail && panel && chart.current.getBoundingClientRect().top < panel.getBoundingClientRect().top) {
      chart.current.scrollIntoView({ block: 'start' })
    }
  }
  return <div className="se-map" data-direction={trade?.direction}>
    <div className="se-map-time">
      {trade && <span className="se-map-entry-label">Entry <b>{chartStamp(model.entered)}
        {active.markers?.length > 0 && Number(trade.entry_price) > 0 && ' · ' + Number(trade.entry_price).toFixed(5)}
      </b></span>}
      <span>Last H4 close <b>{chartStamp(through)}</b></span>
      <span>Evidence cutoff <b>{chartStamp(cutoff)}</b></span>
    </div>
    <div className="se-map-chart" ref={chart} data-context={active.context} data-forming={forming}>
      <div className="se-map-heading">
        <div aria-live="polite">
          <strong>{active.label}</strong> · EUR/USD H4
          {band && <b className="se-map-zone" style={{ '--zone-color': zoneColor(band.kind) }}>
            {band.kind === 'support' ? 'Support' : 'Resistance'} · {band.lower.toFixed(5)}
            {band.upper !== band.lower && <>–{band.upper.toFixed(5)}</>}
          </b>}
          <span>{rangeLabel(candles[active.first].open_time)} – {rangeLabel(candles[active.last].close_time)} ET{forming && ' · Partial'}</span>
        </div>
        <button type="button" aria-pressed={focused} onClick={() => setFocused(value => !value)}>
          {focused ? 'Show all' : 'Focus range'}
        </button>
      </div>
      <EvidenceChart candles={candles} active={active} focused={focused} entryPosition={model.entryPosition} trade={trade} />
      <p className="se-map-detail">{active.detail}</p>
    </div>
    <div className="se-map-key">
      <span>Select a row to highlight its candles.</span>
      {candles.at(-1).complete === false && <span className="se-map-partial">Forming · unscored</span>}
      <span>After cutoff · excluded</span>
    </div>
    <div className="se-map-rows" role="group" aria-label="Saved evidence windows, start times in New York">
      {rows.map(item => <TimelineRow key={item.id} item={item} candles={candles}
        selected={item.id === active.id} onPick={event => pick(item.id, event)} />)}
    </div>
    <div className="se-map-notes">
      <p>{assessment === 'market'
        ? 'The independent perspective can compare saved strategy readings with market context. The scores belong to the strategy.'
        : 'The AI received Python’s summaries and evidence for these windows. Overlapping windows share candles.'}</p>
      <p>Row dates show the start in New York. Bar length counts candles and skips scheduled closures.</p>
      {trade && model.through <= model.entered && <p>No H4 candle had closed during the trade at review time. Only entry and context evidence were available.</p>}
      {trade && snapshot.covers_latest_close === false && <p>The latest scheduled H4 close was missing when the coach reviewed this trade.</p>}
      {!trade && !review.score_context?.full && <p>This assessment has no saved full setup window.</p>}
      {!trade && !review.score_context && <p>This earlier assessment predates custom ranges.</p>}
      {!trade && review.score_context?.source === 'reconstructed' && <p>The earlier scores were reconstructed for this review.</p>}
      {missing.length > 0 && <p>Unavailable or unmatched windows · {missing.join(', ')}</p>}
      <small>TradingView Lightweight Charts™ · Copyright (с) 2025 <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView, Inc.</a></small>
    </div>
  </div>
}
