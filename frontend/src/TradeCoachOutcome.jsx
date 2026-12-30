import { useEffect, useState } from 'react'
import { API } from './api.js'
import AssessmentOutcome from './AssessmentOutcome.jsx'
import { matchesCoachOutcome, signedPips, validatedOutcome } from './assessmentOutcome.js'
import { reviewStamp } from './reviewDetails.js'

function Execution({ record, review, execution }) {
  const { snapshot } = review
  const closed = Boolean(record.exit)
  const actual = record.result?.pips
  const change = execution.review_to_exit_pips
  const recordedBefore = closed && Date.parse(record.exit.exit_at) <= Date.parse(snapshot.cutoff_at)
  return <section className="so-execution">
    <div>
      <h5>{closed ? 'Recorded trade · entry to exit' : 'Trade still open'}</h5>
      {closed ? <>
        <strong data-tone={Number(actual) > 0 ? 'positive' : Number(actual) < 0 ? 'negative' : 'muted'}>{signedPips(Number(actual))} pips</strong>
        <small>{record.entry.direction === 'long' ? 'Long' : 'Short'} · {record.entry.entry_price} → {record.exit.exit_price} · {reviewStamp(record.exit.exit_at)}</small>
      </> : <small>Entry {record.entry.entry_price} · {reviewStamp(record.entry.entry_at)}. No exit recorded.</small>}
    </div>
    {Number.isFinite(change) && <div>
      <h5>Review reference to exit</h5>
      <strong>{signedPips(change)} pips</strong>
      <small>Measured from the saved review price.</small>
    </div>}
    {!execution.same_entry && <small className="so-post">The entry changed after this review. The market path uses the original {snapshot.trade.direction} direction. The trade above uses the corrected entry.</small>}
    {recordedBefore && <small className="so-post">The recorded exit was at or before the cutoff. All later candles are market context only.</small>}
    {execution.reference_before_entry && <small className="so-post">The saved reference predates entry. Changes from that price can include movement before the trade.</small>}
  </section>
}

// Mounted only on the outcome tab. Switching reviews cancels the old request.
export default function TradeCoachOutcome({ review, record }) {
  const [context, setContext] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let disposed = false
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 45000)
    async function load() {
      setLoading(true)
      setError('')
      try {
        const response = await fetch(`${API}/trades/${record.id}/coach-reviews/${review.id}/outcome`,
          { cache: 'no-store', signal: controller.signal })
        const data = await response.json().catch(() => null)
        if (disposed) return
        if (!response.ok) {
          if ([404, 409].includes(response.status)) setContext(null)
          throw new Error(typeof data?.detail === 'string' ? data.detail : 'Could not load the assessment outcome.')
        }
        if (!matchesCoachOutcome(data, review, record) || !validatedOutcome(data, review.snapshot)) {
          setContext(null)
          throw new Error('The trade or review changed. Reopen this trade to refresh its details.')
        }
        setContext(data)
      } catch (err) {
        if (!disposed) setError(err.name === 'AbortError' ? 'Outcome request timed out. Please retry.' : err.message)
      } finally {
        clearTimeout(timer)
        if (!disposed) setLoading(false)
      }
    }
    load()
    return () => { disposed = true; clearTimeout(timer); controller.abort() }
  }, [record, review, reload])
  const extra = { context, loading, error, refresh: () => setReload(n => n + 1) }
  return <AssessmentOutcome snapshot={review.snapshot} attempt={review} extra={extra}>
    {context && <Execution record={record} review={review} execution={context.execution} />}
  </AssessmentOutcome>
}
