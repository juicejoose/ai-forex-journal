import { useEffect, useState } from 'react'
import { API } from './api.js'
import { overallLabels } from './assessmentInputs.js'
import { signedPips } from './assessmentOutcome.js'
import { reviewStamp } from './reviewDetails.js'
import { samples, validReport, breakdown, horizons, pairNames } from './performance.js'
import PerformanceReviews from './PerformanceReviews.jsx'
import PerformanceFactors from './PerformanceFactors.jsx'
import PerformanceWeights from './PerformanceWeights.jsx'
import SplitBar from './PerformanceBar.jsx'
import './PerformancePage.css'

const percent = rate => rate == null ? '—' : (rate * 100).toFixed(1) + '%'
const tone = n => n > 0 ? 'up' : n < 0 ? 'down' : ''
const dateLabel = value => new Date(value + 'T12:00:00Z').toLocaleDateString('en-US', {
  timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric',
})

function Switch({ label, options, value, set }) {
  return <div role="group" aria-label={label} className="pf-switch">
    {options.map(([key, name]) => <button type="button" key={key} aria-pressed={value === key}
      onClick={() => set(key)}>{name}</button>)}
  </div>
}

function Metrics({ view, horizon }) {
  const { totals: stats, items, counts } = view
  return <div className="pf-metrics" aria-live="polite">
    <div><span>After {horizon} candles</span><strong>{stats.n} <small>of {items.length} complete</small></strong>
      <small>{counts.pending} pending · {counts.gap + counts.unavailable} missing{counts.outside ? ' · ' + counts.outside + ' after exit' : ''}{counts.revised ? ' · ' + counts.revised + ' corrected' : ''}</small></div>
    <div><span>Favorable moves</span><strong>{percent(stats.rate)}</strong>
      <small>{stats.favorable} favorable · {stats.flat} flat · {stats.adverse} adverse</small></div>
    <div><span>Average move</span><strong data-tone={tone(stats.mean)}>{signedPips(stats.mean)} <small>pips</small></strong>
      <small>Positive favors your direction</small></div>
    <div><span>Average extremes</span><strong><b data-tone="up">{signedPips(stats.high)}</b>
      <small> / </small><b data-tone="down">{signedPips(stats.low)}</b></strong>
      <small>Favorable / adverse · pips</small></div>
  </div>
}

function Verdicts({ view, baseline, setBaseline, weighted }) {
  return <section className="pf-card">
    <div className="pf-line"><h3>Outcomes by verdict</h3>
      {weighted && <Switch label="Group outcomes by verdict" options={[[false,'Official'], [true,'Baseline']]}
        value={baseline} set={setBaseline} />}</div>
    <div className="pf-grid pf-verdicts" role="table" aria-label="Market movement by verdict">
      <div role="row" className="pf-head"><span role="columnheader">Verdict</span><span role="columnheader">Count</span>
        <span role="columnheader">Favorable</span><span role="columnheader">Avg pips</span></div>
      {view.verdicts.filter(stat => weighted || !stat.key.startsWith('strongly') && stat.key !== 'neutral').map(stat =>
        <div role="row" key={stat.key} className={stat.n ? '' : 'pf-none'}>
          <span role="rowheader">{overallLabels[stat.key]}</span><span role="cell">{stat.n}</span>
          <span role="cell" className="pf-split"><SplitBar stats={stat} />{percent(stat.rate)}</span>
          <b role="cell" data-tone={tone(stat.mean)}>{signedPips(stat.mean)}</b>
        </div>)}
    </div>
    <div className="pf-key"><span>Favorable</span><span>Flat</span><span>Adverse</span></div>
  </section>
}

function Horizons({ views, horizon, set }) {
  return <section className="pf-card pf-times">
    <h3>Time after cutoff</h3>
    <p>Choose a checkpoint for the dashboard.</p>
    {horizons.map((n, i) => {
      const stats = views[i].totals
      return <button key={n} type="button" aria-pressed={horizon === n} onClick={() => set(n)}>
        <span><b>{n} candles</b><small>{stats.n} completed</small></span>
        <span><b>{percent(stats.rate)}</b><small>favorable</small></span>
        <span><b data-tone={tone(stats.mean)}>{signedPips(stats.mean)}</b><small>avg pips</small></span>
      </button>
    })}
    <small>Only full H4 candles starting at or after cutoff count. Later checkpoints may have fewer results.</small>
  </section>
}

function Comparison({ view }) {
  return <section className="pf-card pf-comparison">
    <div className="pf-line"><h3>Python vs. AI</h3><span>{view.paired} paired {view.paired === 1 ? 'review' : 'reviews'}</span></div>
    {view.paired ? <>
      <p>Both start from the same supported or strongly supported baseline. Python sets the official verdict. AI can suggest a one-level downgrade.</p>
      <div className="pf-pairs">{view.comparisons.map(stat =>
        <div key={stat.key}><b>{pairNames[stat.key]}</b>
          <strong>{stat.n} <small>{stat.n === 1 ? 'review' : 'reviews'}</small></strong>
          <SplitBar stats={stat} />
          <small>{stat.n ? percent(stat.rate) + ' favorable · ' + signedPips(stat.mean) + ' avg pips' : 'No observations'}</small>
        </div>)}</div>
    </> : <p>No completed outcomes here have both an eligible positive baseline and a saved AI second opinion. Other verdicts are excluded from this comparison.</p>}
  </section>
}

function Method({ report, factors, weights }) {
  const { skipped } = report
  return <details className="pf-card pf-method">
    <summary>How results are counted</summary>
    <p>Dates use the saved evidence cutoff in New York. Forward reviews were completed by the first measured candle’s open. Retrospective reviews include historical setups, edited setup versions, corrected trade entries, reviews at or after exit and later assessments.</p>
    <p>The first-review option takes the earliest eligible assessment for each setup family or trade in the selected group, before checking results. Every review can include overlapping windows. Individual outcomes can also overlap across different trades.</p>
    <p>Each checkpoint measures the change from the saved quote midpoint or last H4 close. That reference can predate the cutoff. Positive pips favor the proposed side, including on a contradicted setup. A flat close counts in the denominator. Missing and pending outcomes do not.</p>
    {factors && <>
      <p>Each factor uses the last completed H4 reading saved with that assessment. Aligned supports the proposed direction, opposed conflicts with it, and neutral means a recorded zero. A zero net can include offsetting points. For a short, bearish signals align and a price drop is favorable.</p>
      <p>Each review counts once per available factor, including half-point and two-point readings. The same review can appear in several rows. Subrows split observations by point magnitude, momentum pace or zone pattern. The strategy version filter applies after first-review selection.</p>
      <p>Market structure uses the saved swing direction. Daily and weekly directions and the strongest latest zone match come from the saved assessment weights. Tied opposing matches and checked zones with no match are neutral. Missing signals are excluded. These comparisons describe associations and do not isolate any single factor’s effect.</p>
    </>}
    {weights && <>
      <p>The weighting tables use saved points before overrides, relative to the proposed side. Each strategy window contributes once. Structure includes persistence. The other inputs combine structure, zone reactions and higher timeframes. A positive net favors the side, but support starts at +25 and strong support at +60.</p>
      <p>Full coverage requires every allocated component to have a reading. Otherwise the tables add only observed points. Missing components earn no extra weight elsewhere. A missing group is excluded from its row. The strategy version filter applies after first-review selection.</p>
      <p>The override comparison starts with reviews whose saved baseline clears the chosen threshold and whose Python rule check was recorded. Python may lower a label by one step or cap it at Mixed evidence. Multiple triggers use the strongest rule once. A recorded AI opinion can suggest one step down from the same baseline. Changing the threshold here only filters the report.</p>
      <p>Outcomes use the same price path before and after a downgrade. The sets of reviews that still qualify can differ. Comparing those sets does not establish what a change in weights or rules would earn.</p>
    </>}
    <p>Average extremes use the largest favorable and adverse moves through each checkpoint. The dashboard measures market movement. It does not estimate trading profit or the probability of winning. Python and AI can both favor a downgrade while choosing different final labels.</p>
    {report.source === 'trade' && <p>While open only requires a checkpoint closing by the exact exit time and a matching entry. The reference price can predate the entry.</p>}
    <p>Excluded · {skipped.no_verdict} without an overall verdict · {skipped.insufficient} with insufficient evidence · {skipped.invalid} unverified records, including any with unreadable dates.</p>
  </details>
}

function Dashboard({ report, tab, horizon, setHorizon }) {
  const factors = tab === 'factors'
  const weights = tab === 'weights'
  const trade = report.source === 'trade'
  const methods = new Set(report.rows.map(row => row.method))
  const [method, setMethod] = useState('weighted')
  const [side, setSide] = useState('both')
  const [every, setEvery] = useState(false)
  const [cohort, setCohort] = useState(null)
  const [version, setVersion] = useState('all')
  const [expanded, setExpanded] = useState({})
  const [baseline, setBaseline] = useState(false)
  const [heldOnly, setHeldOnly] = useState(false)
  const selectedMethod = weights ? 'weighted' : methods.has(method) ? method : report.rows[0]?.method
  const weighted = selectedMethod === 'weighted'
  const versions = [...new Set(report.rows.filter(row => row.method === selectedMethod)
    .map(row => row.strategy_version ?? 'unknown'))].sort((a, b) => (Number(b) || 0) - (Number(a) || 0))
  const selectedVersion = tab !== 'overview' && versions.some(v => String(v) === version) ? version : 'all'
  const filters = { method: selectedMethod, side, every, version: selectedVersion }
  const groups = samples(report.rows, filters)
  const hasForward = report.rows.some(row => row.method === selectedMethod && row.timing === 'forward')
  const selected = cohort ?? (hasForward ? 'forward' : 'retrospective')
  const rows = groups[selected]
  const repeats = every ? 0 : samples(report.rows, { ...filters, every: true })[selected].length - rows.length
  const views = horizons.map(n => breakdown(rows, n, heldOnly, weighted && baseline && tab === 'overview'))
  const view = views[horizons.indexOf(horizon)]
  const count = view.totals.n
  const sampleKey = [side, every, selected, horizon, heldOnly, selectedMethod, selectedVersion].join(':')
  if (!report.rows.length) return <>
    <section className="pf-card pf-empty">
      <h3>No eligible {trade ? 'Coach' : 'setup'} assessments in this period</h3>
      <p>Try a wider cutoff range. Reviews need a saved overall verdict and a price reference. No new AI review is requested here.</p>
    </section><Method report={report} factors={factors} weights={weights} />
  </>
  if (weights && !methods.has('weighted')) return <>
    <section className="pf-card pf-empty">
      <h3>No weighted assessments in this period</h3>
      <p>Earlier AI reviews have no saved weights. Try another date range or open Overview to see their outcomes.</p>
    </section><Method report={report} weights />
  </>
  return <>
    <div className="pf-controls">
      <Switch label="Review timing" options={[[ 'forward', 'Forward · ' + groups.forward.length ],
        ['retrospective', 'Retrospective · ' + groups.retrospective.length]]} value={selected} set={setCohort} />
      {!weights && methods.size > 1 && <select value={selectedMethod} aria-label="Assessment method" onChange={e => { setMethod(e.target.value); setCohort(null); setVersion('all') }}>
        <option value="weighted">Weighted reviews</option><option value="legacy">Earlier AI reviews</option></select>}
      <select aria-label="Direction" value={side} onChange={e => setSide(e.target.value)}>
        <option value="both">Both directions</option><option value="long">Long only</option><option value="short">Short only</option>
      </select>
      <select aria-label="Repeated assessments" value={every ? 'all' : 'first'} onChange={e => setEvery(e.target.value === 'all')}>
        <option value="first">First per {trade ? 'trade' : 'setup'}</option><option value="all">Every review</option></select>
      {tab !== 'overview' && versions.length > 1 && <select aria-label="Four-factor strategy version" value={selectedVersion} onChange={e => setVersion(e.target.value)}>
        <option value="all">All strategy versions</option>
        {versions.map(v => <option value={v} key={v}>{v === 'unknown' ? 'Unknown version' : 'Four-factor v' + v}</option>)}
      </select>}
      {trade && <label><input type="checkbox" checked={heldOnly} onChange={e => setHeldOnly(e.target.checked)} /> While open only</label>}
    </div>
    {rows.length ? <>
      <Metrics view={view} horizon={horizon} />
      <div className="pf-notes" role="status">
        {!weighted && <span>Earlier AI verdicts only. Weighting was not recorded.</span>}
        {weights && methods.has('legacy') && <span>Earlier unweighted reviews excluded.</span>}
        {tab !== 'overview' && new Set(rows.map(row => row.strategy_version)).size > 1 && <span>Multiple strategy versions · Rules may differ.</span>}
        {selected === 'retrospective' && <span>Retrospective sample · Later information may have been known.</span>}
        {every && <span>Repeated reviews may overlap.</span>}
        {repeats > 0 && <span>{repeats} repeat {repeats === 1 ? 'review' : 'reviews'} excluded.</span>}
        {trade && !heldOnly && <span>{view.afterExit} of {count} completed checkpoints closed after exit.</span>}
        {count > 0 && count < 10 && <span>Small sample · Interpret percentages cautiously.</span>}
        {view.counts.gap > 0 && <span>Missing H4 candles in {view.counts.gap} {view.counts.gap === 1 ? 'review' : 'reviews'}.</span>}
        {view.counts.unavailable > 0 && <span role="alert">Prices unavailable for {view.counts.unavailable} {view.counts.unavailable === 1 ? 'review' : 'reviews'}. Try refreshing.</span>}
      </div>
      {factors && <PerformanceFactors key={sampleKey} view={view} horizon={horizon} weighted={weighted}
        trade={trade} expanded={expanded} setExpanded={setExpanded} />}
      {weights && <PerformanceWeights view={view} horizon={horizon} trade={trade} sampleKey={sampleKey} />}
      {tab === 'overview' && <>
        <div className="pf-analysis">
          <Verdicts view={view} baseline={baseline} setBaseline={setBaseline} weighted={weighted} />
          <Horizons views={views} horizon={horizon} set={setHorizon} />
        </div>
        {weighted && <Comparison view={view} />}
        <PerformanceReviews key={sampleKey + baseline}
          view={view} horizon={horizon} trade={trade} weighted={weighted} baseline={weighted && baseline} />
      </>}
    </> : <p className="pf-card pf-empty">No matching reviews. Try another timing, direction or strategy version.</p>}
    <Method report={report} factors={factors} weights={weights} />
  </>
}

export default function PerformancePage() {
  const [source, setSource] = useState('setup')
  const [tab, setTab] = useState('overview')
  const [horizon, setHorizon] = useState(6)
  const [period, setPeriod] = useState('90')
  const [dates, setDates] = useState(null)
  const [custom, setCustom] = useState(false)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const query = new URLSearchParams({ source, ...(period === 'custom' ? dates : { days: period }) }).toString()
  const report = query === result?.key ? result.report : null
  useEffect(() => {
    const controller = new AbortController()
    let disposed = false
    const timer = setTimeout(() => controller.abort(), 130000)
    async function load() {
      setLoading(true)
      setError('')
      try {
        const response = await fetch(API + '/assessment-performance?' + query, { cache: 'no-store', signal: controller.signal })
        const data = await response.json().catch(() => null)
        if (!response.ok || !validReport(data, source)) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Could not load assessment performance.')
        if (!disposed) setResult({ key: query, report: data })
      } catch (err) {
        if (!disposed) setError(err.name === 'AbortError' ? 'The report timed out. Try a shorter date range.' : err.message)
      } finally {
        clearTimeout(timer)
        if (!disposed) setLoading(false)
      }
    }
    load()
    return () => { disposed = true; clearTimeout(timer); controller.abort() }
  }, [query, source, reload])
  const refresh = () => setReload(n => n + 1)
  return <div className="pf-page">
    <header className="page-heading"><div><h2>Assessment performance</h2>
      <p>EUR/USD · H4 · {report ? 'Updated ' + reviewStamp(report.as_of) : 'Saved assessments'}</p></div>
      <button type="button" className="jv-button jv-primary" disabled={loading} onClick={refresh}>{loading ? 'Loading…' : 'Refresh data'}</button>
    </header>
    <div className="pf-line pf-toolbar">
      <Switch label="Assessment source" options={[['setup','Setup Evaluator'], ['trade','Trades AI Coach']]} value={source} set={setSource} />
      <div className="pf-controls">
        {report && <span>{dateLabel(report.start)} – {dateLabel(report.end)} · NY</span>}
        <select aria-label="Cutoff period" value={custom ? 'custom' : period} onChange={e => {
          setCustom(e.target.value === 'custom')
          if (e.target.value !== 'custom') setPeriod(e.target.value)
        }}>
          {[30,90,180,365].map(n => <option key={n} value={n}>Last {n} days</option>)}
          <option value="custom">Custom dates</option>
        </select>
      </div>
    </div>
    {(custom || period === 'custom') && <form className="pf-controls pf-dates" onSubmit={e => {
      e.preventDefault()
      setDates(Object.fromEntries(new FormData(e.currentTarget)))
      setPeriod('custom')
      setCustom(false)
    }}>
      <label>From <input required name="start" type="date" defaultValue={dates?.start ?? report?.start} /></label>
      <label>Through <input required name="end" type="date" defaultValue={dates?.end ?? report?.end} /></label>
      <button type="submit">Apply dates</button>
    </form>}
    {error && <p role="alert" className="pf-card">{error} {report && 'Showing the previous report.'}</p>}
    <div className="pf-line pf-view">
      <Switch label="Performance view" options={[['overview', 'Overview'], ['factors', 'Factor Performance'],
        ['weights', 'Weighting & Overrides']]} value={tab} set={setTab} />
      {tab !== 'overview' && <div className="pf-controls"><span>After cutoff</span>
        <Switch label="Completed H4 candles after cutoff" options={horizons.map(n => [n, n + ' H4'])} value={horizon} set={setHorizon} />
      </div>}
    </div>
    {report ? <Dashboard key={query} report={report} tab={tab} horizon={horizon} setHorizon={setHorizon} />
      : loading && <p role="status">Loading saved verdicts and completed H4 candles…</p>}
  </div>
}
