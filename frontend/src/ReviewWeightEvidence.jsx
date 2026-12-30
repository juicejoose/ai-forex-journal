import { overallLabels } from './assessmentInputs.js'
import { componentNames, signedPoints } from './assessmentWeighting.js'
import ConditionalOverrides from './ConditionalOverrides.jsx'
import { reviewStamp } from './reviewDetails.js'
import { overrideResult, weightReading } from './reviewWeightEvidence.js'
import './ReviewWeightEvidence.css'

export function WeightEvidence({ weighting }) {
  const { components, coverage, limitation, max_points: maximum, score, side, through, verdict } = weighting
  return <>
    <dl className="rd-stats">
      <div><dt>Baseline · {side}</dt><dd>{overallLabels[verdict]}</dd></div>
      <div><dt>Weighted score</dt><dd>{score === null ? 'Unavailable' : signedPoints(score) + ' / 100'}</dd></div>
      <div><dt>Coverage</dt><dd>{coverage}%</dd></div>
      <div><dt>Four-factor net</dt><dd>−{maximum} to +{maximum}</dd></div>
    </dl>
    <p className="rd-help">Through {reviewStamp(through)} · Positive points support your {side}.</p>
    {limitation ? <p>{limitation === 'no_new_close' ? 'No H4 candle had closed since entry.'
      : 'A required strategy reading was unavailable at this cutoff.'}</p>
      : <table className="ri-weights">
        <caption>Saved contributions · H4 windows use New York time. Arrows show base → applied weight.</caption>
        <thead><tr><th scope="col">Input</th><th scope="col">Weight</th><th scope="col">Points</th></tr></thead>
        <tbody>{components.map(part => <tr key={part.key}>
          <th scope="row">{componentNames[part.key]}
            <small title={Number.isFinite(part.net_score) ? 'Saved net ' + signedPoints(part.net_score) : undefined}>{weightReading(part)}</small>
            {part.candle_count > 0 && <small>
              <time dateTime={part.start}>{reviewStamp(part.start)}</time> – <time dateTime={part.end}>{reviewStamp(part.end)}</time>
            </small>}
          </th>
          <td>{Number.isFinite(part.base_weight) && <span>{part.base_weight}% → </span>}{part.weight}%</td>
          <td data-tone={part.points > 0 ? 'positive' : part.points < 0 ? 'negative' : 'muted'}>
            {signedPoints(part.points)}
          </td>
        </tr>)}</tbody>
      </table>}
  </>
}

export function OverrideEvidence({ weighting, snapshot }) {
  const { overrides, verdict } = weighting
  if (!overrides) return <p className="rd-help">No override checks were saved.</p>
  return <div className="score-section">
    <dl className="rd-stats">
      <div><dt>Baseline</dt><dd>{overallLabels[verdict]}</dd></div>
      <div><dt>Official verdict</dt><dd>{overallLabels[overrides.final_verdict]}</dd></div>
    </dl>
    <p>{overrideResult(weighting)}</p>
    <ConditionalOverrides weighting={weighting} snapshot={snapshot} />
  </div>
}
