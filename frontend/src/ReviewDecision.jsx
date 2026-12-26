import { useId, useState } from 'react'
import { componentNames, componentReading, signedPoints } from './assessmentWeighting.js'
import { reviewStamp } from './reviewDetails.js'
import { decisionModel } from './reviewDecision.js'
import './ReviewDecision.css'

const tones = { supported: 'positive', contradicted: 'negative', mixed: 'caution', neutral: 'muted' }
const pointTone = value => value > 0 ? 'positive' : value < 0 ? 'negative' : 'muted'
const groupGuide = {
  strategy: 'Each period uses its average net score. A short reverses the sign. Empty periods share their weight among the remaining periods.',
  structure: 'Swing direction contributes up to 15 points. A swing sequence confirmed in the last six H4 closes can add up to 5 more for persistence.',
  zones: 'Only the strongest reaction at the latest close counts. A held retest earns 15, a rejection 12 and a breakout 10. Equal opposing reactions cancel.',
  higher: 'Daily direction contributes up to 7 points and weekly direction up to 3. A mixed direction earns zero.',
}

function Step({ number, title, children, action }) {
  return <section className="decision-step">
    <div className="decision-line">
      <h5><span className="decision-number">{number}</span>{title}</h5>
      {action}
    </div>
    {children}
  </section>
}

export function ContributionGroups({ groups, weight }) {
  const [expanded, setExpanded] = useState(null)
  const id = useId()
  const active = groups.find(group => group.key === expanded)
  return <>
    <div className="decision-groups">
      {groups.map(({ key, name, max, points, partial }) =>
        <button type="button" key={key} aria-expanded={expanded === key} aria-controls={id}
          data-tone={pointTone(points)} onClick={() => setExpanded(key === expanded ? null : key)}>
          <span>{name}<i aria-hidden="true">›</i></span>
          <strong>{points == null ? '—' : signedPoints(points)} <small>{points == null ? 'Unavailable' :
            'of ' + max + (partial ? ' · Partial' : '')}</small></strong>
          <span className="review-scale" aria-hidden="true">
            {points != null && <span style={{ width: Math.abs(points) * 50 / 55 + '%',
              [points < 0 ? 'right' : 'left']: '50%' }} />}
          </span>
        </button>)}
    </div>
    <div id={id} hidden={!active} className="decision-parts">
      {active && <p>{groupGuide[active.key]}</p>}
      {active?.parts.map(part => <div key={part.key}>
        <span>{componentNames[part.key]}
          {part.candle_count > 0 && ' · ' + part.candle_count + ' H4'}
          {part.candle_count == null && part.points != null && <> · {componentReading(part, weight.max_points)}</>}
        </span>
        <span>{!part.weight ? 'Empty period · Weight redistributed' : part.points == null ? 'Unavailable' : <>
          {part.candle_count > 0 && <span>{part.candle_count > 1 ? 'Avg net' : 'Net'} {signedPoints(+part.net_score.toFixed(3))} / {weight.max_points}
            {' × '}{part.weight}{weight.side === 'short' ? ' × −1' : ''} ≈ </span>}
          <b>{signedPoints(part.points)} pts</b>{!part.candle_count && ' of ' + part.weight}
        </>}</span>
      </div>)}
    </div>
  </>
}

function Baseline({ model, weight }) {
  return <div className="decision-baseline">
    <div><span>Weighted baseline</span><strong>{signedPoints(weight.score)} / 100 <span aria-hidden="true">→</span> {model.baseline}</strong></div>
    <div className="decision-range">
      <div className="decision-axis" aria-hidden="true">
        {[-100, -60, -25, 0, 25, 60, 100].map(n =>
          <span key={n} style={{ left: (n + 100) / 2 + '%' }}>{signedPoints(n)}</span>)}
        <i style={{ left: (weight.score + 100) / 2 + '%' }} />
      </div>
      <small>{model.band}</small>
    </div>
  </div>
}

export default function ReviewDecision({ review, snapshot, overall, forming, independent, onOpen }) {
  const model = decisionModel(review, snapshot, overall)
  const trade = Boolean(snapshot.trade)
  const side = (snapshot.trade ?? snapshot.entry)?.direction
  const weight = overall?.weighting
  const weighted = model.kind === 'weighted'
  const verified = model.kind !== 'unavailable'
  const link = (id, label) => <button type="button" className="decision-link" onClick={() => onOpen(id)}>
    {label} <span aria-hidden="true">→</span>
  </button>
  const summary = overall?.explanation ?? (trade ? review.result.summary : review.result.explanation)
  return <div className="review-overview review-detail decision">
    <div className="decision-line decision-head">
      <h4 className="review-title">How the AI decides</h4>
      <span>{side === 'long' ? 'Long' : side === 'short' ? 'Short' : 'Saved'} {trade ? 'trade' : 'setup'}
        {weight && ' · Weighting v' + weight.version}</span>
    </div>
    <Step number={1} title="Evidence at the cutoff" action={link('timeline', 'Where the AI looks')}>
      <div className="decision-times">
        <span>Last completed H4 <b>{reviewStamp(snapshot.data_through)}</b></span>
        <span>Cutoff <b>{reviewStamp(snapshot.cutoff_at)}</b></span>
      </div>
      {weighted && <p>{trade
        ? 'Python scores the latest H4 close after entry separately from earlier closes during the trade. The entry score is a reference.'
        : 'Python counts each H4 close once across the latest candle, the rest of your saved range and the earlier setup history.'}
        {' '}Later chart candles are excluded.</p>}
    </Step>
    {weighted ? <>
      <Step number={2} title="Python adds the points" action={link('weighting', 'Assessment weighting')}>
        <p>Positive points support your {side}. Negative points oppose it. Select a group to see its inputs.</p>
        <ContributionGroups groups={model.groups} weight={weight} />
        <Baseline model={model} weight={weight} />
        <small>Evidence coverage {weight.coverage}% · {weight.coverage < 100 && 'Missing inputs reduce coverage. '}The score measures alignment. It cannot predict the chance of winning.</small>
      </Step>
      <Step number={3} title={model.opinion ? 'Two readings of the same baseline' : 'Official verdict'}
        action={model.opinion && link('overrides', 'Conditional overrides')}>
        {model.opinion && <p>Python sets the official verdict. To suggest a one-level downgrade, the AI must cite conflicting evidence or an active rule.</p>}
        <div className="decision-branches">
          <div data-tone={tones[overall.tone] ?? 'muted'}>
            <span>Python · Official</span><strong>{model.official}</strong>
            <p>{model.ruleText}</p>
            {!!model.triggers.length && <small>Active rules · {model.triggers.join(' · ')}</small>}
          </div>
          {model.opinion && <div data-tone="market">
            <span>AI · Advisory only</span><strong>{model.opinion.title}</strong>
            <p>{model.opinion.text}</p>
          </div>}
        </div>
      </Step>
    </> : <Step number={2} title={model.title} action={link('record', 'Assessment record')}>
      <p>{model.text}</p>
    </Step>}
    {verified && <Step number={weighted ? 4 : 3} title="AI interpretation"
      action={overall ? link('verdict', 'What shaped this verdict') : independent && link('citations', 'Cited facts')}>
      {weighted && <p>{trade
        ? 'The AI compares your entry premise with changes during the trade.'
        : 'The AI checks your proposed direction against the saved strategy and zones.'}
        {' '}It explains the verdict without adding points for its own analysis or the independent market perspective.</p>}
      {typeof summary === 'string' && summary && <blockquote>{summary}</blockquote>}
      {overall && <small>Cited in this review · {overall.cited.length} {overall.cited.length === 1 ? 'fact' : 'facts'} · {overall.readings.map(([name]) => name).join(' · ')}</small>}
      <div className="decision-line">
        <small>{weighted && 'A forming candle and scheduled events can add context only.'}</small>
        <div className="decision-links">
          {forming && link('forming', 'Forming H4 candle')}
          {link('guide', 'What the AI considers')}
        </div>
      </div>
    </Step>}
  </div>
}
