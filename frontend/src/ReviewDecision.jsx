import { useId, useState } from 'react'
import { componentNames, componentReading, signedPoints } from './assessmentWeighting.js'
import { groupGuide } from './reviewDecision.js'
import './ReviewDecision.css'

const pointTone = value => value > 0 ? 'positive' : value < 0 ? 'negative' : 'muted'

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

export function BaselineScale({ score }) {
  return <span className="decision-axis" aria-hidden="true">
    {[-100, -60, -25, 0, 25, 60, 100].map(n =>
      <span key={n} style={{ left: (n + 100) / 2 + '%' }}>{signedPoints(n)}</span>)}
    <i style={{ left: (score + 100) / 2 + '%' }} />
  </span>
}
