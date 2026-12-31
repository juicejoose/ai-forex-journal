import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CandlestickSeries, LineStyle, createChart, createSeriesMarkers } from 'lightweight-charts'
import { chartShadeBounds } from './chartView.js'
import { ChartMarkerRows } from './ChartMarkerRows.js'
import { chartStamp, chartTick, chartTime } from './marketChartData.js'
import { rangeLabel } from './setupRange.js'
import { entryCoordinate } from './tradeCoachTimeline.js'
import { timelineView } from './timelineRoles.js'
import TimelineAnnotations from './TimelineAnnotations.jsx'
import WeightedWindows from './WeightedWindows.jsx'
import { ZoneBands, zoneColor } from './ZoneBands.js'
import { roleBands, roleColor } from './zoneRoleChart.js'
import { roleLabel } from './zoneRoles.js'
import './AssessmentTimeline.css'

function EvidenceChart({ candles, active, focused, entryPosition, trade, initialFirst, annotations, onPoint }) {
  const entryLine = useRef(null)
  const host = useRef(null)
  const highlights = useRef(null)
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
    const pins = new ChartMarkerRows()
    const series = chart.addSeries(CandlestickSeries, {
      autoscaleInfoProvider: original => pins.fit(original()),
      borderVisible: false, priceLineVisible: false, lastValueVisible: false,
      priceFormat: { type: 'price', precision: 5, minMove: 0.00001 },
    })
    const zones = new ZoneBands()
    series.attachPrimitive(zones)
    series.attachPrimitive(pins)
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
    api.current = { chart, series, zones, markers, pins, entryPriceLine, margins: series.priceScale().options().scaleMargins }
    return () => {
      preference.removeEventListener('change', updateTheme)
      chart.remove()
      api.current = null
    }
  }, [trade])

  useEffect(() => {
    const { chart, pins } = api.current
    pins.setMarkers(annotations.markers)
    function select({ time, point }) {
      const marker = pins.markerAt(point, chart.panes()[0].getHeight())
      const pin = annotations.byTime.get(marker?.time ?? time)
      if (pin) onPoint(pin.id)
    }
    chart.subscribeClick(select)
    return () => chart.unsubscribeClick(select)
  }, [annotations, onPoint, trade])

  useEffect(() => {
    const { chart, series, zones, markers, entryPriceLine, margins } = api.current
    const scale = chart.timeScale()
    const rows = candles.map(({ open_time, open, high, low, close, complete }, index) => {
      const inside = index >= active.first && index <= active.last
      const color = complete === false ? '#d69b35' : !inside ? '#84949d88' : close >= open ? '#249c79' : '#d65e70'
      return { time: chartTime(open_time), open, high, low, close, color, wickColor: color }
    })
    const bands = Array.from(highlights.current.children)
    const ranges = active.periods ?? active.segments ?? [active]
    const marker = entryLine.current
    function shade() {
      const height = chart.panes()[0].getHeight() + 'px'
      const x = entryCoordinate(scale, entryPosition)
      marker.hidden = x === null || x < 0 || x > scale.width()
      if (!marker.hidden) Object.assign(marker.style, { left: x + 'px', height })
      ranges.forEach(({ first, last }, index) => {
        const band = bands[index]
        const { review } = chartShadeBounds(scale, { rows, startIndex: first, endIndex: last })
        band.hidden = !review
        if (review) Object.assign(band.style, {
          left: review.left + 'px', width: review.width + 'px', height,
        })
      })
    }
    // Leave room below support for the zone label and the chart attribution.
    series.priceScale().applyOptions({
      scaleMargins: active.band?.kind === 'support' ? { top: 0.12, bottom: 0.3 } : margins,
    })
    const zoneBands = active.roleZone
      ? roleBands([active.band], [active.roleZone], candles.map((candle, i) => ({ time: rows[i].time, candle })))
      : active.band ? [active.band] : []
    zones.setBands(zoneBands, { history: true })
    series.setData(rows)
    markers.setMarkers(active.markers ?? [])
    entryPriceLine?.applyOptions({ title: active.markers?.length ? '' : 'Entry' })
    // Keep a few neighbors visible so even a single H4 has a readable scale.
    const normal = focused === null ? Math.min(active.first, initialFirst) : 0
    const start = focused ? Math.max(0, Math.min(active.first - 2, active.last - 10)) : normal
    const end = focused ? Math.min(rows.length - 1, active.last + 1) : rows.length - 1
    scale.setVisibleLogicalRange({ from: Math.min(start - 0.5, end - 6), to: end + 0.5 })
    scale.subscribeSizeChange(shade)
    scale.subscribeVisibleLogicalRangeChange(shade)
    shade()
    return () => {
      scale.unsubscribeSizeChange(shade)
      scale.unsubscribeVisibleLogicalRangeChange(shade)
    }
  }, [active, candles, focused, entryPosition, trade, initialFirst])

  return <div className="se-map-plot">
    <div ref={host} role="group" aria-label={'EUR/USD H4 chart highlighting ' + active.label} />
    <div ref={entryLine} className="se-map-entry" hidden aria-hidden="true" />
    <div ref={highlights} aria-hidden="true">
      {(active.periods ?? active.segments ?? [active]).map((range, index) => <div key={range.id} className="se-map-highlight"
        data-segment={active.segments && index}
        data-period={range.part?.key} data-missing={range.part?.points === null} hidden />)}
    </div>
  </div>
}

function TimelineRow({ item, candles, selected, onPick, cited }) {
  const count = item.last - item.first + 1
  return <button type="button" className="se-map-window" data-role={item.role}
    aria-pressed={selected} onClick={onPick}>
    <span className="se-map-name">{item.label}
      {item.note && <small>{item.note}</small>}
      {item.scoredReaction && <small>Latest reaction scored</small>}
      {cited && <small className="se-cited">Cited here</small>}
    </span>
    <span className="se-map-date">{rangeLabel(candles[item.first].open_time)}</span>
    <span className="se-map-track" aria-hidden="true">
      {(item.segments ?? [item]).map(segment => <span key={segment.id}
        style={{ right: (candles.length - 1 - segment.last) * 100 / candles.length + '%',
          width: (segment.last - segment.first + 1) * 100 / candles.length + '%' }} />)}
    </span>
    <span className="se-map-count">{item.id === 'forming' ? 'Partial' : count + ' H4'}</span>
    <span className="se-map-tag">{item.role}</span>
  </button>
}

export default function AssessmentTimeline({ review, snapshot, overall, selected, onSelect, assessment = 'overall', onOpen }) {
  const model = useMemo(() => timelineView(review, snapshot, assessment, overall),
    [review, snapshot, assessment, overall])
  const trade = snapshot.trade
  const marked = model?.annotations.pins.some(pin => pin.id === selected)
  const custom = selected === 'custom' && model?.rows?.some(row => row.id === selected)
  const [focused, setFocused] = useState(marked || custom ? true : null)
  const [panel, setPanel] = useState(marked ? 'point' : null)
  const chart = useRef(null)
  const selectPoint = useCallback(id => {
    onSelect(id)
    setPanel('point')
    setFocused(true)
  }, [onSelect])
  if (!model?.candles) return <div className="se-map">
    <p>There are no matching saved candles for this review.</p>
    {model && <TimelineAnnotations annotations={model.annotations} panel={panel} setPanel={setPanel} onOpen={onOpen} />}
  </div>
  const { rows, candles, through, cutoff, missing, weighted, annotations } = model
  const evidence = weighted ? rows.filter(row => row.id !== 'latest') : rows
  const options = [...(weighted ? [weighted, ...weighted.periods] : []), ...evidence, ...annotations.pins]
  const groups = new Map()
  for (const row of evidence) {
    if (!groups.has(row.group)) groups.set(row.group, [])
    groups.get(row.group).push(row)
  }
  const active = options.find(row => row.id === selected) ?? options.find(row => row.id === model.preferred) ?? options[0]
  const { band } = active
  const currentRole = active.roleZone?.role_history
  const forming = candles[active.last].complete === false
  const cited = annotations.byWindow.get(active.id)
  function pick(id, event) {
    const item = options.find(option => option.id === id)
    if (item?.events) selectPoint(id)
    else {
      onSelect(id)
      setPanel(null)
      setFocused(item?.group && item.last - item.first < 30 && item.group !== 'Strategy readings' ? true : null)
    }
    const content = chart.current.closest('.review-content')
    if (event.detail && content && chart.current.getBoundingClientRect().top < content.getBoundingClientRect().top) {
      chart.current.scrollIntoView({ block: 'start' })
    }
  }
  return <div className="se-map" data-direction={trade?.direction}>
    <p className="se-map-intro">{model.intro}</p>
    {model.unmatched && <p className="se-map-warning">The saved scoring periods could not be matched to the H4 history. Only individually verified windows are shown.</p>}
    <div className="se-map-time">
      {trade && <span className="se-map-entry-label">Entry <b>{chartStamp(model.entered)}
        {active.markers?.length > 0 && Number(trade.entry_price) > 0 && ' · ' + Number(trade.entry_price).toFixed(5)}
      </b></span>}
      <span>Last H4 close <b>{chartStamp(through)}</b></span>
      <span>Evidence cutoff <b>{chartStamp(cutoff)}</b></span>
    </div>
    <div className="se-map-chart" ref={chart} data-role={active.role}>
      <div className="se-map-heading">
        <div className="se-map-picker">
          <select aria-label="Chart window" value={active.id} onChange={event => pick(event.target.value, event)}>
            {weighted && <optgroup label="Weighted score">{[weighted, ...weighted.periods].map(row =>
              <option key={row.id} value={row.id}>{row.label}</option>)}</optgroup>}
            {Array.from(groups, ([name, items]) => <optgroup label={name} key={name}>
              {items.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
            </optgroup>)}
            {annotations.pins.length > 0 && <optgroup label="Marked candles">
              {annotations.pins.map(pin => <option key={pin.id} value={pin.id}>{pin.label}</option>)}
            </optgroup>}
          </select>
          {band && <b className="se-map-zone" style={{ '--zone-color': currentRole ? roleColor(currentRole) : zoneColor(band.kind) }}>
            {currentRole ? roleLabel(currentRole) + ' at cutoff' : band.kind === 'range' ? 'H4 range' : band.kind === 'support' ? 'Support' : 'Resistance'} · {band.lower.toFixed(5)}
            {band.upper !== band.lower && <>–{band.upper.toFixed(5)}</>}
          </b>}
          <span>EUR/USD H4 · {rangeLabel(candles[active.first].open_time)} – {rangeLabel(candles[active.last].close_time)} ET{forming && ' · Partial'}</span>
        </div>
        <button type="button" aria-pressed={Boolean(focused)} onClick={() => setFocused(value => !value)}>
          {focused ? 'Show all' : 'Focus range'}
        </button>
      </div>
      <EvidenceChart candles={candles} active={active} focused={focused} entryPosition={model.entryPosition}
        trade={trade} initialFirst={model.initialFirst} annotations={annotations} onPoint={selectPoint} />
      <p className="se-map-detail" aria-live="polite"><b className="se-map-tag">{active.role}</b>{' '}
        {active.note && <strong>{active.note} · </strong>}{active.detail}
        {cited && <span className="se-cited"> Cited here · {[...new Set(cited.flatMap(ref => ref.uses))].join(', ')}</span>}
        {!cited && !active.events && !active.periods && !active.part && <span className="se-uncited"> No direct citation</span>}</p>
      <TimelineAnnotations annotations={annotations} active={active} panel={panel} setPanel={setPanel}
        onPick={pick} onOpen={onOpen} />
    </div>
    {weighted && <WeightedWindows weighted={weighted} active={active} onPick={pick} citations={annotations.byWindow} />}
    <div className="se-map-key">
      <span>Only windows explicitly referenced in this assessment carry a “Cited here” label.</span>
      {candles.at(-1).complete === false && <span className="se-map-partial">Forming · unscored</span>}
      <span>After cutoff · excluded</span>
    </div>
    <details className="se-map-legend">
      <summary>What the labels mean</summary>
      <dl>{model.legend.map(([role, meaning]) => <div key={role} data-role={role}>
        <dt className="se-map-tag">{role}</dt><dd>{meaning}</dd>
      </div>)}
        <div><dt className="se-cited">Cited here</dt><dd>The AI returned an ID for this evidence. Other rows show available context or Python calculations. A score alone does not count as a citation.</dd></div>
      </dl>
    </details>
    <div className="se-map-rows" role="group" aria-label="Saved evidence windows, start times in New York">
      {Array.from(groups, ([name, items]) => <section className="se-map-group" key={name}>
        <h5>{name}</h5>
        {items.map(item => <TimelineRow key={item.id} item={item} candles={candles}
          cited={annotations.byWindow.has(item.id)} selected={item.id === active.id} onPick={event => pick(item.id, event)} />)}
      </section>)}
    </div>
    <div className="se-map-notes">
      <p>These windows show where the saved readings came from. See Assessment inputs for the evidence the AI received.</p>
      <p>Row dates show the start in New York. Bar length counts candles and skips scheduled closures.</p>
      {trade && assessment === 'market' && model.through <= model.entered && <p>No H4 candle had closed during the trade at review time.</p>}
      {trade && snapshot.covers_latest_close === false && <p>The latest scheduled H4 close was missing when the coach reviewed this trade.</p>}
      {!trade && !review.score_context?.full && <p>This assessment has no saved full setup window.</p>}
      {!trade && !review.score_context && <p>This earlier assessment predates custom ranges.</p>}
      {!trade && review.score_context?.source === 'reconstructed' && <p>The earlier scores were reconstructed for this review.</p>}
      {missing.length > 0 && <p>Unavailable or unmatched windows · {missing.join(', ')}</p>}
      <small>TradingView Lightweight Charts™ · Copyright (с) 2025 <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView, Inc.</a></small>
    </div>
  </div>
}
