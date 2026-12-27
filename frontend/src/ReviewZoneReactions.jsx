import { displayFact, reviewStamp } from './reviewDetails.js'
import { zoneReactions } from './reviewZoneReactions.js'
import { patternLabel } from './setupPatterns.js'

export default function ReviewZoneReactions({ review, snapshot, assessment, weighting, onOpen, hasHistory }) {
  const { matches, message, partial, through, opposed } = zoneReactions(review, snapshot, weighting)
  const side = (snapshot.trade ?? snapshot.entry)?.direction
  return <>
    <p className="rd-help">Only a rejection, breakout or held retest at the latest completed H4 close qualifies.
      Earlier candles establish the pattern. An unfinished candle cannot confirm a reaction.</p>
    <section className="rd-panel" data-tone="market">
      <h5>Latest eligible H4 close {through && <span>{reviewStamp(through)}</span>}</h5>
      {matches.length > 0 && <ul className="rd-lines">
        {matches.map(({ id, label, event, role, scored }) => <li key={id}>
          <b>{label}</b> · {patternLabel(event)}
          {event.description && <small>{displayFact(event.description)}</small>}
          <span className="rd-pill" data-tone={role === 'supports' ? 'positive' : 'negative'}>
            {role === 'supports' ? 'Supports' : 'Conflicts with'} {side ? 'your ' + side : 'the selected direction'}
          </span>
          {scored !== null && <> · {scored ? 'Strongest match · counted' : 'Excluded from score'}</>}
        </li>)}
      </ul>}
      {message && <p>{message}</p>}
      {partial && <p className="rd-help">Some zones have incomplete history.</p>}
      {hasHistory && <button type="button" className="review-weight-link" onClick={() => onOpen('zones')}>
        View zone comparison <span aria-hidden="true">→</span>
      </button>}
    </section>
    {assessment === 'overall' && matches.some(match => match.scored) &&
      <p className="rd-help">Only the strongest reaction counts. Equally strong matches in the same direction count once.
        {opposed && ' Opposing matches tied here, so the zone contribution was zero.'}</p>}
  </>
}
