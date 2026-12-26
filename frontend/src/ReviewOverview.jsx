import { scoreDirection, signedScore } from './tradeScores.js'
import { netScoreDisplay } from './reviewScores.js'
import { overallLabels } from './assessmentInputs.js'
import { signedPoints } from './assessmentWeighting.js'
import './ReviewOverview.css'

const icons = {
  supported: 'M5 12l4 4L19 6',
  contradicted: 'M6 6l12 12M18 6L6 18',
  mixed: 'M3 7h17l-4-4m4 4-4 4M21 17H4l4-4m-4 4 4 4',
  insufficient_evidence: 'M5 12h.1M12 12h.1M19 12h.1',
  waiting: 'M12 5v7l5 3',
  neutral: 'M5 12h14',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  strategy: 'M3 18l6-7 4 4 8-10m-6 0h6v6',
  perspective: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM16 8l-2.5 5.5L8 16l2.5-5.5Z',
}

function Icon({ name }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[name]} />
  </svg>
}

function Verdict({ overall, forming, snapshot, onOpen, completed }) {
  if (!overall) return <p className="coach-overall-missing">Overall assessment unavailable · Check saved evidence</p>
  const waiting = snapshot.catalog.readout?.hold_closes === 0
  return <section className="review-verdict" aria-label="Overall AI assessment" data-tone={waiting ? 'waiting' : overall.tone}>
    <div className="review-line">
      <h4><span className="review-medallion"><Icon name={waiting ? 'waiting' : overall.tone} /></span>
        <span><small>{overall.weighting?.overrides ? 'Official assessment · Python' : overall.weighting ? 'Weighted assessment' : 'Overall AI assessment'}</small>{overall.label}</span>
      </h4>
      <button type="button" onClick={() => onOpen('verdict')}>Why this verdict <Icon name="arrow" /></button>
    </div>
    <p>{overall.explanation}</p>
    {(completed || overall.weighting) && <div className="review-weight-links">
      {completed && <button className="review-weight-link" type="button" onClick={() => onOpen('decision')}>
        How the AI decides <Icon name="arrow" />
      </button>}
      {overall.weighting && <button className="review-weight-link" type="button" onClick={() => onOpen('weighting')}>
        {overall.adjusted ? 'Baseline · ' + overallLabels[overall.weighting.verdict] + ' ' + signedPoints(overall.weighting.score) + '/100'
          : (overall.weighting.score !== null ? 'Coverage ' + overall.weighting.coverage + '% · ' : '') + 'View weighting'} <Icon name="arrow" />
      </button>}
      {overall.weighting?.overrides && <button className="review-weight-link" type="button" onClick={() => onOpen('overrides')}>
        Overrides &amp; AI second opinion <Icon name="arrow" />
      </button>}
    </div>}
    {forming?.hasAlert && <button type="button" className="review-provisional" onClick={() => onOpen('forming')}>
      <span>{forming.headline} · Unconfirmed</span><Icon name="arrow" />
    </button>}
    {snapshot.forming_candle === null && <small className="coach-record-note">No fresh forming H4 candle was available at capture.</small>}
  </section>
}

function ScoreStrip({ windows, maximum, onOpen }) {
  if (!windows?.length) return null
  return <section className="review-score-strip">
    <div className="review-line">
      <h4>Four-factor net scores
        {Number.isFinite(maximum) && maximum > 0 && <small>−{maximum} to +{maximum}</small>}
      </h4>
      {onOpen && <button type="button" onClick={() => onOpen('timeline')}>View timeline <Icon name="arrow" /></button>}
    </div>
    <dl className="review-scores" aria-label="Saved four-factor net scores">
      {windows.map(([name, score]) => {
        const value = netScoreDisplay(score, maximum)
        return <div key={name}>
          <dt>{name}</dt>
          <dd data-direction={value?.direction}>
            {value ? <><b>{signedScore(value.net)}</b> {scoreDirection(value.direction)}</> : 'Unavailable'}
            {value?.width != null && <span className="review-scale" aria-hidden="true">
              <span style={{ width: value.width + '%', [value.net < 0 ? 'right' : 'left']: '50%' }} />
            </span>}
          </dd>
        </div>
      })}
    </dl>
  </section>
}

export function ReviewAnalysis({ title, badge, noteTitle, note, children, independent = false }) {
  return <section className={independent ? 'independent-review' : 'review-strategy'} aria-label={title}>
    <div className="review-line">
      <h4><Icon name={independent ? 'perspective' : 'strategy'} />{title}</h4>
      {badge}
    </div>
    {children}
    {note && <div className="review-note">
      <h5>{noteTitle}</h5>
      <p>{note}</p>
    </div>}
  </section>
}

export default function ReviewOverview({ review, snapshot, overall, independent, forming, windows, children, onOpen }) {
  const { result } = review
  const rules = snapshot.trade ? snapshot.rule_set : snapshot.rule_evaluation?.rule_set
  const check = independent?.check
  if (!result) return <p>This review has no AI assessment. The captured evidence is available in the section menu.</p>
  return <div className="review-overview">
    {result.overall_assessment && <Verdict overall={overall} forming={forming} snapshot={snapshot}
      completed={review.status === 'completed'} onOpen={onOpen} />}
    <ScoreStrip windows={windows} maximum={rules?.max_points} onOpen={review.status === 'completed' ? onOpen : null} />
    <div className="review-analyses">
      {children}
      {independent ? <ReviewAnalysis independent title="Independent market perspective" badge={<small>Unscored</small>}
        noteTitle={check?.kind === 'invalidation' ? 'Possible invalidation' : 'What to monitor'} note={check?.text}>
        <p>{independent.perspective.explanation}</p>
      </ReviewAnalysis> : result.independent_review && <p>Independent perspective unavailable because some saved evidence is missing.</p>}
    </div>
  </div>
}
