import { useId, useState } from 'react'
import { guideTable } from './assessmentInputs.js'
import { reviewRecord, reviewStamp } from './reviewDetails.js'

function FactorEvidence({ evidence }) {
  const { description, role, category } = evidence
  return <div className="rd-rule-evidence">
    <span className="evidence-class">{category}</span>
    <span data-role={role}><span>{role}</span></span>
    <span>{description}</span>
  </div>
}

function FactorRules({ factors }) {
  return <ol className="rd-rules" aria-label="Scoring rules per completed H4 candle">
    {factors.map(({ id, name, points, bullish, bearish, evidence }) =>
      <li key={id}>
        <div className="rd-rule-heading">
          <strong>{name}</strong>
          {Number.isFinite(points) && <span>Up to {points} {points === 1 ? 'point' : 'points'} per candle</span>}
        </div>
        {bullish && bearish ? <div className="rd-rule-sides">
          <div><b data-tone="positive">Bullish</b> {bullish}</div>
          <div><b data-tone="negative">Bearish</b> {bearish}</div>
        </div> : 'Rule details were not saved with this review.'}
        {evidence && <FactorEvidence evidence={evidence} />}
      </li>
    )}
  </ol>
}

export function AssessmentGuide({ review, snapshot, assessment }) {
  const overall = assessment === 'overall'
  const [expanded, setExpanded] = useState(false)
  const rulesId = useId()
  const weighting = (snapshot.trade ? snapshot : review.score_context)?.weighting
  const short = overall ? 'Overall' : assessment === 'market' ? 'Market' : snapshot.trade ? 'Trade' : 'Setup'
  const title = assessment === 'market' ? 'Independent perspective' : short + ' assessment'
  const { rows, legend } = guideTable(review, snapshot, assessment)
  const classified = Boolean(rows[0]?.category)
  const Legend = classified ? 'details' : 'section'
  return <div className="coach-guide">
    <h5>What the AI considers</h5>
    <p className="rd-help">{title} · {classified
      ? 'These inputs were available at the cutoff. The explanation may cite only some of them.'
      : 'This earlier review has no saved input classification. These descriptions explain its method.'}</p>
    {overall && weighting?.overrides && <p className="rd-help">
      Python checks recent H4 scores, changes of character and critical zones after weighting. Only Python can lower the official verdict.
      Open Scoring breakdown to see the rule checks and the AI’s separate opinion.
    </p>}
    <Legend className="rd-legend">
      {classified ? <summary>Evidence classification &amp; legend</summary> : <h5>Legend</h5>}
      {classified && <p className="rd-help">Score history shows whether alignment persisted.
        Each label describes the role of the evidence. A confirmed reaction can support or challenge your side.</p>}
      <dl>
        {legend.map(([role, meaning]) =>
          <div key={role}>
            <dt data-role={role}><span>{role}</span></dt>
            <dd>{meaning}</dd>
          </div>
        )}
      </dl>
    </Legend>
    <table className="coach-inputs">
      <caption>{title} inputs · {rows.length}</caption>
      <thead><tr>
        <th scope="col">Input</th>
        <th scope="col" aria-label={title}><span>{title}</span><span>{short}</span></th>
      </tr></thead>
      {rows.map(({ topic, description, role, category, factors }) =>
        <tbody key={topic}>
          <tr className={factors ? 'rd-rule-row' : undefined}>
            <th scope="row">
              {factors ? <button type="button" aria-expanded={expanded} aria-controls={rulesId}
                onClick={() => setExpanded(open => !open)}>
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m6 3 5 5-5 5" />
                </svg>
                {topic}
              </button> : topic}
              {category && <span className="evidence-class">{category}</span>}
            </th>
            <td data-role={role}><span>{role}</span></td>
          </tr>
          <tr><td colSpan={2}>
            {description}
            {factors && <div id={rulesId} hidden={!expanded}>
              {expanded && <FactorRules factors={factors} />}
            </div>}
          </td></tr>
        </tbody>
      )}
    </table>
    {overall && <p className="rd-help">{weighting?.version === 1
      ? 'Python weights separate H4 periods once, then adds swing direction and persistence, zone reactions and higher timeframe direction. The AI explains the saved total.'
      : classified
      ? 'Classes describe the inputs available for this review. They carry no numerical weights. Overview shows the evidence the AI cited.'
      : 'The overall verdict uses the saved analysis without adding strategy points.'}</p>}
  </div>
}

export function ReviewInfoButton({ dialog }) {
  return <button type="button" className="review-info-button" title="Review info" aria-label="Review info"
    aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <circle cx="10" cy="10" r="8" />
      <path d="M10 9v5M10 6h.01" />
    </svg>
    <span>Review info</span>
  </button>
}

export function AssessmentRecord({ dialog, review, snapshot }) {
  const titleId = useId()
  const { timing, versions } = reviewRecord(review, snapshot)
  const complete = review.status === 'completed'
  return <dialog ref={dialog} aria-labelledby={titleId} className="review-info review-overview review-detail"
    onCancel={event => event.stopPropagation()}>
    <header className="rd-record">
      <div>
        <h4 id={titleId}>Assessment record</h4>
        <span>{snapshot.trade ? 'Trade review' : 'Setup assessment'}</span>
        <span className="rd-pill" data-tone={complete ? 'positive' : 'caution'}>{review.status}</span>
      </div>
      <button type="button" onClick={() => dialog.current.close()} aria-label="Close review info">Done</button>
    </header>
    {snapshot.market_closure && <p className="rd-help">Market closed at cutoff — {snapshot.market_closure.name}. Prices through {reviewStamp(snapshot.data_through)}.</p>}
    <dl className="rd-stats rd-times">{timing.map(([label, time]) => <div key={label}>
      <dt>{label}</dt><dd>{reviewStamp(time)}</dd>
    </div>)}</dl>
    <section className="rd-panel" data-tone="market">
      <h5>Model and strategy</h5>
      <dl className="rd-versions">{versions.map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
    <p className="rd-help">Times are in New York.
      {complete && ' The AI used evidence saved at the cutoff. Its interpretation leaves the strategy scores unchanged.'}
      {complete && (review.result?.overall_assessment || review.result?.independent_review) && ' All tabs share this review, model and cutoff.'}</p>
  </dialog>
}
