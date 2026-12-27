import { signedPoints } from './assessmentWeighting.js'
import { rangeLabel } from './setupRange.js'

function Contribution({ points }) {
  return <b className="se-period-points" data-sign={Math.sign(points)}>
    {points === null ? 'Unavailable' : signedPoints(points) + ' pts'}
  </b>
}

export default function WeightedWindows({ weighted, active, onPick, citations }) {
  const { group, periods, count, empty } = weighted
  return <section className="se-periods" aria-label="Four-factor scoring periods">
    <div className="se-period-summary">
      <strong>Four factors <Contribution points={group.points} /></strong>
      <span>{group.partial && 'Partial · '}{count} H4 · {group.max}% of Overall</span>
      <button type="button" aria-pressed={active.id === weighted.id}
        onClick={event => onPick(weighted.id, event)}>All periods</button>
    </div>
    <div className="se-period-list">
      {periods.map(({ id, label, part }) => <button type="button" key={id}
        className="se-period" data-period={id} data-missing={part.points === null}
        aria-pressed={active.id === id} onClick={event => onPick(id, event)}>
        <span className="se-period-title">{label} <Contribution points={part.points} /></span>
        <span>{rangeLabel(part.start)} – {rangeLabel(part.end)} ET</span>
        <span>{part.candle_count} H4 · {part.weight}% weight
          {part.points !== null && <> · {part.candle_count > 1 ? 'Avg net' : 'Net'} {part.net_score.toFixed(2)}</>}
        </span>
        {citations.has(id) && <span className="se-cited">Cited here</span>}
      </button>)}
    </div>
    {empty.length > 0 && <p>No candles in {empty.join(' or ')}. Python redistributed the weight across the remaining periods.</p>}
    {group.partial && <p>Missing scores keep their allocated weight and contribute no points. The subtotal covers only the available readings.</p>}
  </section>
}
