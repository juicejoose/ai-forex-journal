import { inputScoring } from './reviewInputScoring.js'
import { useInputSections } from './useInputSections.js'

export default function ReviewInputScoring({ review, snapshot, assessment, overall, onOpen }) {
  const weighted = assessment === 'overall' && overall?.weighting
  const { title, detail, sections } = inputScoring(review, snapshot, assessment, overall)
  const { details, toggleAll, toggleLabel } = useInputSections(sections)
  return <div className="ri-scoring">
    <div className="ig-method">
      <div className="ig-title"><h5>{title}</h5></div>
      <p>{detail}</p>
    </div>
    <div className="ri-results">
      {review.status === 'completed' && onOpen && <button type="button" className="review-weight-link"
        onClick={() => onOpen(weighted ? 'scoring' : 'tree')}>
        {weighted ? 'Scoring breakdown' : 'Assessment tree'} <span aria-hidden="true">→</span>
      </button>}
      {sections.length > 1 && <button type="button" className="ri-fold" onClick={toggleAll}>{toggleLabel}</button>}
    </div>
    {sections.map(({ role, tone, rows, empty, tag }) =>
      <details key={role} className="ri-group ri-score-group" data-role={role} data-tone={tone} {...details(role)}>
        <summary><b>{role}</b><span>{tag}</span></summary>
        {!rows.length && <div className="ig-empty">{empty}</div>}
        {rows.map(([name, text, result]) => <div className="ri-score-row" key={name}>
          <b>{name}</b>
          <div>{text}{result && <span>{result}</span>}</div>
        </div>)}
      </details>)}
  </div>
}
