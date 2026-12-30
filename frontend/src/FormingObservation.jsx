import { useState } from 'react'
import { candleDiagram, captureTiming, factorReading, zoneObservation } from './formingCandleView.js'
import { chartStamp, chartTime } from './marketChartData.js'
import { paceLabels } from './strategyDescriptions.js'
import { scoreDirection, signedScore } from './tradeScores.js'
import './FormingObservation.css'

const fixed = (value, digits = 5) => Number.isFinite(value) ? value.toFixed(digits) : '—'
const pips = value => Number.isFinite(value) ? value + (value === 1 ? ' pip' : ' pips') : '—'
const factorNames = {
  two_closes_ema: 'Two closes vs EMA20', ema_sma: 'EMA20 vs SMA190',
  rsi_extreme: 'RSI', momentum: 'Momentum',
}
const stamp = time => chartStamp(chartTime(time)).replace(/ (AM|PM) /, '\u00a0$1\u00a0')

function CaptureTime({ bar }) {
  const { percent, timeLeft } = captureTiming(bar)
  return <section className="h4-time" aria-label="Candle timing">
    <div><span>Captured <time dateTime={bar.as_of}>{stamp(bar.as_of)}</time></span>
      <span>{timeLeft} left at capture</span></div>
    <div className="h4-track" aria-hidden="true"><span style={{ width: percent + '%' }} /></div>
    <div><span>Opened <time dateTime={bar.open_time}>{stamp(bar.open_time)}</time></span>
      <span>Scheduled close <time dateTime={bar.scheduled_close}>{stamp(bar.scheduled_close)}</time></span></div>
  </section>
}

function PriceAction({ bar, zone, multiple }) {
  const { levels, band } = candleDiagram(bar, zone)
  const sign = bar.last > bar.open ? '+' : bar.last < bar.open ? '−' : ''
  return <section className="h4-card h4-price" data-move={sign} data-zone={zone?.kind}>
    <div className="review-line">
      <h4>Price at capture</h4>
      {Number.isFinite(bar.body_pips) && <strong>{sign}{pips(bar.body_pips)}</strong>}
    </div>
    <div className="h4-diagram">
      <svg viewBox="0 0 120 120" preserveAspectRatio="none" aria-hidden="true">
        {band && <rect className="h4-band" x="1" width="83" y={band.y} height={band.height} />}
        {levels.map(({ key, y }, i) => <path key={key} d={'M42 ' + y + ' H77 L105 ' + (15 + i * 30) + ' h15'}
          stroke="var(--text)" strokeOpacity=".55" strokeDasharray="3 3" fill="none" />)}
        <line x1="42" x2="42" y1={levels[0].y} y2={levels[3].y} stroke="currentColor" strokeWidth="2" />
        <rect x="26" width="32" y={levels[1].y} height={Math.max(1.5, levels[2].y - levels[1].y)}
          rx="1.5" fill="currentColor" />
      </svg>
      <dl>{levels.map(({ key, price }) => <div key={key} className={'h4-' + key}>
        <dt>{key}</dt><dd>{fixed(price)}</dd>
      </div>)}</dl>
    </div>
    {zone && (multiple || !band) && <small className="h4-legend">
      {zone.label} · {band ? 'Shaded on candle' : 'Outside candle range'}
    </small>}
    <dl className="h4-wicks">
      <div><dt>Upper wick</dt><dd>{pips(bar.upper_wick_pips)}</dd></div>
      <div><dt>Body</dt><dd>{pips(bar.body_pips)}</dd></div>
      <div><dt>Lower wick</dt><dd>{pips(bar.lower_wick_pips)}</dd></div>
    </dl>
  </section>
}

function FactorPreview({ score, rules }) {
  const available = Number.isFinite(score.net_score) && score.direction !== 'insufficient_data'
  const smoothed = rules?.factors?.some(f => f.id === 'rsi_extreme' && f.source === 'rsi14_sma14')
  return <section className="h4-card h4-score">
    <div className="review-line">
      <h4>If closed here</h4>
      {available ? <strong data-bias={score.direction}>{scoreDirection(score.direction)} · Net {signedScore(score.net_score)}</strong>
        : <span>Insufficient data</span>}
    </div>
    {Array.isArray(score.factors) && score.factors.length ? <dl>{score.factors.map(factor => {
      const { factor_id: id, outcome } = factor
      return <div key={id}>
        <dt>{id === 'rsi_extreme' && smoothed ? 'RSI MA' : factorNames[id] ?? id}</dt>
        <dd data-bias={outcome}>{factorReading(factor)}</dd>
      </div>
    })}</dl> : <small>Individual factors weren’t saved for this candle.</small>}
    <small>Only completed candles count toward official scores and confirmed zone history.</small>
  </section>
}

function ZoneReadings({ zones, active, onSelect }) {
  if (!zones.length) return null
  return <section className="h4-zones" aria-label="Support and resistance at capture">
    {zones.length > 1 && <small>Select a zone to highlight it on the candle.</small>}
    {zones.map(zone => {
      const content = <>
        <span><b>{zone.kind}</b> {zone.label}
          <span>{fixed(parseFloat(zone.lower))} – {fixed(parseFloat(zone.upper))}</span>
        </span>
        <span>{zoneObservation(zone)}</span>
      </>
      return zones.length === 1 ? <div key={zone.id} data-zone={zone.kind}>{content}</div> :
        <button key={zone.id} type="button" data-zone={zone.kind} aria-pressed={zone.id === active.id}
          onClick={() => onSelect(zone.id)}>{content}</button>
    })}
  </section>
}

function Indicators({ bar }) {
  const { ema20, sma190, rsi14, rsi14_sma14 } = bar.indicators
  const pace = paceLabels[bar.momentum_change?.pace]
  return <dl className="h4-indicators" aria-label="Developing indicators at capture">
    <div><dt>EMA20</dt><dd>{fixed(ema20)}</dd></div>
    <div><dt>SMA190</dt><dd>{fixed(sma190)}</dd></div>
    <div><dt>RSI14</dt><dd>{fixed(rsi14, 2)}</dd></div>
    <div><dt>RSI MA</dt><dd>{fixed(rsi14_sma14, 2)}</dd></div>
    <div><dt>Momentum{pace && ' · ' + pace}</dt>
      <dd>{fixed(bar.previous_momentum)} → {fixed(bar.momentum)}</dd></div>
  </dl>
}

export default function FormingObservation({ saved, cited, rules, onOpen }) {
  const { bar, zones, headline, focus, alertZone } = saved
  const [selected, setSelected] = useState(focus?.id)
  const active = zones.find(zone => zone.id === selected) ?? focus
  return <div className="review-overview h4-observation">
    <div className="h4-heading">
      <h4 className="review-title">{headline}{alertZone && ' · ' + alertZone}</h4>
      <span>Unconfirmed</span>
      {cited && <button type="button" onClick={() => onOpen('overview', 'evidence')}>Cited in verdict <span aria-hidden="true">→</span></button>}
    </div>
    <CaptureTime bar={bar} />
    {bar.overlaps_entry && <small>Part of this H4 candle formed before entry.</small>}
    <div className="h4-grid">
      <PriceAction bar={bar} zone={active} multiple={zones.length > 1} />
      <FactorPreview score={bar.if_closed_now} rules={rules} />
      <ZoneReadings zones={zones} active={active} onSelect={setSelected} />
    </div>
    <Indicators bar={bar} />
  </div>
}
