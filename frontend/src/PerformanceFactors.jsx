import { useRef, useState } from 'react'
import { signedPips } from './assessmentOutcome.js'
import { alignments, factorGroups } from './factorPerformance.js'
import SplitBar from './PerformanceBar.jsx'
import PerformanceReviews from './PerformanceReviews.jsx'
import './PerformanceFactors.css'

function Result({ cell, title, active, onSelect }) {
  if (!cell.n) return <div role="cell" className="pf-no-result" aria-label="No observations">—</div>
  const rate = (cell.rate * 100).toFixed(1) + '%'
  const pips = signedPips(cell.mean)
  return <div role="cell">
    <button type="button" className="pf-result" aria-pressed={active} onClick={onSelect}
      aria-label={`${title}, ${cell.n} reviews, ${rate} favorable, ${pips} average pips. View reviews`}>
      <span>{cell.n}</span>
      <b>{rate}</b>
      <b data-tone={cell.mean > 0 ? 'up' : cell.mean < 0 ? 'down' : ''}>{pips}</b>
      <SplitBar stats={cell} />
    </button>
  </div>
}

function FactorRow({ line, parent, active, select, expanded, toggle }) {
  const title = parent ? parent + ' · ' + line.label : line.label
  return <div role="row" className={parent ? 'pf-factor-row pf-subrow' : 'pf-factor-row'}>
    <div role="rowheader">
      {line.children?.length ? <button type="button" className="pf-expand" aria-expanded={expanded} onClick={toggle}>
        {line.label}</button> : <span>{line.label}</span>}
      {line.missing > 0 && <small>{line.missing} unavailable</small>}
    </div>
    {line.cells.map(cell => {
      const name = title + ' · ' + cell.label
      return <Result key={cell.label} title={name} cell={cell} active={active?.key === line.key && active.label === cell.label}
        onSelect={e => select({ key: line.key, label: cell.label, title: name }, e.currentTarget)} />
    })}
  </div>
}

export default function PerformanceFactors({ view, horizon, weighted, trade, expanded, setExpanded }) {
  const [active, setActive] = useState(null)
  const details = useRef(null)
  const origin = useRef(null)
  const groups = factorGroups(view.items, weighted)
  const available = groups.some(group => group.missing < view.totals.n)
  // Resolve the drill-down against the current response, even after Refresh data.
  const selected = active && groups.flatMap(group => [group, ...group.children])
    .find(line => line.key === active.key)?.cells.find(cell => cell.label === active.label && cell.n)
  function select(group, button) {
    origin.current = button
    setActive(group)
    requestAnimationFrame(() => {
      details.current?.focus({ preventScroll: true })
      details.current?.scrollIntoView({ block: 'start' })
    })
  }
  function clear() {
    setActive(null)
    origin.current?.focus()
  }
  return <>
    <section className="pf-card pf-factors">
      <div className="pf-line">
        <h3>Outcomes by factor</h3>
        <div className="pf-key"><span>Favorable</span><span>Flat</span><span>Adverse</span></div>
      </div>
      {!available ? <p role="status">{view.totals.n
        ? 'No saved factor readings are available for these completed reviews. Try another period or assessment method.'
        : 'No completed outcomes for this checkpoint. Try an earlier checkpoint or a different review period.'}</p> : <>
        <p>Each signal is compared with your {trade ? 'trade' : 'setup'} direction at review time. Results show the review count, favorable percentage and average pips after {horizon} H4 candles.</p>
        <div className="pf-factor-table" role="table" aria-label="Factor results by alignment">
          <div role="row" className="pf-factor-row pf-factor-heading">
            <div role="columnheader">Saved signal<small>Latest completed H4</small></div>
            {alignments.map(label => <div key={label} role="columnheader">{label}
              <small><span>Count</span><span>Favorable</span><span>Avg pips</span></small></div>)}
          </div>
          {groups.map(group => <div role="rowgroup" key={group.key}>
            <FactorRow line={group} active={active} select={select} expanded={!!expanded[group.key]}
              toggle={() => setExpanded(old => ({ ...old, [group.key]: !old[group.key] }))} />
            {expanded[group.key] && group.children.map(line =>
              <FactorRow key={line.key} line={line} parent={group.label} active={active} select={select} />)}
          </div>)}
        </div>
        <small>Expand a signal for its breakdown. Select a result to inspect its reviews. A review can appear in several rows. Small samples can give misleading percentages.</small>
      </>}
    </section>
    <div className="pf-matches" tabIndex={-1} ref={details}>
      <PerformanceReviews key={selected ? active.title : 'all'} factors view={view} horizon={horizon} trade={trade}
        weighted={weighted} selection={selected && { title: active.title, matches: selected.matches }} clear={clear} />
    </div>
  </>
}
