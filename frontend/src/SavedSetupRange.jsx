import { useState } from 'react'
import { assessmentTimeline } from './assessmentTimeline.js'
import { AlignmentDistribution, FactorChanges, ScoreHistory } from './ReviewScoreHistory.jsx'
import { holdAlignmentText } from './tradeCoach.js'
import { chartStamp, chartTime } from './marketChartData.js'
import { netScoreDisplay } from './reviewScores.js'
import { rangeLabel, savedRangeCandles } from './setupRange.js'
import { scoreDirection, scoreNumber, signedScore } from './tradeScores.js'
import './SavedSetupRange.css'

const stamp = value => chartTime(value) === null ? 'Unavailable' : chartStamp(chartTime(value))
const usable = score => score?.complete && netScoreDisplay(score)

function RangeSummary({ score, side }) {
  const value = usable(score)
  const alignment = { supports: 'Supports your ', conflicts: 'Challenges your ' }[score?.relation]
  return <div className="sr-summary">
    <span>Custom avg. net</span>
    {value ? <>
      <strong data-bias={value.direction}>{signedScore(value.net)}</strong>
      <b data-bias={value.direction}>{scoreDirection(value.direction)}</b>
      {alignment && side && <span>{alignment}{side}</span>}
    </> : <b>Score unavailable</b>}
  </div>
}

function SavedPoints({ score, maximum }) {
  if (!usable(score)) return <div className="sr-note">The saved range has incomplete score data.</div>
  return <div className="sr-note">
    {[['Bull', score.bullish_points], ['Bear', score.bearish_points]].map(([name, points]) =>
      <div className={'sr-points sr-' + name.toLowerCase()} key={name}>
        <b>{name}</b>
        {Number.isFinite(points) && Number.isFinite(maximum) && maximum > 0 && points >= 0 && points <= maximum &&
          <span aria-hidden="true"><span style={{ width: points * 100 / maximum + '%' }} /></span>}
        <b>{scoreNumber(points)}</b>
      </div>)}
    {score.candle_count === 1 ? 'This range contains only the latest completed H4 candle.' :
      'Matching individual candle scores are unavailable for this assessment.'}
  </div>
}

function CandleScores({ rows, maximum }) {
  const last = rows.length - 1
  const [index, setIndex] = useState(last)
  const row = rows[index]
  const when = rangeLabel(row.open_time) + ' ET'
  function selectAt(event) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const next = Math.floor((event.clientX - left) / width * rows.length)
    setIndex(Math.max(0, Math.min(next, last)))
  }
  function move(event) {
    const next = { Home: 0, End: last, ArrowLeft: index - 1, ArrowDown: index - 1,
      ArrowUp: index + 1, ArrowRight: index + 1 }[event.key]
    if (!Number.isInteger(next)) return
    event.preventDefault()
    setIndex(Math.max(0, Math.min(next, last)))
  }
  return <div className="sr-chart">
    <div className="sr-chart-head">
      <b>Net by H4 candle</b>
      <div>
        <button type="button" aria-label="Previous candle" disabled={!index} onClick={() => setIndex(index - 1)}>‹</button>
        {index + 1} / {rows.length}
        <button type="button" aria-label="Next candle" disabled={index === last} onClick={() => setIndex(index + 1)}>›</button>
      </div>
    </div>
    <div className="sr-plot">
      <div aria-hidden="true"><span>+{maximum}</span><span>0</span><span>−{maximum}</span></div>
      <div className="sr-bars" role="slider" tabIndex={0} aria-label="Inspect an H4 candle"
        aria-valuemin={1} aria-valuemax={rows.length} aria-valuenow={index + 1}
        aria-valuetext={when + ', bull ' + scoreNumber(row.bullish_points) +
          ', bear ' + scoreNumber(row.bearish_points) + ', net ' + signedScore(row.net_score)}
        onPointerDown={selectAt} onPointerMove={selectAt} onKeyDown={move}>
        {rows.map((item, i) => <span key={item.open_time} aria-hidden="true" data-active={i === index}>
          <span data-bias={item.direction} style={{ height: netScoreDisplay(item, maximum).width + '%',
            [item.net_score < 0 ? 'top' : 'bottom']: '50%' }} />
        </span>)}
      </div>
    </div>
    <div className="sr-readout">
      <time dateTime={row.open_time} title={stamp(row.open_time) + ' – ' + stamp(row.close_time)}>Open · {when}</time>
      <span className="sr-bull">Bull {scoreNumber(row.bullish_points)}</span>
      <span className="sr-bear">Bear {scoreNumber(row.bearish_points)}</span>
      <b data-bias={row.direction}>Net {signedScore(row.net_score)}</b>
    </div>
  </div>
}

function Comparison({ windows, custom }) {
  return <section className="sr-comparison">
    <h5>Score comparison</h5>
    <table aria-label="Scores used for this assessment">
      <thead><tr>{['Window', 'Start · ET', 'H4', 'Bull', 'Bear', 'Net', 'Direction'].map(name =>
        <th key={name} scope="col">{name}</th>)}</tr></thead>
      <tbody>{windows.map(([name, score]) => {
        const value = usable(score)
        return <tr key={name} data-custom={score && score === custom}>
          <th scope="row">{name}</th>
          <td>{chartTime(score?.start) !== null ?
            <time dateTime={score.start} title={stamp(score.start)}>{rangeLabel(score.start)}</time> : 'Unavailable'}</td>
          <td>{score?.candle_count ?? '—'}</td>
          <td className="sr-bull">{value ? scoreNumber(score.bullish_points) : '—'}</td>
          <td className="sr-bear">{value ? scoreNumber(score.bearish_points) : '—'}</td>
          <td data-bias={value?.direction}>{value ? signedScore(value.net) : '—'}</td>
          <td data-bias={value?.direction}>{value ? scoreDirection(value.direction) : 'Unavailable'}</td>
        </tr>
      })}</tbody>
    </table>
    <small>The AI received these overlapping averages through the same H4 close. Each completed candle has equal weight within its window.</small>
  </section>
}

function SetupHistory({ context, snapshot, history }) {
  const side = snapshot.entry.direction
  const { alignment, custom_alignment: custom, factor_history: factors } = context.history
  const scope = context.full ? 'Full setup' : 'Captured session'
  const groups = [[custom ? scope : scope + ' · Custom range', alignment]]
  if (custom && custom.total === context.custom?.candle_count) groups.push(['Custom range', custom])
  return <section className="review-detail sr-history">
    <h5>Alignment with the proposed {side}</h5>
    <div className="sr-alignment">
      {groups.map(([name, group]) => {
        const text = holdAlignmentText(group, side, true)
        return <section key={name}>
          <b>{name} · {group.total} H4</b>
          <small>Average net {text.averageNet} · {group.total === 1 ? 'Latest net' : 'Last two nets'} {text.recentNets}</small>
          <AlignmentDistribution hold={group} alignment={text} />
        </section>
      })}
    </div>
    <ScoreHistory history={history} facts={snapshot.catalog?.facts} rules={snapshot.rule_evaluation?.rule_set} />
    {factors?.length > 0 && <FactorChanges history={factors} setup />}
  </section>
}

export default function SavedSetupRange({ review, snapshot, windows, onOpen, assessment }) {
  const context = review.score_context
  const { custom } = context
  const count = custom?.candle_count
  const maximum = snapshot.rule_evaluation?.rule_set?.max_points
  const rows = savedRangeCandles(snapshot, context)
  const showBars = rows.length > 1 && rows.every(row => netScoreDisplay(row, maximum)?.width != null)
  const timeline = review.status === 'completed' ? assessmentTimeline(review, snapshot, assessment) : null
  const customWindow = timeline?.rows.find(row => row.id === 'custom')
  return <div className="review-overview sr-review">
    <div className="sr-heading">
      <h4 className="review-title">Saved range</h4>
      {count > 0 && <span>{count} H4 {count === 1 ? 'candle' : 'candles'}</span>}
      {customWindow && <button type="button" onClick={() => onOpen('timeline', customWindow.id)}>View on chart <span aria-hidden="true">→</span></button>}
    </div>
    <div className="sr-dates">
      <time dateTime={custom?.start}>{stamp(custom?.start)}</time> → <time dateTime={custom?.end}>{stamp(custom?.end)}</time>
    </div>
    <div className="sr-card">
      <RangeSummary score={custom} side={snapshot.entry.direction} />
      {showBars ? <CandleScores rows={rows} maximum={maximum} /> : <SavedPoints score={custom} maximum={maximum} />}
    </div>
    {context.source === 'reconstructed' && <small>Earlier scores were reconstructed for this assessment.</small>}
    <Comparison windows={windows} custom={custom} />
    {assessment === 'strategy' && review.result.score_comparison && <div className="review-note">
      <h5>AI interpretation</h5><p>{review.result.score_comparison}</p>
    </div>}
    {timeline?.setupHistory && <SetupHistory context={context} snapshot={snapshot} history={timeline.setupHistory} />}
  </div>
}
