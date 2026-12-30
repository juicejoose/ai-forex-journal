import { useState } from 'react'
import { overallLabels } from './assessmentInputs.js'
import { signedPips, referenceAge } from './assessmentOutcome.js'
import { signedPoints } from './assessmentWeighting.js'
import { reviewStamp } from './reviewDetails.js'
import { pairNames, timingLabels } from './performance.js'
import { factorNames, reading } from './factorPerformance.js'

const statusLabel = { pending: 'Pending', gap: 'Data gap', unavailable: 'Unavailable', outside: 'After exit', revised: 'Entry changed' }
const size = 10

function ReviewRow({ item, trade, weighted, horizon, baseline, factors, ExtraDetails }) {
  const { row, point, status } = item
  const move = status === 'complete' ? point.pips : null
  const age = referenceAge((Date.parse(row.cutoff_at) - Date.parse(row.reference.time)) / 1000)
  return <details className="pf-record">
    <summary>
      <span className="pf-name"><b>{row.title || (trade ? 'EUR/USD trade' : 'EUR/USD setup')}</b>
        <small>{row.side === 'long' ? 'Long' : 'Short'} · {reviewStamp(row.cutoff_at)}</small></span>
      <span>{overallLabels[item.group]}</span>
      {weighted && <span>{signedPoints(row.score)}</span>}
      <b data-tone={move > 0 ? 'up' : move < 0 ? 'down' : ''}>{statusLabel[status] ?? signedPips(move)}
        {point.after_exit && status === 'complete' && <small>After exit</small>}</b>
    </summary>
    <div className="pf-detail">
      <div><small>Assessment · {timingLabels[row.timing]}</small>{reviewStamp(row.assessed_at)}
        <small>Four-factor {row.strategy_version ? 'v' + row.strategy_version : 'version unavailable'}</small></div>
      <div><small>{row.reference.basis === 'quote_midpoint' ? 'Quote midpoint' : 'Last completed close'}</small>
        {row.reference.value.toFixed(6).replace(/0$/, '')}<small>{age ? age + ' before cutoff' : 'At cutoff'}</small></div>
      {weighted && <div><small>{baseline ? 'Official verdict' : 'Weighted baseline'}</small>{overallLabels[baseline ? row.verdict : row.baseline]}
        <small>AI suggestion · {overallLabels[row.advisory] ?? 'No eligible comparison'}</small></div>}
      <div><small>After {horizon} candles</small>{point.close_time ? reviewStamp(point.close_time) : 'Unavailable'}
        {point.after_exit && <small>Post-exit market context</small>}</div>
      {trade && <div><small>Recorded exit</small>{row.exit_at ? reviewStamp(row.exit_at) : 'Still open'}</div>}
      {move !== null && <div><small>Max favorable / adverse</small>
        {signedPips(point.favorable_pips)} / {signedPips(point.adverse_pips)} pips</div>}
      {ExtraDetails && <ExtraDetails row={row} />}
      {factors && <>
        <div className="pf-frozen"><small>Saved signals · Latest completed H4{row.data_through && ' · ' + reviewStamp(row.data_through)}</small></div>
        {Object.entries(factorNames([item], weighted)).map(([key, label]) =>
          <div key={key}><small>{label}</small>{reading(key, row.factors)}</div>)}
      </>}
    </div>
  </details>
}

export default function PerformanceReviews({ view, horizon, trade, weighted, baseline, factors, selection, clear, ExtraDetails }) {
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(0)
  const rows = (selection?.matches ?? view.items).filter(item => {
    if (filter === 'all') return true
    if (filter === 'excluded') return item.status !== 'complete'
    if (item.status !== 'complete') return false
    return (weighted && item.pair === filter) || item.group === filter
  }).reverse()
  const index = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1))
  return <section className={'pf-card pf-records' + (weighted ? ' pf-weighted' : '')}>
    <div className="pf-line"><h3>Review details · {rows.length}</h3>
      {selection ? <div className="pf-controls"><b>{selection.title}</b>
        <button type="button" onClick={clear}>Show all reviews</button></div> :
      <select aria-label="Filter review details" value={filter} onChange={e => { setFilter(e.target.value); setPage(0) }}>
        <option value="all">All reviews in sample</option><option value="excluded">Excluded from averages</option>
        <optgroup label={baseline ? 'Completed by baseline' : 'Completed by final verdict'}>
          {view.verdicts.map(({ key, n }) => <option key={key} value={key}>{overallLabels[key]} · {n}</option>)}
        </optgroup>
        {weighted && <optgroup label="Python vs. AI">
          {Object.entries(pairNames).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </optgroup>}
      </select>}
    </div>
    <div className="pf-head pf-columns">
      <span>{trade ? 'Trade' : 'Setup'} / cutoff · NY</span><span>{baseline ? 'Baseline' : 'Final verdict'}</span>{weighted && <span>Score</span>}
      <span>{horizon} H4 · pips</span>
    </div>
    {rows.slice(index * size, index * size + size).map(item =>
      <ReviewRow key={item.row.review_id} item={item} trade={trade} weighted={weighted} horizon={horizon}
        baseline={baseline} factors={factors} ExtraDetails={ExtraDetails} />)}
    {!rows.length && <p>No reviews match this filter.</p>}
    {rows.length > size && <div className="pf-line pf-pager">
      <button type="button" disabled={!index} onClick={() => setPage(index - 1)}>Newer</button>
      <span>Page {index + 1} of {Math.ceil(rows.length / size)}</span>
      <button type="button" disabled={(index + 1) * size >= rows.length} onClick={() => setPage(index + 1)}>Older</button>
    </div>}
  </section>
}
