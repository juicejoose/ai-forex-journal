import { decisionModel } from './reviewDecision.js'
import { signedPoints } from './assessmentWeighting.js'
import { BaselineScale } from './ReviewDecision.jsx'
import AssessmentWeighting from './AssessmentWeighting.jsx'
import ConditionalOverrides, { Opinion } from './ConditionalOverrides.jsx'
import './ScoringBreakdown.css'

function ScoreSummary({ model, overall }) {
  if (model.kind !== 'weighted') return <div className="rd-insight">
    <h5>{model.title}</h5>
    <p>{model.text}</p>
  </div>

  const { weighting: { side, score, overrides }, adjusted } = overall
  return <div className="score-summary">
    <section>
      <h5>{overrides ? 'Weighted baseline' : 'Weighted verdict'} · {side}
        <span>{signedPoints(score)} / 100</span>
      </h5>
      <strong>{model.baseline}</strong>
      <BaselineScale score={score} />
      {!overrides && <small>{model.ruleText}</small>}
    </section>
    {overrides && <section data-tone={adjusted ? 'caution' : 'market'}>
      <h5>Official verdict · Python
        <span className="rd-pill">{!adjusted ? 'Unchanged' : overrides.severity === 'cap' ? 'Capped' : 'Lowered one level'}</span>
      </h5>
      <strong>{model.official}</strong>
      <small>{model.ruleText}</small>
      {adjusted && <small>Active rules · {model.triggers.join(' · ')}</small>}
    </section>}
  </div>
}

export default function ScoringBreakdown({ review, snapshot, overall }) {
  const model = decisionModel(review, snapshot, overall)
  const { weighting, advisory } = overall
  const rules = weighting.overrides
  return <div className="scoring-breakdown">
    <ScoreSummary model={model} overall={overall} />
    {rules && <Opinion advisory={advisory} eligible={Boolean(rules.one_step)} />}
    <div className="score-sections">
      {model.kind === 'weighted' && <details open className="score-section">
        <summary>Assessment weighting<span>{weighting.coverage}% coverage</span></summary>
        <AssessmentWeighting weighting={weighting} />
      </details>}
      {rules && <details open className="score-section">
        <summary>Conditional overrides<span>{rules.triggers.length} active</span></summary>
        <ConditionalOverrides weighting={weighting} snapshot={snapshot} />
      </details>}
    </div>
  </div>
}
