import { useState } from 'react'
import { overallEvidence, overallLabels } from './assessmentInputs.js'
import { signedPoints } from './assessmentWeighting.js'
import { reviewStamp } from './reviewDetails.js'
import { validatedOutcome, closeTiming, outcomeTiming, referenceAge, signedPips } from './assessmentOutcome.js'
import './AssessmentOutcome.css'

const tone = pips => pips > 0 ? 'positive' : pips < 0 ? 'negative' : 'muted'
const price = value => value.toFixed(6).replace(/0$/, '')

function Verdicts({ attempt, snapshot, latest }) {
  const overall = overallEvidence(attempt, snapshot)
  const weighting = overall?.weighting
  const advisory = overall?.advisory
  if (!weighting) return <small>This earlier assessment has no verified weighting breakdown.</small>
  return <section className="so-decisions">
    <h5>{latest ? 'Latest saved assessment' : 'Saved assessment'} · {reviewStamp(attempt.completed_at ?? attempt.updated_at)}</h5>
    <dl>
      <div><dt>Weighted baseline</dt><dd>{overallLabels[weighting.verdict]}</dd>
        <small>{Number.isFinite(weighting.score) ? signedPoints(weighting.score) + ' / 100' : 'Score unavailable'}</small></div>
      <div><dt>Official · Python</dt><dd>{overallLabels[overall.verdict]}</dd>
        <small>{overall.adjusted ? 'Override applied' : 'Baseline unchanged'}</small></div>
      <div><dt>AI second opinion</dt><dd>{!advisory ? 'Not recorded' : !weighting.overrides.one_step
        ? 'No eligible downgrade' : overallLabels[advisory.hypothetical]}</dd>
        <small>{advisory && weighting.overrides.one_step
          ? advisory.would_downgrade ? 'Would lower one level' : 'Would keep baseline'
          : 'Advisory only'}</small></div>
    </dl>
  </section>
}

function ClosePath({ closes, execution }) {
  const [selected, select] = useState(null)
  const index = closes[selected] ? selected : closes.length - 1
  const point = closes[index]
  const afterExit = time => Date.parse(time) > Date.parse(execution?.exit_at)
  const firstAfter = closes.findIndex(item => afterExit(item.close_time))
  const peak = Math.max(...closes.map(item => Math.abs(item.pips)), 0.01)
  return <section className="so-path">
    <div className="so-line">
      <h5>Close vs. reference · pips</h5>
      <span aria-live="polite">H4 #{index + 1} · {reviewStamp(point.close_time)} · {price(point.price)} ·{' '}
        <b data-tone={tone(point.pips)}>{signedPips(point.pips)}</b>
        {execution && <> · {closeTiming(point.close_time, execution)}</>}</span>
    </div>
    <div className="so-bars" role="group" aria-label="Inspect each completed H4 close">
      {Array.from({ length: 12 }, (_, i) => {
        const bar = closes[i]
        return bar ? <button type="button" key={i} data-tone={tone(bar.pips)} data-after-exit={afterExit(bar.close_time)}
          aria-pressed={index === i} aria-label={`Candle ${i + 1}, ${signedPips(bar.pips)} pips ${closeTiming(bar.close_time, execution)}`}
          onClick={() => select(i)}>
          <span><i style={{ height: Math.max(2, 46 * Math.abs(bar.pips) / peak) + '%' }} /></span>
          {i + 1}
        </button> : <span key={i} aria-hidden="true">{i + 1}</span>
      })}
    </div>
    {firstAfter >= 0 && <small className="so-post">Striped bars from #{firstAfter + 1} closed after exit. They show market movement only.</small>}
  </section>
}

function Checkpoint({ check, close, execution }) {
  const afterExit = Date.parse(check.close_time) > Date.parse(execution?.exit_at)
  return <div className="so-check" data-tone={tone(close?.pips)}>
    <h5>After {check.bars} candles</h5>
    <strong>{close ? signedPips(close.pips) + ' pips' : check.status === 'gap' ? 'Data gap' : 'Pending'}</strong>
    <small>{reviewStamp(check.close_time)}</small>
    {afterExit ? <small className="so-post">After exit · market only</small>
      : execution && close && <small>{closeTiming(check.close_time, execution)}</small>}
    {close && <dl>
      <div><dt>Close</dt><dd>{price(close.price)}</dd></div>
      <div><dt>Max favorable</dt><dd data-tone={tone(check.favorable_pips)}>{signedPips(check.favorable_pips)}</dd></div>
      <div><dt>Max adverse</dt><dd data-tone={tone(check.adverse_pips)}>{signedPips(check.adverse_pips)}</dd></div>
    </dl>}
  </div>
}

export default function AssessmentOutcome({ snapshot, attempt, extra, hidden, onReveal, latest = false, children }) {
  const { context, loading, error, refresh } = extra
  const result = validatedOutcome(context, snapshot, hidden)
  const execution = context?.execution
  if (hidden) return <div className="so-line">Hidden with future candles.
    <button type="button" onClick={onReveal}>Show future candles &amp; outcome</button></div>
  const refreshAction = <button type="button" onClick={refresh} disabled={loading}>
    {loading ? 'Refreshing…' : snapshot.trade ? 'Refresh outcome' : 'Refresh chart context'}</button>
  if (!result) return <div className="so-line" role="status">
    {loading ? 'Loading later candles…' : error || 'Outcome data unavailable for this review.'}
    {refreshAction}</div>
  const { reference, closes, checkpoints, first_open: first } = result
  const side = result.side === 'long' ? 'Long' : 'Short'
  const age = referenceAge(result.reference_age_seconds)
  return <div className="assessment-outcome">
    <div className="so-line">
      <h5>{side} · {closes.length} of 12 H4 candles · {outcomeTiming(snapshot, attempt, first)}</h5>
      {refreshAction}
    </div>
    {error && <small role="alert">Refresh failed. Showing the last loaded results. {error}</small>}
    {children}
    <div className="so-reference">
      <span><b>Reference {price(reference.value)}</b> · {reference.basis === 'quote_midpoint' ? 'Quote midpoint' : 'Last H4 close'} · {reviewStamp(reference.time)}</span>
      {age && <span className="so-flag">Price predates cutoff by {age}</span>}
      <small>Cutoff {reviewStamp(result.cutoff_at)} · First full candle opens {reviewStamp(first)}.
        {result.skipped_partial && ' The candle in progress at cutoff is excluded.'}</small>
    </div>
    {result.missing_close && <div className="so-flag" role="status">
      Missing H4 close at {reviewStamp(result.missing_close)}. Later results are withheld until the gap is filled.
    </div>}
    <div className="so-checks">
      {checkpoints.map(check => <Checkpoint key={check.bars} check={check} close={closes[check.bars - 1]} execution={execution} />)}
    </div>
    {closes.length > 0 && <ClosePath closes={closes} execution={execution} />}
    {attempt && <Verdicts attempt={attempt} snapshot={snapshot} latest={latest} />}
    <small>Positive pips favor the {result.side}. Max favorable and adverse use all highs and lows from the first full candle through each checkpoint.
      {' '}These checkpoints measure market movement only and never change the saved assessment. Updated {reviewStamp(context.retrieved_at)}.</small>
  </div>
}
