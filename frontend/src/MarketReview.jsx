import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import MarketEvidence from './MarketEvidence.jsx'
import StrategyScores from './StrategyScores.jsx'
import { chartTime } from './marketChartData.js'
import { chartAtCutoff } from './chartContext.js'
import SetupZoneHistory from './SetupZoneHistory.jsx'
import useChartContext from './useChartContext.js'
import ChartContextStatus, { RefreshChartContext } from './ChartContextStatus.jsx'

const MarketChart = lazy(() => import('./MarketChart.jsx'))

export default function MarketReview({ snapshot, includeAfter = false, ...props }) {
  const extra = useChartContext(snapshot, {includeAfter})
  return <MarketReviewWithContext {...props} snapshot={snapshot} includeAfter={includeAfter} extra={extra} />
}

// Setup outcomes and charts share one request, cache entry and refresh action.
export function MarketReviewWithContext({ snapshot, includeAfter, extra, ...props }) {
  const hidden = props.futureCandles?.shown === false
  const chart = useMemo(() => hidden ? chartAtCutoff(extra.chart) : extra.chart, [hidden, extra.chart])
  return <>
    {!props.zoneHistory && snapshot?.candles?.length !== 0 && <MarketEvidence snapshot={snapshot} />}
    <MarketReviewContent {...props} snapshot={snapshot} chart={chart}
      contextStatus={<ChartContextStatus {...extra} includeAfter={includeAfter && !hidden}
        onRefresh={props.zoneHistory ? undefined : extra.refresh} />}
      headerAction={props.zoneHistory && <RefreshChartContext loading={extra.loading} onRefresh={extra.refresh} />} />
  </>
}

export function MarketReviewContent({ snapshot, chart, contextStatus, headerAction, calendar, futureCandles, evaluation, guideRuleSet, zoneHistory, breakdownRef, rangeStart, onPickRangeStart, renderSetupDetails }) {
  const [chosenTime, setChosenTime] = useState(null)
  const [showCloses, setShowCloses] = useState(false)
  const [showPatterns, setShowPatterns] = useState(true)
  const chartRef = useRef(null)
  const [selectionNotice,setSelectionNotice] = useState('')
  const available = [...(chart?.chart_context?.candles ?? []), ...(snapshot?.candles ?? []), ...(chart?.chart_followup?.candles ?? []), ...(chart?.chart_forming?.candle ? [chart.chart_forming.candle] : [])]
  const selectedTime = available.some(candle => chartTime(candle.open_time) === chosenTime)
    ? chosenTime : chartTime(snapshot?.candles?.at(-1)?.open_time)
  const isSetup = Boolean(zoneHistory)
  function selectZoneCandle(time) {
    if (!available.some(candle => chartTime(candle.open_time) === time)) {
      setSelectionNotice('That saved zone event is outside this chart’s 160-candle context window. Its details remain in the zone evidence.')
      return
    }
    setSelectionNotice('')
    setChosenTime(time)
    requestAnimationFrame(() => chartRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  return <>
    <div ref={chartRef} style={{ scrollMarginTop: '4rem' }}>
      {!isSetup && contextStatus}
      {selectionNotice && <p role="status" className="mc-help">{selectionNotice}</p>}
      <Suspense fallback={<p className="ss-help" role="status">Loading market chart…</p>}>
        <MarketChart snapshot={chart} headerAction={headerAction} calendar={calendar} evaluation={evaluation} guideRuleSet={guideRuleSet} selectedTime={chosenTime} defaultTime={selectedTime}
          futureCandles={futureCandles} rangeStart={rangeStart} onSelect={time => {
            if (!onPickRangeStart || onPickRangeStart(time)) setChosenTime(time)
          }}
          zoneOverlay={zoneHistory?.allSelected ? undefined : zoneHistory?.selectedZone}
          allZones={zoneHistory?.allSelected ? zoneHistory.zones : undefined}
          showZoneCloses={showCloses} showZonePatterns={showPatterns} frozen={isSetup} controlsAbovePlot={isSetup} />
      </Suspense>
    </div>
    {renderSetupDetails?.(zoneHistory?.selectedZone && <SetupZoneHistory {...zoneHistory}
      showPatterns={showPatterns} onShowPatterns={setShowPatterns}
      showCloses={showCloses} onShowCloses={setShowCloses} onSelect={selectZoneCandle} />)}
    {isSetup && contextStatus}
    <StrategyScores evaluation={evaluation} snapshot={snapshot} selectedTime={selectedTime} onSelectCandle={setChosenTime} breakdownRef={breakdownRef} />
  </>
}
