import { EvidenceDisclosure, EvidenceFields } from './CoachEvidence.jsx'
import { ScoreHistory } from './ReviewScoreHistory.jsx'
import { WeightEvidence, OverrideEvidence } from './ReviewWeightEvidence.jsx'
import { capturedHistory, windowNames } from './reviewCalculations.js'
import { reviewStamp } from './reviewDetails.js'
import { scoreDirection, scoreNumber, signedScore } from './tradeScores.js'

function ScoreWindows({ windows, priorSession }) {
  return <>
    <p className="rd-help">These averages overlap. Each completed H4 close has equal weight within its window.
      {windows.source && ' Source · ' + windows.source.replaceAll('_', ' ')}</p>
    <div className="trade-score-table" tabIndex={0} role="region" aria-label="Saved setup score windows">
      <table>
        <caption>Saved setup scores · New York time</caption>
        <thead><tr>{['Window', 'H4', 'Bull', 'Bear', 'Net', 'Direction', 'Relation'].map(title =>
          <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{Object.entries(windowNames).map(([key, name]) => {
          const score = windows[key]
          if (!score) return null
          const ready = score.complete && score.direction !== 'insufficient_data'
          return <tr key={key}>
            <th scope="row">{key === 'session' && priorSession ? 'Prior session' : name}
              <small>{reviewStamp(score.start)} – {reviewStamp(score.end)}</small>
            </th>
            <td>{score.candle_count ?? '—'}</td>
            <td className="trade-positive">{ready ? scoreNumber(score.bullish_points) : '—'}</td>
            <td className="trade-negative">{ready ? scoreNumber(score.bearish_points) : '—'}</td>
            <td>{ready ? signedScore(score.net_score) : '—'}</td>
            <td>{ready ? scoreDirection(score.direction) : 'Unavailable'}</td>
            <td>{score.relation ?? '—'}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
  </>
}

function CapturedScores({ data, snapshot }) {
  const { score_windows: windows, readout } = data
  const source = readout ?? windows.history
  const history = capturedHistory(data, snapshot)
  const groups = readout ? [['Trade alignment', readout.hold_alignment]] : [
    [windows.full ? 'Full setup alignment' : 'Session alignment', source.alignment],
    ['Custom range alignment', source.custom_alignment],
  ]
  return <>
    {groups.map(([label, group]) => group && <EvidenceDisclosure key={label} summary={label}>
      <EvidenceFields value={group} />
    </EvidenceDisclosure>)}
    {source.factor_history?.length > 0 && <EvidenceDisclosure summary="Changes by factor">
      <EvidenceFields value={source.factor_history} />
    </EvidenceDisclosure>}
    {history ? <>
      <p className="rd-help">{history.recent.length} individual H4 scores
        {history.earlierCount > 0 && ' · ' + history.earlierCount + ' earlier closes in ' + history.blocks.length +
          (history.blocks.length === 1 ? ' summary' : ' summaries')}. The history adds no separate points.</p>
      <ScoreHistory history={history} facts={data.facts} rules={data.strategy ?? data.rule_set} inline />
    </> : <p className="rd-help">{readout?.hold_closes === 0 ? 'No H4 candle had closed since entry.'
      : 'The saved history could not be matched to the completed candles at this cutoff.'}</p>}
  </>
}

export default function ReviewCalculation({ calc, detail, data, snapshot }) {
  if (calc === 'weighting') return <WeightEvidence weighting={detail} />
  if (calc === 'checks') return <OverrideEvidence weighting={detail} snapshot={snapshot} />
  if (calc === 'windows') return <ScoreWindows windows={detail} priorSession={data.prior_session_context} />
  if (calc === 'history') return <CapturedScores data={data} snapshot={snapshot} />
  if (calc === 'ruleset') {
    const { rules, factors, ...definition } = detail
    return <>
      <EvidenceFields value={definition} />
      {factors.map(factor => <EvidenceDisclosure key={factor.id} summary={factor.name ?? factor.id}>
        <EvidenceFields value={factor} />
      </EvidenceDisclosure>)}
      {rules && <EvidenceDisclosure summary="Saved rule text"><p>{rules}</p></EvidenceDisclosure>}
    </>
  }
  return <EvidenceFields value={detail} />
}
