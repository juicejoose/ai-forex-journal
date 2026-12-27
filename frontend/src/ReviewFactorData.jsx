import { EvidenceDisclosure, EvidenceFields } from './CoachEvidence.jsx'
import { ScoreStrip } from './ReviewOverview.jsx'
import { reviewStamp } from './reviewDetails.js'
import { factorBadge, factorData } from './reviewFactorData.js'

const indicators = { close: 'Close', ema20: 'EMA20', sma190: 'SMA190', rsi14: 'RSI14',
  rsi14_sma14: 'RSI14 SMA14', momentum: 'Momentum' }

function Factor({ factor }) {
  const tone = { bullish: 'positive', bearish: 'negative' }[factor.outcome] ?? 'muted'
  const readings = factor.evidence ?? []
  const latest = Object.entries(readings.at(-1)?.values ?? {}).map(([key, value]) => {
    const number = Number.isFinite(value) ? value.toFixed(key.startsWith('rsi') ? 2 : 5) : 'Unavailable'
    return `${indicators[key] ?? key} ${number}`
  })
  return <section className="rd-panel" data-tone={tone}>
    <h5>{factor.name}<span className="rd-pill">{factorBadge(factor)}</span></h5>
    {factor.reason && <p>{factor.reason}</p>}
    {readings.length > 0 && <EvidenceDisclosure summary={latest.join(' · ') || 'Saved readings'}>
      <EvidenceFields value={readings} />
    </EvidenceDisclosure>}
  </section>
}

export default function ReviewFactorData({ review, snapshot, windows, assessment, onOpen }) {
  const saved = factorData(review, snapshot)
  if (!saved) return <p className="rd-empty">No saved factor breakdown is available.</p>
  const { row, rules, baseline, label } = saved
  const scores = windows?.length ? windows : [[baseline ? 'Entry' : label, row]]
  return <>
    <ScoreStrip windows={scores} maximum={rules?.max_points} onOpen={review.status === 'completed' ? onOpen : null} />
    <h5>{label} · {reviewStamp(row.close_time)}</h5>
    <p className="rd-help">{baseline ? 'No H4 candle had closed since entry at the time of this review.'
      : assessment === 'market' ? 'The market perspective can compare these saved strategy readings with price action.'
      : 'These points show how each factor contributed to this single H4 close.'} Expand a reading to see the candles used.</p>
    <div className="rd-grid">
      {row.factors.map(factor => <Factor key={factor.factor_id ?? factor.name} factor={factor} />)}
    </div>
  </>
}
