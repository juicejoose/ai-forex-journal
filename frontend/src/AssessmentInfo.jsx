import { assessmentInfo } from './assessmentInfoData.js'
import { reviewStamp } from './reviewDetails.js'
import './AssessmentInfo.css'

const icons = {
  overview: 'M4 19h16M6 15v-4m6 4V5m6 10V8',
  strategy: 'm3 7 2 2 4-4m3 2h9M3 16l2 2 4-4m3 2h9',
  market: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
}

export default function AssessmentInfo({ review, snapshot, overall, onOpen }) {
  const { cards, example, hasAdvisory } = assessmentInfo(review, snapshot, overall)
  return <div className="review-overview assessment-info">
    <h4 className="review-title">How to read the assessments</h4>
    <p className="ai-guide-intro">Each tab answers a different question about the evidence
      {snapshot.cutoff_at ? <> available at {reviewStamp(snapshot.cutoff_at)}</> : ' saved for this review'}.
      {' '}Later candles on the chart cannot change these results.</p>
    <div className="ai-guide-cards">
      {cards.map(({ id, name, question, source, result, body, target }) =>
        <section key={id} data-tab={id} aria-label={name}>
          <h5>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icons[id]} /></svg>
            {name}
          </h5>
          <p className="ai-guide-question">{question}</p>
          <p>{body}</p>
          <div className="ai-guide-result">
            <span>{source}</span><strong>{result}</strong>
          </div>
          <button type="button" onClick={() => onOpen(target ?? id)}
            aria-label={'Open ' + name + ' overview'}>Open overview <span aria-hidden="true">→</span></button>
        </section>)}
    </div>
    <section className="ai-guide-example">
      <h5>Why the assessments can disagree</h5>
      <p>{example}</p>
      {hasAdvisory && <p>The <b>AI second opinion</b> in Overall asks whether a favorable verdict deserves a downgrade.
        {' '}Only Python’s override rules can lower the official label. The numerical score stays the same.</p>}
    </section>
  </div>
}
