import { EvidenceDisclosure, EvidenceFields } from './CoachEvidence.jsx'
import { holdDistribution, reviewStamp } from './reviewDetails.js'
import { historyFactors } from './reviewScoreHistory.js'
import { factorBadge } from './reviewFactorData.js'
import TradeCandleScoreTable from './TradeCandleScoreTable.jsx'
import { scoreDirection, scoreDirectionColor, signedScore } from './tradeScores.js'
import './ReviewScoreHistory.css'

export function AlignmentDistribution({ hold, alignment }) {
  const parts = holdDistribution(hold)
  return <>
    {parts.length > 0 ? <section className="rd-distribution" aria-label="H4 closes by direction alignment">
      <div aria-hidden="true">{parts.map(p =>
        <span key={p.key} data-tone={p.tone} style={{ width: p.percent + '%' }} />)}</div>
      {parts.map(p => <span key={p.key} data-tone={p.tone}>{p.label} · {p.count}</span>)}
    </section> : <p className="rd-help">{alignment.coverage}</p>}
    <p className="rd-help">{alignment.headline}{alignment.previous && ' · ' + alignment.previous}</p>
  </>
}

function CandleFactors({ row, facts, rules }) {
  const factors = historyFactors(row, facts)
  return <div className="rh-factors">
    <small>{row.candle_id} · {reviewStamp(row.open_time)} – {reviewStamp(row.close_time)}</small>
    {factors.map(factor => {
      const { factor_id: id, name, reason, evidence, ema_sma_distance, rsi_signal, momentum_change } = factor
      const label = name ?? rules?.factors?.find(rule => rule.id === id)?.name ?? id.replaceAll('_', ' ')
      const summary = <span className="rh-factor">
        <b>{label}</b><span className={scoreDirectionColor(factor.outcome)}>{factorBadge(factor)}</span>
      </span>
      if (!evidence) return <div key={id}>{summary}</div>
      return <EvidenceDisclosure key={id} summary={summary}>
        {reason && <p>{reason}</p>}
        {(ema_sma_distance || rsi_signal || momentum_change) &&
          <EvidenceFields value={ema_sma_distance ?? rsi_signal ?? momentum_change} />}
        <EvidenceFields value={evidence} />
      </EvidenceDisclosure>
    })}
    {factors.some(f => !f.evidence) && <small>Only factors with saved indicator readings can be expanded.</small>}
  </div>
}

export function ScoreHistory({ history, facts, rules, inline = false }) {
  if (!history) return null
  const { recent, blocks, earlierCount } = history
  const groups = blocks.map(block => holdDistribution({ total: block.count, counts: block.counts }))
  const showCounts = groups.every(parts => parts.length)
  const summary = 'Score history · ' + recent.length + ' individual' + (earlierCount ? ' · ' + earlierCount + ' summarized' : '')
  const tables = <>
    {blocks.length > 0 && <div className="trade-score-table" tabIndex={0} role="region" aria-label="Earlier H4 score summaries">
      <table>
        <caption>Earlier groups · New York time</caption>
        <thead><tr>
          <th scope="col">First to last close</th><th scope="col">H4 closes</th>
          <th scope="col">Average net</th><th scope="col">First → last net</th>
          {showCounts && <th scope="col">Alignment</th>}
        </tr></thead>
        <tbody>{blocks.map((block, index) => <tr key={block.first_close}>
          <th scope="row">{reviewStamp(block.first_close)}{block.count > 1 && <small>{reviewStamp(block.last_close)}</small>}</th>
          <td>{block.count}</td><td>{signedScore(block.average_net)}</td>
          <td>{signedScore(block.first_net)} → {signedScore(block.last_net)}</td>
          {showCounts && <td><div className="rd-block-counts">{groups[index].map(part =>
            <span key={part.key} data-tone={part.tone}>{part.label} {part.count}</span>)}</div></td>}
        </tr>)}</tbody>
      </table>
    </div>}
    <TradeCandleScoreTable label="Individual H4 scores in this review" candles={recent}
      renderDetails={row => <CandleFactors row={row} facts={facts} rules={rules} />}
      caption="Select an H4 close for factor points. Up to the latest six also include indicator readings." />
  </>
  return inline ? tables : <EvidenceDisclosure summary={summary}>{tables}</EvidenceDisclosure>
}

function FactorValue({ state }) {
  const points = state.bullish_points + state.bearish_points
  return <span className={scoreDirectionColor(state.outcome)}>
    {scoreDirection(state.outcome)}{points > 0 && ` · ${points} ${points === 1 ? 'pt' : 'pts'}`}
  </span>
}

export function FactorChanges({ history, setup = false }) {
  const since = setup ? 'since the first close' : 'since entry'
  return <section className="rd-panel rd-factors" data-tone="market">
    <h5>Latest change by factor{setup && ' · From the first captured score'}</h5>
    {history.map(factor => <div className="rd-factor" key={factor.factor_id}>
      <b>{factor.name}</b>
      <div>{setup && factor.first && <span>First · <FactorValue state={factor.first} /></span>}
        {factor.entry && <span>Entry · <FactorValue state={factor.entry} /></span>}
        <span>Latest · <FactorValue state={factor.latest} /></span>
      </div>
      <small>{factor.changed_at && factor.previous
        ? <>Previous · <FactorValue state={factor.previous} /> · Changed {reviewStamp(factor.changed_at)}</>
        : 'Unchanged ' + since} · {factor.consecutive_closes} consecutive {factor.consecutive_closes === 1 ? 'close' : 'closes'}
        {factor.change_count > 0 && ' · ' + factor.change_count + (factor.change_count === 1 ? ' change' : ' changes') + ' ' + since}</small>
    </div>)}
  </section>
}
