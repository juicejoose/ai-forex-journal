import { useState } from 'react'
import { CapturedEvidence, EvidenceDisclosure, EvidenceList } from './CoachEvidence.jsx'
import ReviewZoneEvidence from './ReviewZoneEvidence.jsx'
import { ReviewAnalysis } from './ReviewOverview.jsx'
import { tradeReviewWindows } from './reviewScores.js'
import ReviewReader from './ReviewReader.jsx'
import { setupTime } from './setupEvaluation.js'
import { alignmentChange, coachLabels, premiseStatus } from './tradeCoach.js'
import { scoreDirection, scoreDirectionColor, signedScore } from './tradeScores.js'

const tone = {
  supported: 'trade-positive', supports: 'trade-positive',
  contradicted: 'trade-negative', opposes: 'trade-negative', challenged: 'trade-negative',
}

export function CoachSignals({ review, labels, alignment, compact = false }) {
  if (!labels && !alignment) return null
  const readout = review.snapshot.catalog.readout
  const total = review.hold_alignment?.total
  return <>
    <dl className="coach-signals">
      <div>
        <dt>{labels?.atEntry ? 'At entry' : 'Four factors'}</dt>
        <dd className={tone[readout?.strategy_alignment]}>{alignment?.headline ?? labels.alignment}</dd>
      </div>
      {labels && <div>
        <dt>Price action</dt>
        <dd className={tone[readout.price_action.status]}>{labels.priceAction}</dd>
      </div>}
    </dl>
    {alignment && <p className="coach-coverage">
      {total} {total === 1 ? 'close' : 'closes'}{!compact && ' since entry'} · {alignment.coverage}
    </p>}
  </>
}

function TradePremise({ checks, evidence }) {
  return <div className="coach-premise">
    <ul>{checks.map(check => <li key={JSON.stringify([check.source,check.excerpt,check.window])}>
      <div className="coach-check-heading">
        <b className={tone[check.status]}>{premiseStatus[check.status]}</b>
        <span>{check.source === 'entry_reason' ? 'Entry reason' : 'Observations'} · {check.window === 'at_entry' ? 'At entry' : 'Since entry'}</span>
      </div>
      <blockquote>{check.excerpt}</blockquote>
      <p>{check.explanation}</p>
      {check.evidence_ids.length > 0 && <EvidenceDisclosure summary={`Market evidence (${check.evidence_ids.length})`}>
        <ul>{check.evidence_ids.map(id => {
          const fact = evidence.find(item => item.id === id)
          return <li key={id}>{fact ? <><time dateTime={fact.through}>{setupTime(fact.through)}</time> · {fact.text}</> : 'Evidence unavailable'}</li>
        })}</ul>
      </EvidenceDisclosure>}
    </li>)}</ul>
  </div>
}

function FactorValue({ state }) {
  const points = state.bullish_points + state.bearish_points
  return <span className={scoreDirectionColor(state.outcome)}>
    {scoreDirection(state.outcome)}{points > 0 && ` · ${points} ${points === 1 ? 'pt' : 'pts'}`}
  </span>
}

function FactorChanges({ history }) {
  return <ul className="coach-factor-list">{history.map(factor =>
    <li key={factor.factor_id}>
      <b>{factor.name}</b>
      <div>{factor.changed_at && <><FactorValue state={factor.previous} /> → </>}<FactorValue state={factor.latest} /></div>
      <small>{factor.changed_at ? setupTime(factor.changed_at) : 'Unchanged since entry'} · {factor.consecutive_closes} consecutive {factor.consecutive_closes === 1 ? 'close' : 'closes'}</small>
    </li>
  )}</ul>
}

export default function TradeCoachReview({ review, labels, alignment, initialSection }) {
  const [zoneId, setZoneId] = useState(null)
  const { snapshot, result, hold_alignment: hold } = review
  const { catalog } = snapshot
  const readout = labels && catalog.readout
  const price = readout?.price_action
  const change = alignmentChange(snapshot)
  const factors = !labels?.atEntry && readout?.factor_history
  const zones = labels ? catalog.facts.map(fact => fact.evidence?.zone).filter(zone => zone?.patterns?.windows) : []
  const sections = [
    result?.premise_checks?.length > 0 && {
      id: 'premise', label: 'Your trade premise',
      content: <TradePremise checks={result.premise_checks} evidence={snapshot.premise_evidence} />,
    },
    (alignment || factors?.length > 0 || result?.change_facts?.length > 0 || change) && {
      id: 'changes', label: 'Changes since entry', title: 'What changed since entry', content: <>
        {alignment && <dl className="coach-fields">
          <div><dt>H4 closes ({hold.total})</dt><dd>{alignment.coverage}</dd></div>
          <div><dt>Average market net</dt><dd>{alignment.averageNet}</dd></div>
          {alignment.previous && <div><dt>Previous closes</dt><dd>{alignment.previous}</dd></div>}
          <div><dt>Recent market {hold.recent_nets.length === 1 ? 'net' : 'nets'}</dt><dd>{alignment.recentNets}</dd></div>
        </dl>}
        {change && <p>Alignment since entry · {change}</p>}
        {factors?.length > 0 && <><h4>Latest change by factor</h4><FactorChanges history={factors} /></>}
        <EvidenceList title="Changes the coach cited" ids={result?.change_facts} catalog={catalog} />
      </>,
    },
    zones.length > 0 && {
      id: 'zones', label: 'Zone comparison', view: ReviewZoneEvidence,
      props: { review, snapshot, zones, zoneId, onSelect: setZoneId, priceAction: labels.priceAction },
    },
    (result?.supporting_facts?.length > 0 || result?.conflicting_facts?.length > 0) && {
      id: 'support', label: 'Support & conflict', title: 'Supporting and conflicting evidence', content: <>
        <EvidenceList title="Supporting evidence" ids={result.supporting_facts} catalog={catalog} />
        <EvidenceList title="Conflicting evidence" ids={result.conflicting_facts} catalog={catalog} />
      </>,
    },
    (result?.watch_conditions?.length > 0 || result?.invalidation_conditions?.length > 0) && {
      id: 'watch', label: 'Watch & invalidation', title: 'What to watch and possible invalidation', content: <>
        <EvidenceList title="Conditions to monitor" ids={result.watch_conditions} catalog={catalog} conditions />
        <EvidenceList title="Possible invalidation scenarios" ids={result.invalidation_conditions} catalog={catalog} conditions />
      </>,
    },
    (price?.matches.length > 0 || result?.context_facts?.length > 0 || catalog.limitations?.length > 0) && {
      id: 'context', label: 'Market context & limits', title: 'Market context and limitations', content: <>
        {price?.matches.length > 0 && <><h4>Price action at the latest close</h4>
          <ul>{price.matches.map(match => <li key={match.event_id}>
            {match.zone_label} · {match.kind.replaceAll('_',' ')} · {match.direction}
          </li>)}</ul></>}
        <EvidenceList title="Market, plan and zone context" ids={result?.context_facts} catalog={catalog} />
        {catalog.limitations?.length > 0 && <><h4>Limitations</h4><ul>{catalog.limitations.map(text => <li key={text}>{text}</li>)}</ul></>}
      </>,
    },
    { id: 'facts', label: 'All captured facts', title: 'All captured facts and original review inputs',
      content: <CapturedEvidence snapshot={snapshot} /> },
  ]
  const windows = tradeReviewWindows(snapshot)
  const title = result?.overall_assessment ? 'Trade assessment' : labels ? 'Coach interpretation'
    : coachLabels[result?.assessment] + ' · earlier review method'
  return <ReviewReader review={review} snapshot={snapshot} sections={sections} initialSection={initialSection} windows={windows}>
    {result && <ReviewAnalysis title={title} noteTitle="Main concern" note={result.main_concern}>
      <p>{result.summary}</p>
      <CoachSignals review={review} labels={labels} alignment={alignment} />
      {labels?.atEntry && <p className="coach-coverage">{labels.headline}</p>}
      {!alignment && !snapshot.latest_summary && Number.isFinite(readout?.market_net_score) &&
        <p className="coach-coverage">Market net {signedScore(readout.market_net_score)}</p>}
      {readout?.price_action.partial_coverage && !labels.atEntry && <p className="coach-stale">Some zones have incomplete history.</p>}
    </ReviewAnalysis>}
  </ReviewReader>
}
