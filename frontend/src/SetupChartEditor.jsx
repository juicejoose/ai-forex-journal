import { lazy, Suspense, useMemo, useState } from 'react'
import { setupChartSnapshot } from './setupHistory.js'
import { setupChartZones, setupTime } from './setupEvaluation.js'
import { drawnZone, localInputTime } from './setupDrawing.js'
import useChartContext from './useChartContext.js'
import ChartContextStatus, { RefreshChartContext } from './ChartContextStatus.jsx'
const MarketChart = lazy(() => import('./MarketChart.jsx'))

export default function SetupChartEditor({ preview, calendar, editing = false, zones, onZonesChange, drawing, onDrawingChange, disabled, onRefresh, refreshing }) {
  const [selectedTime, setSelectedTime] = useState(null)
  const market = useMemo(() => setupChartSnapshot(preview.snapshot, true), [preview.snapshot])
  const visibleZones = useMemo(() => setupChartZones(zones, preview.snapshot.cutoff_at), [zones, preview.snapshot.cutoff_at])
  const extra = useChartContext(market, {
    setupId: editing ? preview.id : undefined,
    formingAt: !editing && preview.snapshot.mode === 'live' && !preview.snapshot.market_closure ? preview.snapshot.cutoff_at : null,
  })
  const point = value => {
    if (disabled || !drawing) return
    if (drawing.kind === 'origin') {
      if (value.candle.complete === false) return
      onZonesChange(zones.map(zone => zone.key === drawing.key ? { ...zone, originAt: localInputTime(value.candle.open_time) } : zone))
      onDrawingChange(null)
    } else if (drawing.first === undefined) onDrawingChange({ ...drawing, first: value.price })
    else {
      const zone = drawnZone(drawing.kind, drawing.first, value.price, zones, crypto.randomUUID())
      if (zone) onZonesChange([...zones, zone])
      onDrawingChange(null)
    }
  }
  return <section className="se-chart-editor" aria-label="Draft zone chart" onKeyDown={event => {
    if (event.key === 'Escape') onDrawingChange(null)
  }}>
    <div className="se-drawing-tools" role="group" aria-label="Chart tools">
      <button type="button" aria-pressed={drawing?.kind === 'support'} disabled={disabled || zones.length >= 8} onClick={() => onDrawingChange({ kind: 'support' })}>Draw support</button>
      <button type="button" aria-pressed={drawing?.kind === 'resistance'} disabled={disabled || zones.length >= 8} onClick={() => onDrawingChange({ kind: 'resistance' })}>Draw resistance</button>
      {drawing && <button type="button" onClick={() => onDrawingChange(null)}>Cancel drawing</button>}
      {!editing && <button type="button" className="se-refresh-chart" onClick={onRefresh} disabled={disabled}
        title={`Evidence cutoff ${setupTime(preview.snapshot.cutoff_at)} · Expires ${setupTime(preview.expires_at)}`}>
        {refreshing ? 'Refreshing…' : 'Refresh chart'}
      </button>}
    </div>
    <p className="se-help se-drawing-status" role="status">{drawing && (drawing.kind === 'origin'
      ? `Select a completed origin candle for ${zones.find(zone => zone.key === drawing.key)?.label || 'this zone'}.`
      : drawing.first === undefined ? 'Select the first price boundary.'
        : `First boundary ${drawing.first.toFixed(5)} · Select the second boundary.`)}</p>
    {preview.snapshot.market_closure && <p className="se-notice">Market closed at cutoff — {preview.snapshot.market_closure.name}. Completed data through {setupTime(preview.snapshot.data_through)}.</p>}
    {preview.snapshot.prior_session_context && <p className="se-help">No candle has closed in this session. The chart and scores show the previous completed session.</p>}
    {visibleZones.length < zones.length && <p className="se-error" role="alert">
      Zones from later setups or trades are hidden. Remove those zones or choose a later cutoff before saving.
    </p>}
    {editing && extra.loading && <p className="se-help" role="status">Loading earlier indicators…</p>}
    {editing && extra.error && !extra.loading && <div className="se-row">
      <p className="se-help" role="alert">{extra.error} Showing saved candles with limited indicator history.</p>
      <button type="button" onClick={extra.refresh}>Retry indicators</button>
    </div>}
    <Suspense fallback={<p role="status">Loading chart…</p>}>
      <MarketChart snapshot={extra.chart} calendar={calendar} evaluation={preview.snapshot.rule_evaluation} selectedTime={selectedTime} onSelect={setSelectedTime}
        headerAction={!editing && <RefreshChartContext loading={extra.loading} onRefresh={extra.refresh} />}
        frozen controlsAbovePlot draftZones={visibleZones} drawing={disabled ? null : drawing} onDrawingPoint={point} />
    </Suspense>
    {!editing && <ChartContextStatus {...extra} />}
  </section>
}
