import { useRef, useState } from 'react'
import { componentNames, overrideNames, signedPoints } from './assessmentWeighting.js'
import { signedPips } from './assessmentOutcome.js'
import { allocations, contributions, weightAnalysis, overrideAnalysis } from './weightPerformance.js'
import PerformanceReviews from './PerformanceReviews.jsx'
import SplitBar from './PerformanceBar.jsx'
import './PerformanceWeights.css'

const rate = value => value == null ? '—' : (value * 100).toFixed(1) + '%'
const tone = value => value > 0 ? 'up' : value < 0 ? 'down' : ''
const effects = { none: 'No override', step: 'Lowered one level', cap: 'Capped at Mixed' }

function Evidence({ row }) {
  const groups = contributions(row)
  const eligible = ['strongly_supported', 'supported'].includes(row.baseline)
  const rule = row.override
  return <>
    <div className="pf-frozen">
      <b>Saved weighting</b>
      <small>{groups ? row.weights.coverage + '% coverage · Points relative to your ' + row.side : 'Component breakdown unavailable'}</small>
    </div>
    {groups && allocations.map(([key, title, maximum, parts]) =>
      <div key={key}><small>{title} · up to {maximum}</small>
        <b data-tone={tone(groups[key])}>{signedPoints(groups[key])}</b>
        {row.weights.components.filter(c => parts.includes(c.key)).map(c =>
          <small key={c.key}>{componentNames[c.key]} · {c.weight === 0 ? 'Empty period' :
            c.points == null ? 'Unavailable' : signedPoints(c.points) + ' / ' + c.weight}</small>)}
      </div>)}
    <div><small>Python rule check</small>{!eligible ? 'Baseline ineligible' : rule ? effects[rule.severity] : 'No verified rule record'}
      {rule?.triggers.map(key => <small key={key}>{overrideNames[key]}</small>)}
    </div>
  </>
}

function Outcomes({ label, rows, select, active, points = false }) {
  return <div className={'pw-table' + (points ? ' pw-points' : '')}>
    <div className="pw-line pf-head"><span>{label}</span>{points && <span>Avg pts</span>}
      <span>Count</span><span>Favorable</span><span>Avg pips</span></div>
    {rows.map(row => <button type="button" key={row.key} className="pw-line"
      aria-label={`${row.title}, ${row.n} reviews, ${rate(row.rate)} favorable, ${signedPips(row.mean)} average pips`}
      disabled={!row.n} onClick={e => select(row.key, e.currentTarget)} aria-pressed={active === row.key}>
      <span>{row.title}{points && <small>Up to {row.maximum} points</small>}</span>
      {points && <b data-tone={tone(row.average)}>{row.average === null ? '—' : signedPoints(+row.average.toFixed(2))}</b>}
      <span>{row.n}</span>
      <span className="pf-split"><SplitBar stats={row} />{rate(row.rate)}</span>
      <b data-tone={tone(row.mean)}>{signedPips(row.mean)}</b>
    </button>)}
  </div>
}

function Impact({ rows, paired, select, active }) {
  return <div className={'pw-impact' + (paired ? ' pw-paired' : '')}>
    {rows.map(row => <button key={row.key} type="button" disabled={!row.n} aria-pressed={active === row.key}
      onClick={e => select(row.key, e.currentTarget)}>
      <span>{row.title}</span>
      <strong>{rate(row.rate)} <small>favorable</small></strong>
      <SplitBar stats={row} />
      <small>{row.n} {row.n === 1 ? 'review' : 'reviews'} · <b data-tone={tone(row.mean)}>{signedPips(row.mean)}</b> avg pips</small>
    </button>)}
  </div>
}

function Analysis({ view, trade, horizon, weights, overrides, controls, setOptions }) {
  const { full, direction, paired, strong, byRule } = controls
  const [key, setKey] = useState(null)
  const origin = useRef(null)
  const details = useRef(null)
  function change(field, value) {
    setKey(null)
    setOptions(old => ({ ...old, [field]: value }))
  }
  const paths = byRule ? overrides.triggers : overrides.changes
  const selected = [...weights.rows, ...weights.conflicts, ...overrides.impact, ...overrides.severity, ...paths]
    .find(r => r.key === key && r.n)
  function select(id, button) {
    origin.current = button
    setKey(id)
    requestAnimationFrame(() => {
      details.current?.focus({ preventScroll: true })
      details.current?.scrollIntoView({ block: 'start' })
    })
  }
  const actions = { select, active: selected?.key }
  const title = weights.rows.includes(selected) ? selected.title + ' · ' + direction : selected?.title
  return <>
    {view.totals.n === 0 ? <section className="pf-card pf-empty" role="status">
      No completed outcomes at this checkpoint. Try an earlier checkpoint or a different review period.
    </section> : <>
      <section className="pf-card pw-panel">
        <div className="pf-line">
          <h3>What contributed to the score?</h3>
          <div className="pf-controls">
            <label><input type="checkbox" checked={full} onChange={() => change('full', !full)} /> Full coverage only</label>
            <div className="pf-key"><span>Favorable</span><span>Flat</span><span>Adverse</span></div>
          </div>
        </div>
        <p>{weights.full} full · {weights.partial} partial · {weights.missing} without a verified breakdown. Select a result to inspect its reviews.</p>
        <div className="pw-scale" aria-label="Maximum weight by group">
          {allocations.map(([id, name, size]) => <div key={id} style={{ flex: size }}>
            <i /><span>{name}</span> <b>{size}</b></div>)}
        </div>
        {weights.n ? <div className="pw-columns">
          <div>
            <div className="pf-line"><h4>Points by group</h4>
              <select aria-label="Contribution direction" value={direction} onChange={e => change('direction', e.target.value)}>
                <option value="aligned">Aligned</option><option value="opposed">Opposed</option>
                <option value="neutral">Neutral</option>
              </select></div>
            <p>Average points come from the saved contributions to your {trade ? 'trade' : 'setup'} score. Missing readings are excluded.</p>
            <Outcomes label="Group" rows={weights.rows} points {...actions} />
          </div>
          <div>
            <div className="pf-line"><h4>Four factors vs. other inputs</h4></div>
            <p>{weights.comparable ? `The two sides disagreed in ${weights.conflicting} of ${weights.comparable} reviews with readings for both.` :
              'No reviews have readings for both sides.'} Positive net favors your direction.</p>
            <Outcomes label="Larger contribution" rows={weights.conflicts} {...actions} />
          </div>
        </div> : <p role="status">{full && weights.partial ? 'No reviews have full coverage. Uncheck the filter to include partial readings.' :
          'There are no verified component breakdowns in this sample.'}</p>}
      </section>
      <section className="pf-card pw-panel">
        <div className="pf-line"><h3>Conditional overrides</h3>
          <div className="pf-controls">
            <label><input type="checkbox" checked={paired} onChange={() => change('paired', !paired)} /> Paired AI reviews only</label>
            <select aria-label="Qualifying verdict" value={strong ? 'strong' : 'supported'} onChange={e => change('strong', e.target.value === 'strong')}>
              <option value="supported">Supported or higher</option><option value="strong">Strongly supported only</option>
            </select>
          </div>
        </div>
        <p>{overrides.eligible} qualifying baselines with rule checks · {overrides.paired} with an AI opinion · {overrides.missing} missing a verified rule check.</p>
        {overrides.n ? <>
          <Impact rows={overrides.impact} paired={paired} {...actions} />
          <p>Python lowered {overrides.lowered} of {overrides.n} verdicts. {overrides.impact[2].n} fell below the selected threshold.
            {paired && ' AI suggestions use the same starting reviews and are hypothetical.'}</p>
          <div className="pw-columns">
            <div>
              <div className="pf-line"><h4>Python decisions</h4></div>
              <Outcomes label="Strongest rule" rows={overrides.severity} {...actions} />
              <small>Each review counts once. Multiple rules matched in {overrides.multiple} {overrides.multiple === 1 ? 'review' : 'reviews'}. Treat small samples cautiously.</small>
            </div>
            <div>
              <div className="pf-line"><h4>{byRule ? 'Rule matches' : 'Verdict changes'}</h4>
                <select aria-label="Override breakdown" value={byRule ? 'rule' : 'path'} onChange={e => change('byRule', e.target.value === 'rule')}>
                  <option value="rule">By rule</option><option value="path">By verdict</option>
                </select></div>
              <Outcomes label={byRule ? 'Trigger' : 'Baseline → Official'} rows={paths} {...actions} />
              {byRule && <small>Rules can overlap. A cap takes priority over a one-level downgrade.</small>}
            </div>
          </div>
        </> : <p role="status">{paired && overrides.eligible
          ? 'No qualifying reviews have a saved AI opinion. Uncheck the paired filter to see Python decisions.'
          : 'No completed assessments meet this threshold with a verified rule check.'}</p>}
      </section>
    </>}
    <div className="pf-matches" tabIndex={-1} ref={details}>
      <PerformanceReviews key={selected?.key ?? 'all'} view={view} trade={trade} horizon={horizon} weighted
        ExtraDetails={Evidence} selection={selected && { title, matches: selected.matches }}
        clear={() => { setKey(null); origin.current?.focus() }} />
    </div>
  </>
}

export default function PerformanceWeights({ view, trade, horizon, sampleKey }) {
  const [options, setOptions] = useState({ direction: 'aligned', full: false, strong: false, paired: false, byRule: true })
  const weights = weightAnalysis(view.items, options.direction, options.full)
  const overrides = overrideAnalysis(view.items, options.strong, options.paired)
  return <Analysis key={sampleKey} view={view} trade={trade} horizon={horizon}
    weights={weights} overrides={overrides} controls={options} setOptions={setOptions} />
}
