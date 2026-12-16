import { copyReferenceEntry, setupEntryReference, setupTime } from './setupEvaluation.js'

export function TradePlanFields({ value, direction, assessmentMode, snapshot, editing, loading, onChange }) {
  const planned = assessmentMode === 'planned_trade'
  const filled = [value.entryPrice, value.stopLoss, value.takeProfit].some(item => item.trim())
  const reference = setupEntryReference(snapshot)
  const update = patch => onChange({tradePlan: { ...value, ...patch }})
  return <section className="se-plan-input" aria-label="Assessment mode">
    <h4>Assessment mode</h4>
    <div className="se-assessment-modes" role="group" aria-label="Assessment mode">
      <button type="button" aria-pressed={!planned} onClick={() => planned && onChange({assessmentMode:'market_setup'})}>Market setup</button>
      <button type="button" aria-pressed={planned} onClick={() => !planned && onChange({assessmentMode:'planned_trade'})}>Planned trade</button>
    </div>
    <p className="se-help">{planned
      ? 'Review your proposed levels against the strategy and zones. Saving calculates pip distances and reward-to-risk.'
      : filled ? 'Saving in Market setup mode leaves your draft prices out of this assessment.'
        : 'Review direction, momentum and zones without assuming an entry.'}</p>
    {reference && <div className="se-plan-reference">
      <div className="se-row">
        <span>{!reference.quote ? 'Last completed H4 close' : editing ? 'Saved practice midpoint' : 'Practice midpoint at chart load'}</span>
        <strong>{reference.price}</strong>
      </div>
      <time dateTime={reference.time}>{setupTime(reference.time)}</time>
      <button type="button" disabled={loading} onClick={() => onChange(copyReferenceEntry(value, reference))}>
        {!reference.quote ? 'Use H4 close as entry' : editing ? 'Use saved price as entry' : 'Use current price as entry'}
      </button>
    </div>}
    {planned && <>
      <div className="se-fields se-plan-fields">
        <label>Planned entry<input required inputMode="decimal" value={value.entryPrice} placeholder="1.10000"
          onChange={event => update({entryPrice:event.target.value, copiedAt:null})} /></label>
        <label>Stop loss<input required inputMode="decimal" value={value.stopLoss} placeholder={direction === 'long' ? '1.09800' : '1.10200'}
          onChange={event => update({stopLoss:event.target.value})} /></label>
        <label>Take profit<input required inputMode="decimal" value={value.takeProfit} placeholder={direction === 'long' ? '1.10400' : '1.09600'}
          onChange={event => update({takeProfit:event.target.value})} /></label>
      </div>
      {value.copiedAt && reference && value.entryPrice !== reference.price &&
        <p className="se-help" role="status">Entry still uses the price from {setupTime(value.copiedAt)}.</p>}
      <div className="se-plan-guidance">
        <p className="se-help">{direction === 'long' ? 'Long · Stop below entry, target above.' : 'Short · Stop above entry, target below.'}</p>
        {filled && <button type="button" onClick={() => update({entryPrice:'', stopLoss:'', takeProfit:'', copiedAt:null})}>Clear prices</button>}
      </div>
    </>}
  </section>
}

export default function SavedTradePlan({ plan }) {
  if (!plan) return null
  return <section className="se-plan-result" aria-label="Saved trade plan">
    <div className="se-row"><h4>Saved trade plan</h4><span className="se-help">{plan.direction === 'long' ? 'Long' : 'Short'} · User-entered levels</span></div>
    <dl className="se-plan-metrics">
      <div><dt>Planned entry</dt><dd>{plan.entry_price}</dd></div>
      <div><dt>Stop loss</dt><dd>{plan.stop_loss}</dd></div>
      <div><dt>Take profit</dt><dd>{plan.take_profit}</dd></div>
      <div><dt>Risk distance</dt><dd>{plan.risk_pips} <small>pips</small></dd></div>
      <div><dt>Potential reward</dt><dd>{plan.reward_pips} <small>pips</small></dd></div>
      <div><dt>Reward / risk</dt><dd>{plan.reward_to_risk_display} <small>: 1</small></dd></div>
    </dl>
    <p className="se-help">{plan.assumptions}</p>
    {plan.zone_positions.length > 0 && <details><summary>Planned levels relative to your zones</summary>
      <div className="se-plan-table" role="region" aria-label="Trade-plan zone comparisons" tabIndex={0}>
        <table><thead><tr><th>Zone</th><th>Entry</th><th>Stop</th><th>Target</th></tr></thead>
          <tbody>{plan.zone_positions.map(zone => <tr key={zone.zone_id}><th scope="row">{zone.label}<small>{zone.kind}</small></th>
            <td>{zone.entry_position}</td><td>{zone.stop_position}</td><td>{zone.target_position}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="se-help">Positions use your exact zone boundaries. A level on an edge is inside the zone. These comparisons do not grade level placement or predict execution.</p>
    </details>}
  </section>
}
