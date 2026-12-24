import { chartStamp, chartTime } from './marketChartData.js'
import { savedMarketContext } from './reviewMarketContext.js'

const stamp = value => chartStamp(chartTime(value))
const price = value => value.toFixed(5)
const direction = value => ({ rising: 'Rising', falling: 'Falling', mixed: 'Mixed' }[value] ?? 'Insufficient history')

function Closes({ label, group }) {
  return <div>
    <dt>{label} · {direction(group.direction)}</dt>
    <dd>{group.periods.length ? group.periods.map(p => price(p.close)).join(' → ') : 'No complete period'}</dd>
    {group.periods.length > 0 && <dd className="coach-context-note">Through {stamp(group.periods.at(-1).end)}</dd>}
  </div>
}

function TechnicalContext({ context }) {
  const { structure, volatility, daily, weekly, through, marketRead } = context
  const swing = pair => pair.length === 2 ? pair.map(item => price(item.price)).join(' → ') : 'Awaiting a pair'
  return <details className="coach-challenge">
    <summary>Structure, volatility &amp; timeframes</summary>
    <p>{marketRead}</p>
    <dl className="coach-market-readings">
      <div>
        <dt>H4 swings · {direction(structure.direction)}</dt>
        <dd>Highs · {swing(structure.highs)}</dd>
        <dd>Lows · {swing(structure.lows)}</dd>
      </div>
      <div>
        <dt>H4 volatility · ATR14</dt>
        {volatility ? <>
          <dd>{volatility.atr_pips.toFixed(1)} pips{Number.isFinite(volatility.ratio) && ' · ' + volatility.ratio.toFixed(2) + '× prior mean'}</dd>
          <dd>Prior 20 ATRs · {Number.isFinite(volatility.prior_mean_pips) ? volatility.prior_mean_pips.toFixed(1) + ' pips' : 'Insufficient history'}</dd>
        </> : <dd>Insufficient history</dd>}
      </div>
      <Closes label="Daily closes" group={daily} />
      <Closes label="Weekly closes" group={weekly} />
    </dl>
    <p className="coach-context-note">Through {stamp(through)} · Each swing needs two closed candles on each side
      within the last {structure.bars} H4 candles. Daily and weekly direction use three consecutive complete closes.</p>
  </details>
}

function NewsContext({ news, newsRead, entryAt }) {
  const reports = news?.reports ?? []
  const gaps = Object.entries(news?.coverage ?? {}).filter(([, status]) => status !== 'current').map(([name]) => name)
  return <details className="coach-challenge">
    <summary>Official releases <span>· {reports.length || 'No saved figures'}</span></summary>
    {newsRead && <p>{newsRead.explanation}</p>}
    {!reports.length && <p>No verified figures were available at this cutoff. Scheduled events are shown separately.</p>}
    {reports.map(report => <div key={report.id} className="coach-report">
      <a href={report.url} target="_blank" rel="noopener noreferrer">{report.currency} · {report.title} ↗</a>
      {newsRead?.fact_ids.includes(report.id) && <b> · Cited by AI</b>}
      <p>{report.result}</p>
      {report.at ? <small>Published {stamp(report.at)}{entryAt && chartTime(report.at) > chartTime(entryAt) && ' · After entry'}</small>
        : <small>BLS data series · May include revisions. Original release time unavailable.</small>}
      <small>Recorded {stamp(report.observed_at)}</small>
    </div>)}
    {news && <p className="coach-context-note">Latest available figures per source over {news.days} days.
      Source links can show later revisions.
      {gaps.length > 0 && ' Limited coverage for ' + gaps.join(', ') + '.'}</p>}
  </details>
}

export default function ReviewMarketContext({ review, snapshot }) {
  const context = savedMarketContext(review, snapshot)
  if (!context) return null
  return <>
    <TechnicalContext context={context} />
    <NewsContext news={context.news} newsRead={context.newsRead} entryAt={snapshot.trade?.entry_at} />
  </>
}
