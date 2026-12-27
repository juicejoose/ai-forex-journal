import { overallLabels } from './assessmentInputs.js'
import { overrideChecks, overrideNames, signedPoints } from './assessmentWeighting.js'
import { displayFact, reviewStamp } from './reviewDetails.js'
import './ConditionalOverrides.css'

export function Opinion({ advisory, eligible }) {
  if (!advisory) return <p className="rd-help">No verified AI second opinion was saved for this review.</p>
  return <details className="override-opinion">
    <summary>
      <b>AI second opinion</b>
      <span>{!eligible ? 'No downgrade available' : advisory.would_downgrade
        ? 'Would lower to ' + overallLabels[advisory.hypothetical] : 'Would keep ' + overallLabels[advisory.hypothetical]}</span>
      <span className="rd-pill">Advisory only</span>
    </summary>
    <p>{advisory.explanation}</p>
    <small>The AI can suggest a one-level downgrade from an eligible baseline. Its opinion never changes the official result.</small>
    <details>
      <summary>Evidence cited by the AI</summary>
      <ul>{[...advisory.rule_ids.map(id => overrideNames[id]), ...advisory.readings, ...advisory.facts.map(displayFact)]
        .map((reason, i) => <li key={i}>{reason}</li>)}</ul>
    </details>
  </details>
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

export default function ConditionalOverrides({ weighting, snapshot }) {
  const { recent, triggers, critical_zones: zones, opposing_choch_at: chochAt } = weighting.overrides
  const checks = overrideChecks(weighting)
  return <div className="overrides">
    <section className="override-checks" aria-label="Python checks">
      <small>{weighting.limitation
        ? 'These checks were saved at the cutoff. Without a weighted baseline, no downgrade can apply.'
        : 'Only the strongest active rule can lower a favorable baseline. The numeric score stays the same.'}</small>
      {checks.map(([id, description, waiting], i) => {
        const active = triggers.includes(id)
        const empty = id === 'critical_zone' && !zones.length
        return <div className="override-check" key={id} data-tone={active ? 'caution' : 'muted'}>
          <div><b>{overrideNames[id]}</b> · {i < 2 ? 'One level' : 'Cap at mixed'}
            <small>{description}</small>
            {id === 'opposing_choch' && chochAt && <small>CHoCH · {reviewStamp(chochAt)}</small>}
            {id === 'critical_zone' && zones.map(z => <ZoneStatus key={z.id} state={z} zones={snapshot.zones ?? []} />)}
          </div>
          <span>{active ? 'Active' : empty ? 'No matching zone' : waiting ? 'Awaiting data' : 'Inactive'}</span>
        </div>
      })}
    </section>
    <h5>Latest completed H4 scores</h5>
    <small>{snapshot.trade ? 'Only candles that closed after entry count.' : 'Uses the full setup through capture, including closes before the custom range.'}
      {' '}Market net is bullish above zero and bearish below zero.</small>
    {recent.length ? <div className="override-closes">
      {recent.map(row => <div key={row.close_time}>
        <b data-tone={row.net_score > 0 ? 'positive' : row.net_score < 0 ? 'negative' : 'muted'}>{signedPoints(row.net_score)}</b>
        <small>{reviewStamp(row.close_time)}</small>
      </div>)}
    </div> : <small>No eligible H4 scores were saved for these checks.</small>}
  </div>
}
