import { useState } from 'react'
import { EvidenceDisclosure, EvidenceFields, FactDetails } from './CoachEvidence.jsx'
import { displayFact, filterEvidence, reviewStamp } from './reviewDetails.js'
import { patternLabel } from './setupPatterns.js'

function Fact({ item }) {
  const { id, text, evidence, predicate } = item
  const zone = evidence?.zone
  const label = { score_custom: 'Custom', score_full: 'Full' }[id] ?? id
  const rule = predicate?.field === 'future_h4_close' && ['gt', 'lt'].includes(predicate.operator)
    ? { field: 'Future H4 close', operator: predicate.operator === 'gt' ? 'Above' : 'Below', value: predicate.value }
    : predicate
  return <li>
    <span className="rd-id" title={id}>{label}</span>
    <div>
      {zone?.price_position ? <>
        <p><b>{zone.label}</b> · {zone.kind} · {zone.lower}–{zone.upper}</p>
        <p>Reference {zone.price_position}{zone.price_position !== 'inside' && Number.isFinite(zone.distance_pips) && ' · ' + zone.distance_pips + ' pips from the nearest edge'}
          {zone.last_close_position && ' · H4 close ' + zone.last_close_position}</p>
        {zone.history?.status === 'not_requested' && <small>No origin recorded</small>}
      </> : <p>{displayFact(text)}</p>}
      {evidence && Object.keys(evidence).length > 0 &&
        <EvidenceDisclosure summary={'Saved evidence · ' + id}>
          {zone?.price_position && <p>{displayFact(text)}</p>}
          <FactDetails evidence={evidence} />
        </EvidenceDisclosure>}
      {rule && <EvidenceDisclosure summary="Condition details"><EvidenceFields value={rule} /></EvidenceDisclosure>}
    </div>
  </li>
}

export function FactGroup({ title, items, tone = 'market', empty }) {
  if (!items.length && !empty) return null
  return <section className="rd-panel" data-tone={tone}>
    <h5>{title} <span>{items.length}</span></h5>
    {items.length ? <ul className="rd-facts">{items.map(item => <Fact item={item} key={item.id} />)}</ul>
      : <p className="rd-empty">{empty}</p>}
  </section>
}

export function EvidenceSides({ supporting, conflicting, watch, invalidations, side, atEntry }) {
  const conditions = Boolean(watch)
  return <>
    <p className="rd-help">{conditions
      ? 'These are possible future checks. The assessment does not confirm that any of them happened.'
      : (atEntry ? 'Entry evidence only. ' : '') + 'Counts show how many facts the AI cited for your ' + side + '. They add no strategy points.'}</p>
    <div className="rd-grid">
      <FactGroup items={conditions ? watch : supporting} tone={conditions ? 'market' : 'positive'}
        title={conditions ? 'Conditions to monitor' : 'Supporting evidence'} empty={conditions
          ? 'No watch conditions were cited.' : 'No supporting facts were cited.'} />
      <FactGroup items={conditions ? invalidations : conflicting} tone={conditions ? 'caution' : 'negative'}
        title={conditions ? 'Possible invalidation' : 'Conflicting evidence'} empty={conditions
          ? 'No invalidation condition was cited.' : 'No conflicting facts were cited.'} />
    </div>
  </>
}

export function PriceContext({ snapshot, items = [], matches = [] }) {
  const { trade, trade_plan: plan, reference_price: price, entry } = snapshot
  const values = [
    ['Reference price', Number.isFinite(price?.value) ? price.value.toFixed(5) : null],
    [trade ? 'Trade entry' : 'Planned entry', trade ? trade.entry_price : plan?.entry_price],
    ['Estimated pips at review', trade && snapshot.unrealized?.pips],
    [trade ? 'Initial stop' : 'Stop loss', trade ? trade.initial_stop_loss : plan?.stop_loss],
    [trade ? 'Initial target' : 'Take profit', trade ? trade.initial_take_profit : plan?.take_profit],
    ['Reward / risk', plan?.reward_to_risk_display != null ? plan.reward_to_risk_display + ' to 1' : null],
  ].filter(([, value]) => value != null && value !== '')
  const notes = trade ? snapshot.review_observations : entry?.observations
  const limits = snapshot.catalog?.limitations ?? []
  const basis = { quote_midpoint: 'Quote midpoint', last_completed_close: 'Last completed close' }[price?.basis]
  return <>
    {values.length > 0 && <dl className="rd-stats">{values.map(([name, value]) =>
      <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
    {price?.time && <p className="rd-help">{basis ?? 'Reference price'} · {reviewStamp(price.time)}</p>}
    {trade?.entry_reason && <div className="rd-insight"><h5>Entry reasoning</h5><p>{trade.entry_reason}</p></div>}
    {trade?.entry_observations && <div className="rd-insight"><h5>Entry observations</h5><p>{trade.entry_observations}</p></div>}
    {notes && <div className="rd-insight"><h5>{trade ? 'Your review observations' : 'Your chart observations'}</h5><p>{notes}</p></div>}
    {matches.length > 0 && <section className="rd-panel" data-tone="market">
      <h5>Price action at the latest close</h5>
      <ul className="rd-lines">{matches.map(match =>
        <li key={match.event_id}><b>{match.zone_label}</b> · {patternLabel(match)}</li>)}</ul>
    </section>}
    <FactGroup title={trade ? 'Market, plan and zone context' : 'Saved setup context'} items={items} />
    {limits.length > 0 && <EvidenceDisclosure summary={'Limitations (' + limits.length + ')'}>
      <ul className="rd-lines">{limits.map(text => <li key={text}>{text}</li>)}</ul>
    </EvidenceDisclosure>}
  </>
}

function RecordList({ title, entries, query }) {
  if (!entries.length) return null
  const filtered = filterEvidence(entries, query)
  return <section className="rd-panel" data-tone="market">
    <h5>{title} <span>{filtered.length} of {entries.length}</span></h5>
    {filtered.length ? filtered.map(({ id, text, evidence, ...metadata }) =>
      <EvidenceDisclosure key={id} summary={<><span className="rd-id">{id}</span> {displayFact(text)}</>}>
        {Object.keys(metadata).length > 0 && <EvidenceFields value={metadata} />}
        {evidence && <FactDetails evidence={evidence} />}
      </EvidenceDisclosure>) : <p className="rd-empty">No matches</p>}
  </section>
}

export function CapturedEvidence({ snapshot }) {
  const [query, setQuery] = useState('')
  const { facts, conditions = [], limitations, ...other } = snapshot.catalog
  const proximity = snapshot.premise_evidence?.filter(fact => fact.kind === 'entry_zone_proximity') ?? []
  const zones = { saved_entry_setup: 'Saved entry setup', trade_entry_zones: 'Recorded with the trade',
    setup_and_trade_entry_zones: 'Linked setup and trade entry', saved_trade_zones: 'Saved trade zones, including later edits', review_annotations: 'Supplied at this review' }
  return <>
    <h5>Review inputs</h5>
    <EvidenceFields value={{ entry_reason: snapshot.trade.entry_reason, entry_observations: snapshot.trade.entry_observations,
      review_observations: snapshot.review_observations, zones: zones[snapshot.zone_source] ?? snapshot.zone_source }} />
    {snapshot.entry_zones_corrected && <p className="rd-help">Entry checks use the original zones. Checks since entry use the corrected levels.</p>}
    {proximity.length > 0 && <EvidenceDisclosure summary={'Entry distance to saved zones (' + proximity.length + ')'}>
      <ul className="rd-lines">{proximity.map(fact => <li key={fact.id}>{reviewStamp(fact.through)} · {fact.text}</li>)}</ul>
    </EvidenceDisclosure>}
    <div className="rd-search">
      <input type="search" aria-label="Search saved facts and conditions" placeholder="Search by ID or text"
        value={query} onChange={event => setQuery(event.target.value)} />
      {query && <button type="button" onClick={() => setQuery('')}>Clear</button>}
    </div>
    <RecordList title="Captured facts" entries={facts} query={query} />
    <RecordList title="Conditions" entries={conditions} query={query} />
    {Object.keys(other).length > 0 && <EvidenceDisclosure summary="Additional review data"><EvidenceFields value={other} /></EvidenceDisclosure>}
    {limitations?.length > 0 && <EvidenceDisclosure summary="Saved limitations"><ul className="rd-lines">{limitations.map(text => <li key={text}>{text}</li>)}</ul></EvidenceDisclosure>}
  </>
}
