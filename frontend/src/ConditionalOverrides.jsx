import { overallLabels } from './assessmentInputs.js'
import { overrideNames, signedPoints } from './assessmentWeighting.js'
import { displayFact, reviewStamp } from './reviewDetails.js'
import './ConditionalOverrides.css'

function Opinion({ advisory, eligible }) {
  return <section className="override-opinion">
    <h5>AI second opinion <span>Advisory only</span></h5>
    {!advisory ? <p>There is no saved AI comparison for this review.</p> : <>
      <p><strong>{!eligible ? 'No downgrade available' : advisory.would_downgrade
        ? 'Would lower to ' + overallLabels[advisory.hypothetical] : 'Would keep ' + overallLabels[advisory.hypothetical]}</strong></p>
      <p>{advisory.explanation}</p>
      <small>The AI considers one step from the weighted baseline. Its opinion never changes the official result.</small>
      <details>
        <summary>Evidence cited by the AI</summary>
        <ul>{[...advisory.rule_ids.map(id => overrideNames[id]), ...advisory.readings, ...advisory.facts.map(displayFact)]
          .map((reason, i) => <li key={i}>{reason}</li>)}</ul>
      </details>
    </>}
  </section>
}

function ZoneStatus({ state, zones }) {
  const name = zones.find(z => z.id === state.id)?.label ?? state.id
  return <div className="override-zone">
    <b>{name}</b> · {state.lower} – {state.upper} · {state.status === 'pending' ? 'awaiting close'
      : state.status === 'outside_at_start' ? 'already beyond at start' : state.status}
    {state.broken_at && <small>Break · {state.break_close} at {reviewStamp(state.broken_at)}</small>}
    {state.reclaimed_at && <small>Reclaim · {state.reclaim_close} at {reviewStamp(state.reclaimed_at)}</small>}
  </div>
}

export default function ConditionalOverrides({ overall, snapshot }) {
  const { weighting, adjusted, advisory } = overall
  const { verdict, side, score, overrides: rules } = weighting
  const { recent, triggers, critical_zones: zones } = rules
  const long = side === 'long'
  const checks = [
    ['opposing_choch', 'An opposing CHoCH in the last two closes and an opposing latest net.', recent.length < 1],
    ['two_closes', 'Both latest H4 nets oppose the ' + side + ' by at least 2 points each.', recent.length < 2],
    ['three_closes', 'All three latest nets oppose the ' + side + ' by 3 points or more on average.', recent.length < 3],
    ['critical_zone', long ? 'A close below critical support stays active until a close above its upper edge.'
      : 'A close above critical resistance stays active until a close below its lower edge.', zones.every(z => z.status === 'pending')],
  ]
  return <div className="overrides">
    <div className="override-outcomes">
      <div><h5>Weighted baseline</h5><strong>{overallLabels[verdict]}</strong>
        <small>{score === null ? 'Score unavailable' : signedPoints(score) + ' / 100 · ' + side}</small></div>
      <div data-tone={adjusted ? 'caution' : 'market'}><h5>Official · Python</h5>
        <strong>{overallLabels[overall.verdict]}</strong>
        <small>{!adjusted ? 'Unchanged' : rules.severity === 'cap' ? 'Capped at Mixed evidence' : 'Lowered one level'}</small>
        {adjusted && <small>{triggers.map(id => overrideNames[id]).join(' · ')}</small>}</div>
    </div>
    <Opinion advisory={advisory} eligible={Boolean(rules.one_step)} />
    <section className="override-checks">
      <h5>Python checks <span>{triggers.length} active</span></h5>
      <small>Only the strongest rule applies to a favorable baseline. The score stays the same.</small>
      {checks.map(([id, description, waiting], i) => {
        const active = triggers.includes(id)
        const empty = id === 'critical_zone' && !zones.length
        return <div className="override-check" key={id} data-tone={active ? 'caution' : 'muted'}>
          <div><b>{overrideNames[id]}</b> · {i < 2 ? 'One level' : 'Cap at mixed'}
            <small>{description}</small>
            {id === 'opposing_choch' && rules.opposing_choch_at && <small>CHoCH · {reviewStamp(rules.opposing_choch_at)}</small>}
            {id === 'critical_zone' && zones.map(z => <ZoneStatus key={z.id} state={z} zones={snapshot.zones ?? []} />)}
          </div>
          <span>{active ? 'Active' : empty ? 'No matching zone' : waiting ? 'Awaiting data' : 'Inactive'}</span>
        </div>
      })}
    </section>
    <h5>Latest completed H4 scores</h5>
    <small>{snapshot.trade ? 'Only candles that closed after entry count.' : 'Uses the full setup through capture, including closes before the custom range.'}
      {' '}Market net is bullish above zero and bearish below zero.</small>
    <div className="override-closes">{recent.map(row => <div key={row.close_time}>
      <b data-tone={row.net_score > 0 ? 'positive' : row.net_score < 0 ? 'negative' : 'muted'}>{signedPoints(row.net_score)}</b>
      <small>{reviewStamp(row.close_time)}</small>
    </div>)}</div>
  </div>
}
