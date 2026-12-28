import { chartTime } from './marketChartData.js'
import { assessmentTimeline } from './assessmentTimeline.js'
import { displayFact, marketAssessmentName, reviewStamp } from './reviewDetails.js'
import { EvidenceDisclosure, FactDetails } from './CoachEvidence.jsx'
import { RangeCheck, StructureBreaks, StructureRules, SwingPairs } from './ReviewStructure.jsx'

function Direction({ value }) {
  const tone = { rising: 'positive', falling: 'negative', mixed: 'caution' }[value]
  return <span className="rd-pill" data-tone={tone ?? 'muted'}>
    {{ rising: 'Rising', falling: 'Falling', mixed: 'Mixed' }[value] ?? 'Insufficient history'}
  </span>
}

function Closes({ label, group }) {
  const rows = group.periods
  const values = rows.map(item => item.close)
  const low = Math.min(...values)
  const range = Math.max(...values) - low
  const points = rows.length === 3 ? values.map((value, i) => [4 + i * 46, range ? 25 - (value - low) * 20 / range : 15]) : []
  return <section className="rd-metric">
    <h5>{label} <Direction value={group.direction} /></h5>
    {rows.length === 3 && <svg className="rd-spark" aria-hidden="true" viewBox="0 0 100 30">
      <path d="M4 25 H96 M4 5 H96" stroke="var(--border)" strokeWidth="0.7" />
      <polyline points={points.map(p => p.join(',')).join(' ')} stroke="currentColor" fill="none" strokeWidth="1.6" />
      {points.map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.4" fill="currentColor" />)}
    </svg>}
    <div className="rd-prices">{values.length ? values.map(price => price.toFixed(5)).join(' → ') : 'No complete period'}</div>
    {rows.length > 0 && <small>Through {reviewStamp(rows.at(-1).end)}</small>}
  </section>
}

function Volatility({ data }) {
  const { atr_pips: atr, prior_mean_pips: mean, ratio } = data ?? {}
  const scale = Math.max(atr ?? 0, mean ?? 0)
  return <section className="rd-metric">
    <h5>H4 volatility {Number.isFinite(ratio) && <span className="rd-pill">{ratio.toFixed(2)}× prior mean</span>}</h5>
    {[['ATR14', atr], ['Prior 20 ATRs', mean]].map(([label, value]) => <div className="rd-bar" key={label}>
      <span>{label}</span>
      <b>{Number.isFinite(value) ? value.toFixed(1) + ' pips' : 'Insufficient history'}</b>
      {Number.isFinite(value) && <span aria-hidden="true"><span style={{ width: (scale > 0 ? value / scale * 100 : 0) + '%' }} /></span>}
    </div>)}
  </section>
}

export function TechnicalContext({ context, review, snapshot, onOpen, topic, assessment }) {
  const { structure, volatility, daily, weekly, through, marketRead } = context
  const refined = context.version === 'review_context_v2'
  if (topic === 'higher') return <>
    <div className="rd-grid">
      <Closes label="Daily closes" group={daily} />
      <Closes label="Weekly closes" group={weekly} />
    </div>
    <p className="rd-help">Direction uses three consecutive completed closes on each timeframe. The current day and week only count once closed.</p>
  </>
  if (topic === 'volatility') return <>
    <div className="rd-grid">
      <Volatility data={volatility} />
      {refined && <RangeCheck check={structure.range_check} />}
    </div>
    <p className="rd-help">Through {reviewStamp(through)} · Volatility describes the size of price movements. It adds no directional points.</p>
  </>
  const canShow = review.status === 'completed' && assessmentTimeline(review, snapshot, assessment)?.rows.some(row => row.id === 'structure')
  const pairs = [['Highs', structure.highs], ['Lows', structure.lows]]
  return <>
    {assessment === 'market' && <div className="rd-insight"><h5>{marketAssessmentName}</h5><p>{marketRead}</p></div>}
    <div className="rd-grid">
      <section className="rd-metric">
        <h5>H4 swings <Direction value={structure.direction} /></h5>
        {refined ? <SwingPairs structure={structure} /> : pairs.map(([label, pair]) => <div className="rd-swing" key={label}>
          <span>{label}</span><b>{pair.length === 2 ? pair.map(i => i.price.toFixed(5)).join(' → ') : 'Awaiting a pair'}</b>
        </div>)}
        {canShow && <button type="button" onClick={() => onOpen('timeline', 'structure')}>View H4 window <span aria-hidden="true">→</span></button>}
      </section>
      {refined && <StructureBreaks structure={structure} />}
    </div>
    <p className="rd-help">Through {reviewStamp(through)} · Each swing needs two closed candles on each side
      within the last {structure.bars} H4 candles.</p>
    {pairs.some(([, pair]) => pair.length) && <EvidenceDisclosure summary="Swing confirmation times">
      <ul className="rd-lines">{pairs.flatMap(([label, pair]) => pair.map(item =>
        <li key={label + item.candle_close}><b>{label === 'Highs' ? 'High' : 'Low'} · {item.price.toFixed(5)}</b>
          <small>Closed {reviewStamp(item.candle_close)} · Confirmed {reviewStamp(item.confirmed_at)}</small></li>))}</ul>
    </EvidenceDisclosure>}
    {refined && <StructureRules structure={structure} />}
  </>
}

export function NewsContext({ news, newsRead, entryAt }) {
  const reports = news?.reports ?? []
  const gaps = Object.entries(news?.coverage ?? {}).filter(([, status]) => status !== 'current').map(([name]) => name)
  return <>
    {newsRead && <div className="rd-insight"><h5>AI interpretation</h5><p>{newsRead.explanation}</p></div>}
    {!reports.length && <p className="rd-empty">No verified figures were available at this cutoff. Scheduled events are shown separately.</p>}
    {reports.length > 0 && <div className="rd-grid">{reports.map(report =>
      <section key={report.id} className="rd-metric rd-release">
        <h5>{report.currency}
          {newsRead?.fact_ids.includes(report.id) && <span className="rd-pill">Cited by AI</span>}
        </h5>
        <a href={report.url} target="_blank" rel="noopener noreferrer">{report.title} ↗</a>
        <p>{report.result}</p>
        {report.at ? <small>Published {reviewStamp(report.at)}{entryAt && chartTime(report.at) > chartTime(entryAt) && ' · After entry'}</small>
          : <small>BLS data series · May include revisions. Original release time unavailable.</small>}
        <small>Recorded {reviewStamp(report.observed_at)}</small>
      </section>)}</div>}
    {news && <p className="rd-help">Latest available figures per source over {news.days} days. Source links can show later revisions.
      {gaps.length > 0 && ' Limited coverage for ' + gaps.join(', ') + '.'}</p>}
  </>
}

// Only expand the fact already verified for this assessment. A text-only
// citation in an earlier review has no saved fields to inspect.
export function CitedFact({ fact }) {
  const { id, text, evidence } = fact
  const detailed = evidence && typeof evidence === 'object' && !Array.isArray(evidence) && Object.keys(evidence).length > 0
  return <div className="review-cited-fact">
    <span className="rd-id">{id}</span> {displayFact(text)}
    {detailed && <EvidenceDisclosure summary={'Saved evidence · ' + id}>
      <FactDetails evidence={evidence} />
    </EvidenceDisclosure>}
  </div>
}

export function CitedFacts({ facts }) {
  return <ul className="rd-lines">{facts.map(fact =>
    <li key={fact.id}><CitedFact fact={fact} /></li>
  )}</ul>
}

function Observation({ item, label, tone }) {
  return <section className="rd-panel" data-tone={tone}>
    <h5>{label}</h5>
    <p>{item.explanation}</p>
    <EvidenceDisclosure summary={'Cited facts (' + item.cited.length + ')'}>
      <CitedFacts facts={item.cited} />
    </EvidenceDisclosure>
  </section>
}

export function Counterargument({ evidence }) {
  const { counterargument, blindSpots, check } = evidence
  return <>
    <Observation label="Counterargument" item={counterargument} tone="market" />
    <div className="rd-grid">{blindSpots.map((item, i) => <Observation key={i} item={item} tone="caution"
      label={blindSpots.length === 1 ? 'Blind spot' : 'Blind spot ' + (i + 1)} />)}</div>
    {check && <div className="rd-insight">
      <h5>{check.kind === 'invalidation' ? 'Possible invalidation' : 'What to monitor'}</h5>
      <p>{displayFact(check.text)}</p>
    </div>}
  </>
}
