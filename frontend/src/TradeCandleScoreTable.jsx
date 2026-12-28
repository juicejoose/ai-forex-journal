import { useState } from 'react'
import { chartStamp, chartTime } from './marketChartData.js'
import { netScoreChange, scoreDirection, scoreDirectionColor, scoreNumber, signedScore } from './tradeScores.js'

export function BullBearCells({ score, available }) {
  const bull = available ? score.bullish_points : null
  const bear = available ? score.bearish_points : null
  return <>
    <td className={Number.isFinite(bull) && bull > 0 ? 'trade-positive' : undefined}>{scoreNumber(bull)}</td>
    <td className={Number.isFinite(bear) && bear > 0 ? 'trade-negative' : undefined}>{scoreNumber(bear)}</td>
  </>
}

function PointCells({ score }) {
  const available = score.direction !== 'insufficient_data'
  const net = available ? score.net_score : null
  const directionColor = scoreDirectionColor(score.direction)
  return <>
    <BullBearCells score={score} available={available} />
    <td className={Number.isFinite(net) && net !== 0 ? directionColor : undefined}>{signedScore(net)}</td>
    <td className={directionColor}>{scoreDirection(score.direction)}</td>
  </>
}

function NetChangeCell({ score, previous }) {
  const change = netScoreChange(score, previous)
  const tone = change > 0 ? 'trade-positive' : change < 0 ? 'trade-negative' : undefined
  return <td className={tone}>{signedScore(change)}</td>
}

function ScoreRow({ row, previous, change, renderDetails }) {
  const [open, setOpen] = useState(false)
  const stamp = chartStamp(chartTime(row.close_time))
  return <>
    <tr>
      <th scope="row">{renderDetails && row.factors?.length > 0
        ? <button type="button" className="rh-close" aria-expanded={open} aria-label={'Factors for ' + stamp}
            onClick={() => setOpen(!open)}><span aria-hidden="true">{open ? '▾' : '▸'}</span>{stamp}</button>
        : stamp}</th>
      <PointCells score={row} />
      {change && <NetChangeCell score={row} previous={previous} />}
    </tr>
    {open && renderDetails && <tr><td colSpan={change ? 6 : 5}>{renderDetails(row)}</td></tr>}
  </>
}

export default function TradeCandleScoreTable({ label, caption, candles, average, averageLabel = 'Session average', entryScore, renderDetails }) {
  const baseline = entryScore?.covers_latest_scheduled_close ? entryScore.candle : null
  return <div className={'trade-score-table' + (renderDetails ? ' rh-scores' : '')} tabIndex={0} role="region" aria-label={label}>
    <table>
      <caption>{caption}</caption>
      <thead><tr>
        <th scope="col">H4 close · New York</th><th scope="col" className="trade-positive">Bull</th><th scope="col" className="trade-negative">Bear</th><th scope="col">Net</th><th scope="col">Direction</th>
        {entryScore && <th scope="col">Net change</th>}
      </tr></thead>
      <tbody>{candles.map((row, index) => <ScoreRow key={row.open_time} row={row} renderDetails={renderDetails}
        change={entryScore} previous={index === 0 ? baseline : candles[index - 1]} />)}</tbody>
      {average && <tfoot><tr><th scope="row">{averageLabel}</th><PointCells score={average} /></tr></tfoot>}
    </table>
  </div>
}
