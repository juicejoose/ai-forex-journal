import { inputScoringRows } from './reviewInputScoring.js'

export default function ReviewInputScoring({ review, snapshot, assessment, overall, onOpen }) {
  const weighted = assessment === 'overall' && overall?.weighting
  const rows = inputScoringRows(review, snapshot, assessment, overall)
  return <>
    <ul className="rd-lines">
      {rows.map(([title, detail]) => <li key={title}><b>{title}</b><small>{detail}</small></li>)}
    </ul>
    {review.status === 'completed' && onOpen && <button type="button" className="review-weight-link"
      onClick={() => onOpen(weighted ? 'scoring' : 'tree')}>
      {weighted ? 'Scoring breakdown' : 'Assessment tree'} <span aria-hidden="true">→</span>
    </button>}
  </>
}
