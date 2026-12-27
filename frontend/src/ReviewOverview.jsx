import { scoreDirection, signedScore } from './tradeScores.js'
import { netScoreDisplay } from './reviewScores.js'
import { signedPoints } from './assessmentWeighting.js'
import { decisionModel } from './reviewDecision.js'
import { ContributionGroups } from './ReviewDecision.jsx'
import VerdictEvidence from './VerdictEvidence.jsx'
import './ReviewOverview.css'

const icons = {
  supported: 'M5 12l4 4L19 6',
  contradicted: 'M6 6l12 12M18 6L6 18',
  mixed: 'M3 7h17l-4-4m4 4-4 4M21 17H4l4-4m-4 4 4 4',
  insufficient_evidence: 'M5 12h.1M12 12h.1M19 12h.1',
  waiting: 'M12 5v7l5 3',
  neutral: 'M5 12h14',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  down: 'M12 4v16m-6-6 6 6 6-6',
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
    </div>
    <p>{overall.explanation}</p>
    <div className="review-weight-links">
      <button className="review-weight-link" type="button" onClick={() => onOpen('overview', 'evidence')}>
        Cited evidence <Icon name="down" />
      </button>
      {completed && <button className="review-weight-link" type="button" onClick={() => onOpen('tree')}>
        Assessment tree <Icon name="arrow" />
      </button>}
      {overall.weighting && <button className="review-weight-link" type="button" onClick={() => onOpen('scoring')}>
        Scoring breakdown{overall.weighting.score !== null && ' · ' + overall.weighting.coverage + '% coverage'} <Icon name="arrow" />
      </button>}
    </div>
    {forming?.hasAlert && <button type="button" className="review-provisional" onClick={() => onOpen('forming')}>
      <span>{forming.headline} · Unconfirmed</span><Icon name="arrow" />
    </button>}
    {snapshot.forming_candle === null && <small className="coach-record-note">No fresh forming H4 candle was available at capture.</small>}
  </section>
}

export function ScoreStrip({ windows, maximum, onOpen }) {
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

function OverallSummary({ review, snapshot, overall }) {
  const model = decisionModel(review, snapshot, overall)
  if (model.kind !== 'weighted') return <p className="coach-record-note">{model.text}</p>
  const weight = overall.weighting
  return <div className="review-detail">
    <section className="review-score-strip">
      <div className="review-line">
        <h4>Weighted contributions <small>For your {weight.side}</small></h4>
        <b>{signedPoints(weight.score)} / 100</b>
      </div>
      <ContributionGroups groups={model.groups} weight={weight} />
    </section>
    <div className="rd-grid">
      <section className="rd-panel">
        <h5>Baseline · {model.baseline}</h5>
        <p>{model.ruleText}</p>
        {!!model.triggers.length && <p><small>Active rules · {model.triggers.join(' · ')}</small></p>}
      </section>
      {model.opinion && <section className="rd-panel" data-tone="market">
        <h5>AI second opinion · Advisory only</h5>
        <p><b>{model.opinion.title}</b></p>
        <p>{model.opinion.text}</p>
      </section>}
    </div>
  </div>
}

export function MarketCitations({ independent }) {
  const { perspective } = independent
  return <div className="review-overview market-citations">
    <h4 className="review-title">Cited facts</h4>
    <div className="review-analyses">
      <ReviewAnalysis independent title="Independent market perspective" badge={<small>Unscored</small>}>
        <p>{perspective.explanation}</p>
        <details open>
          <summary>Facts cited for this perspective ({perspective.cited.length})</summary>
          <ul>{perspective.cited.map(fact => <li key={fact.id}>{fact.text}</li>)}</ul>
        </details>
      </ReviewAnalysis>
    </div>
  </div>
}

function MarketSummary({ independent, onOpen }) {
  if (!independent) return <p>Independent perspective unavailable because some saved evidence is missing.</p>
  const { perspective, check, counterargument } = independent
  return <>
    <div className="review-analyses">
      <ReviewAnalysis independent title="Independent market perspective" badge={<small>Unscored</small>}
        noteTitle={check?.kind === 'invalidation' ? 'Possible invalidation' : 'What to monitor'} note={check?.text}>
        <p>{perspective.explanation}</p>
        <button className="review-weight-link" type="button" onClick={() => onOpen('citations')}>
          Cited facts ({perspective.cited.length}) <Icon name="arrow" />
        </button>
      </ReviewAnalysis>
    </div>
    <div className="review-detail">
      <section className="rd-panel" data-tone="caution">
        <h5>Counterargument</h5>
        <p>{counterargument.explanation}</p>
        <button className="review-weight-link" type="button" onClick={() => onOpen('challenge')}>
          View evidence and blind spots <Icon name="arrow" />
        </button>
      </section>
    </div>
  </>
}

export default function ReviewOverview({ assessment, review, snapshot, overall, independent, forming, windows, children, onOpen }) {
  const { result } = review
  const rules = snapshot.trade ? snapshot.rule_set : snapshot.rule_evaluation?.rule_set
  if (!result) return <p>This review has no AI assessment. The captured evidence is available in the section menu.</p>
  if (assessment === 'overall') return <div className="review-overview">
    <Verdict overall={overall} forming={forming} snapshot={snapshot}
      completed={review.status === 'completed'} onOpen={onOpen} />
    <OverallSummary review={review} snapshot={snapshot} overall={overall} />
    {overall && <VerdictEvidence overall={overall} snapshot={snapshot} onOpen={onOpen} />}
  </div>
  if (assessment === 'market') return <div className="review-overview">
    <MarketSummary independent={independent} onOpen={onOpen} />
  </div>
  return <div className="review-overview">
    <div className="review-analyses">{children}</div>
    <ScoreStrip windows={windows} maximum={rules?.max_points} onOpen={review.status === 'completed' ? onOpen : null} />
  </div>
}
