import { useState } from 'react'
import { assessmentInputs, formingEvidence } from './assessmentInputs.js'
import { guideLegend, guideRows, reviewRecord, reviewStamp } from './reviewDetails.js'

export function AssessmentGuide({ review, snapshot, assessment }) {
  const compare = assessment === 'overall'
  const [selected, setSelected] = useState(compare ? null : assessment === 'market' ? 1 : 0)
  const primary = snapshot.trade ? 'Trade' : 'Setup'
  const weighted = (snapshot.trade ? snapshot : review.score_context)?.weighting?.version === 1
  const columns = [[primary, primary + ' assessment']]
  if (review.result.independent_review) columns.push(['Market', 'Independent perspective'])
  if (review.result.overall_assessment) columns.push(['Overall', weighted ? 'Weighted assessment' : 'Overall AI assessment'])
  const visible = selected === null ? columns : [columns[selected]]
  const rows = guideRows(assessmentInputs(review, snapshot), selected)
  const classified = Boolean(rows[0]?.[3])
  const Legend = classified ? 'details' : 'section'
  return <div className="coach-guide">
    {compare && columns.length > 1 && <div className="rd-filter" role="group" aria-label="Filter by assessment">
      <button type="button" aria-pressed={selected === null} onClick={() => setSelected(null)}>Compare all</button>
      {columns.map(([short, full], i) => <button type="button" key={short} aria-pressed={selected === i}
        onClick={() => setSelected(i)}>{full}</button>)}
    </div>}
    {compare ? classified && <p className="rd-help">Each label explains the input’s purpose. The columns show how each assessment can use it.</p>
      : <p className="rd-help">{visible[0][1]} · {classified
        ? 'These inputs were available at the cutoff. The explanation may cite only some of them.'
        : 'This earlier review has no saved input classification. These descriptions explain its method.'}</p>}
    {assessment === 'market' && review.result.overall_assessment && formingEvidence(snapshot) &&
      <p className="rd-help">The Forming H4 candle page shows provisional context for Overall only.</p>}
    {compare && (snapshot.trade ? snapshot : review.score_context)?.weighting?.overrides && <p className="rd-help">
      Python checks recent H4 scores, changes of character and critical zones after weighting. Only Python can lower the official verdict.
      The AI gives a separate opinion about the same baseline in Conditional overrides.
    </p>}
    <Legend className="rd-legend">
      {classified ? <summary>Evidence classification &amp; legend</summary> : <h5>Legend</h5>}
      {classified && <p className="rd-help">Score history shows whether alignment persisted.
        Each label describes the role of the evidence. A confirmed reaction can support or challenge your side.</p>}
      <dl>
        {guideLegend(rows).map(([role, meaning]) =>
          <div key={role}>
            <dt data-role={role} aria-label={role === '—' ? 'Dash' : undefined}><span>{role}</span></dt>
            <dd>{meaning}</dd>
          </div>
        )}
      </dl>
    </Legend>
    <table className="coach-inputs">
      <caption>{selected === null ? 'Inputs by assessment type' : columns[selected][1] + ' inputs'} · {rows.length}</caption>
      <thead><tr><th scope="col">Input</th>{visible.map(([short, full]) =>
        <th key={short} scope="col" aria-label={full}><span>{full}</span><span>{short}</span></th>
      )}</tr></thead>
      {rows.map(([topic, description, roles, category]) =>
        <tbody key={topic}>
          <tr>
            <th scope="row">{topic}{category && <span className="evidence-class">{category}</span>}</th>
            {roles.map((role, i) => <td key={visible[i][0]} data-role={role}
              aria-label={role === '—' ? 'Not used' : undefined}><span>{role}</span></td>)}
          </tr>
          <tr><td colSpan={roles.length + 1}>{description}</td></tr>
        </tbody>
      )}
    </table>
    {compare && columns.length === 3 && <p className="rd-help">{weighted
      ? 'Python weights separate H4 periods once, then adds swing direction and persistence, zone reactions and higher timeframe direction. The AI explains the saved total.'
      : classified
      ? 'Classes describe the inputs available for this review. They carry no numerical weights. See What shaped this verdict for the evidence cited.'
      : 'The overall verdict weighs both analyses without adding strategy points.'}</p>}
  </div>
}

export function AssessmentRecord({ review, snapshot, assessment }) {
  const { timing, versions } = reviewRecord(review, snapshot)
  const complete = review.status === 'completed'
  const title = assessment === 'market' ? 'Independent market perspective'
    : assessment === 'strategy' ? (snapshot.trade ? 'Trade assessment' : 'Setup assessment')
    : (snapshot.trade ? 'Trade review' : 'Setup assessment')
  return <>
    <div className="rd-record">
      <h5>{title}</h5>
      <span className="rd-pill" data-tone={complete ? 'positive' : 'caution'}>{review.status}</span>
    </div>
    {snapshot.market_closure && <p className="rd-help">Market closed at cutoff — {snapshot.market_closure.name}. Prices through {reviewStamp(snapshot.data_through)}.</p>}
    <dl className="rd-stats rd-times">{timing.map(([label, time]) => <div key={label}>
      <dt>{label}</dt><dd>{reviewStamp(time)}</dd>
    </div>)}</dl>
    <section className="rd-panel" data-tone="market">
      <h5>Model and strategy</h5>
      <dl className="rd-versions">{versions.map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
    <p className="rd-help">Times are in New York. {complete && 'The AI used evidence saved at the cutoff. Its interpretation leaves the strategy scores unchanged.'}
      {complete && assessment !== 'overall' && review.result?.independent_review && ' The tabs share one saved review, model and cutoff.'}</p>
  </>
}
