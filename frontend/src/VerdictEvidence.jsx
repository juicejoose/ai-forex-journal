import { ReviewAnalysis } from './ReviewOverview.jsx'
import { verdictGroups } from './verdictGroups.js'
import './VerdictEvidence.css'

function Citation({ item, onOpen }) {
  const content = <>
    <span className="citation-label">{item.label}{item.category && <span className="evidence-class">{item.category}</span>}</span>
    <span>{item.text}</span>
  </>
  return item.section ? <button type="button" className="citation-row" data-section={item.section} onClick={() => onOpen(item.section)}>
    {content}<span aria-hidden="true">→</span>
  </button> : <div className="citation-row">{content}</div>
}

function EvidenceGroup({ title, items, role, onOpen }) {
  if (!items.length) return null
  return <section className="verdict-group" data-role={role} aria-label={title}>
    <h5>{title}</h5>
    <ul>{items.map(item => <li key={item.key}>
      {role !== 'context' && !item.section
        ? <>{item.category && <span className="evidence-class">{item.category}</span>}{item.text}</>
        : <Citation item={item} onOpen={onOpen} />}
    </li>)}</ul>
  </section>
}

function VerdictBreakdown({ overall, snapshot, onOpen }) {
  const side = snapshot.trade?.direction ?? snapshot.entry?.direction
  const pending = snapshot.catalog.readout?.hold_closes === 0
  const direction = ['long', 'short'].includes(side) ? 'your ' + side : 'the direction'
  const { supports, conflicts, context } = verdictGroups(overall, side)
  return <>
    <div className="verdict-heading">
      <h4 className="review-title">What shaped this verdict</h4>
      <span className={pending ? 'coach-verdict' : 'coach-verdict is-' + overall.tone}>{overall.label}</span>
    </div>
    <p>{overall.explanation}</p>
    {overall.weighting && <button type="button" className="review-weight-link" onClick={() => onOpen('weighting')}>
      View weighting <span aria-hidden="true">→</span>
    </button>}
    <div className="verdict-sides">
      <EvidenceGroup title={pending ? 'Support at entry' : 'Supports ' + direction}
        role="supports" items={supports} onOpen={onOpen} />
      <EvidenceGroup title={pending ? 'Conflict at entry' : 'Challenges ' + direction}
        role="conflicts" items={conflicts} onOpen={onOpen} />
    </div>
    <EvidenceGroup title="Additional context" role="context" items={context} onOpen={onOpen} />
  </>
}

export default function VerdictEvidence({ overall, independent, snapshot, onOpen }) {
  const perspective = independent?.perspective
  return <div className="review-overview verdict-evidence">
    {overall ? <VerdictBreakdown overall={overall} snapshot={snapshot} onOpen={onOpen} /> :
      <h4 className="review-title">Cited facts</h4>}
    {perspective && <div className="review-analyses">
      <ReviewAnalysis independent title="Independent market perspective" badge={<small>Unscored</small>}>
        <p>{perspective.explanation}</p>
        <details open={!overall}>
          <summary>Facts cited for this perspective ({perspective.cited.length})</summary>
          <ul>{perspective.cited.map(fact => <li key={fact.id}>{fact.text}</li>)}</ul>
        </details>
      </ReviewAnalysis>
    </div>}
  </div>
}
