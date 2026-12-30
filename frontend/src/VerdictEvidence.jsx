import { verdictGroups } from './verdictGroups.js'
import { CitedFact } from './ReviewMarketContext.jsx'
import './VerdictEvidence.css'

function Citation({ item, onOpen }) {
  const content = <>
    <span className="citation-label">{item.label}{item.category && <span className="evidence-class">{item.category}</span>}</span>
    {item.fact ? <CitedFact fact={item.fact} /> : <span>{item.text}</span>}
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
      {role !== 'context' && item.fact
        ? <>{item.category && <span className="evidence-class">{item.category}</span>}<CitedFact fact={item.fact} /></>
        : <Citation item={item} onOpen={onOpen} />}
    </li>)}</ul>
  </section>
}

export default function VerdictEvidence({ overall, snapshot, onOpen }) {
  const side = snapshot.trade?.direction ?? snapshot.entry?.direction
  const pending = snapshot.catalog.readout?.hold_closes === 0
  const direction = ['long', 'short'].includes(side) ? 'your ' + side : 'the direction'
  const { supports, conflicts, context } = verdictGroups(overall, side)
  return <section className="verdict-evidence">
    <h4 data-review-evidence tabIndex={-1}>What shaped this verdict</h4>
    <p>The AI cited these observations in its explanation.{overall.weighting && ' They carry no extra points.'}</p>
    <div className="verdict-sides">
      <EvidenceGroup title={pending ? 'Support at entry' : 'Supports ' + direction}
        role="supports" items={supports} onOpen={onOpen} />
      <EvidenceGroup title={pending ? 'Conflict at entry' : 'Challenges ' + direction}
        role="conflicts" items={conflicts} onOpen={onOpen} />
    </div>
    <EvidenceGroup title="Additional context" role="context" items={context} onOpen={onOpen} />
  </section>
}
