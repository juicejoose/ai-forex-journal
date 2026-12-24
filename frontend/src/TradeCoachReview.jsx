import { useState } from 'react'
import { EvidenceDisclosure } from './CoachEvidence.jsx'
import { CapturedEvidence, EvidenceSides, FactGroup, PriceContext } from './ReviewEvidence.jsx'
import { citedItems, holdDistribution, reviewStamp } from './reviewDetails.js'
import ReviewZoneEvidence from './ReviewZoneEvidence.jsx'
import { ReviewAnalysis } from './ReviewOverview.jsx'
import { tradeReviewWindows } from './reviewScores.js'
import ReviewReader from './ReviewReader.jsx'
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
  const [filter, setFilter] = useState('all')
  const windows = { at_entry: 'At entry', since_entry: 'Since entry' }
  const tones = { supported: 'positive', challenged: 'negative', awaiting_confirmation: 'caution' }
  const list = filter === 'all' ? checks : checks.filter(check => check.window === filter)
  return <>
    {Object.keys(windows).every(key => checks.some(check => check.window === key)) &&
      <div className="rd-filter" role="group" aria-label="Filter premise checks">
        {Object.entries({ all: 'All checks', ...windows }).map(([key, label]) =>
          <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
      </div>}
    {list.map(check => <section key={JSON.stringify([check.source, check.excerpt, check.window])}
      className="rd-panel" data-tone={tones[check.status] ?? 'muted'}>
      <h5>{premiseStatus[check.status]} <span>{check.source === 'entry_reason' ? 'Entry reason' : 'Observations'} · {windows[check.window]}</span></h5>
      <blockquote>{check.excerpt}</blockquote>
      <p>{check.explanation}</p>
      {check.evidence_ids.length > 0 && <EvidenceDisclosure summary={'Market evidence (' + check.evidence_ids.length + ')'}>
        <ul className="rd-lines">{citedItems(check.evidence_ids, evidence).map(fact =>
          <li key={fact.id}>{fact.through && <small>{reviewStamp(fact.through)}</small>}{fact.text}</li>)}</ul>
      </EvidenceDisclosure>}
    </section>)}
  </>
}

function HoldSummary({ alignment, hold }) {
  const parts = holdDistribution(hold)
  return <>
    <dl className="rd-stats">
      <div><dt>Completed H4 closes</dt><dd>{hold.total}</dd></div>
      <div><dt>Average market net</dt>
        <dd className={hold.average_net > 0 ? 'trade-positive' : hold.average_net < 0 ? 'trade-negative' : undefined}>{alignment.averageNet}</dd>
      </div>
      <div><dt>Recent market {hold.recent_nets.length === 1 ? 'net' : 'nets'}</dt><dd>{alignment.recentNets}</dd></div>
    </dl>
    {parts.length > 0 ? <section className="rd-distribution" aria-label="H4 closes by trade alignment">
      <div aria-hidden="true">{parts.map(p =>
        <span key={p.key} data-tone={p.tone} style={{ width: p.percent + '%' }} />)}</div>
      {parts.map(p => <span key={p.key} data-tone={p.tone}>{p.label} · {p.count}</span>)}
    </section> : <p className="rd-help">{alignment.coverage}</p>}
    <p className="rd-help">{alignment.headline}{alignment.previous && ' · ' + alignment.previous}</p>
  </>
}

function FactorValue({ state }) {
  const points = state.bullish_points + state.bearish_points
  return <span className={scoreDirectionColor(state.outcome)}>
    {scoreDirection(state.outcome)}{points > 0 && ` · ${points} ${points === 1 ? 'pt' : 'pts'}`}
  </span>
}

function FactorChanges({ history }) {
  return <section className="rd-panel rd-factors" data-tone="market">
    <h5>Latest change by factor</h5>
    {history.map(factor => <div className="rd-factor" key={factor.factor_id}>
      <b>{factor.name}</b>
      <div>{factor.entry && <span>Entry · <FactorValue state={factor.entry} /></span>}
        <span>Latest · <FactorValue state={factor.latest} /></span>
      </div>
      <small>{factor.changed_at && factor.previous
        ? <>Previous · <FactorValue state={factor.previous} /> · Changed {reviewStamp(factor.changed_at)}</>
        : 'Unchanged since entry'} · {factor.consecutive_closes} consecutive {factor.consecutive_closes === 1 ? 'close' : 'closes'}</small>
    </div>)}
  </section>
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
        {alignment && <HoldSummary alignment={alignment} hold={hold} />}
        {change && <div className="rd-insight"><h5>Alignment since entry</h5><p>{change}</p></div>}
        {factors?.length > 0 && <FactorChanges history={factors} />}
        <FactGroup title="Changes the coach cited" items={citedItems(result?.change_facts, catalog.facts)} />
      </>,
    },
    zones.length > 0 && {
      id: 'zones', label: 'Zone comparison', view: ReviewZoneEvidence,
      props: { review, snapshot, zones, zoneId, onSelect: setZoneId, priceAction: labels.priceAction },
    },
    (result?.supporting_facts?.length > 0 || result?.conflicting_facts?.length > 0) && {
      id: 'support', label: 'Support & conflict', title: 'Supporting and conflicting evidence',
      content: <EvidenceSides supporting={citedItems(result.supporting_facts, catalog.facts)}
        conflicting={citedItems(result.conflicting_facts, catalog.facts)} side={snapshot.trade.direction} atEntry={labels?.atEntry} />,
    },
    (result?.watch_conditions?.length > 0 || result?.invalidation_conditions?.length > 0) && {
      id: 'watch', label: 'Watch & invalidation', title: 'What to watch and possible invalidation',
      content: <EvidenceSides watch={citedItems(result.watch_conditions, catalog.conditions)}
        invalidations={citedItems(result.invalidation_conditions, catalog.conditions)} />,
    },
    (price?.matches.length > 0 || result?.context_facts?.length > 0 || catalog.limitations?.length > 0) && {
      id: 'context', label: 'Market context & limits', title: 'Market context and limitations',
      content: <PriceContext snapshot={snapshot} matches={price?.matches} items={citedItems(result?.context_facts, catalog.facts)} />,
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
