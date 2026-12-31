import { lazy, Suspense, useState } from 'react'
import { chartStamp, chartTime } from './marketChartData.js'
import { zoneEventLabel, zonePriceFacts } from './setupHistory.js'
import ZoneRolePanel, { RoleBadge } from './ZoneRolePanel.jsx'
import { savedRole } from './zoneRoles.js'
import { overlapLabel, savedTesting, testLabel } from './zoneTesting.js'
import './SetupZoneHistory.css'

const SetupZonePatterns = lazy(() => import('./SetupZonePatterns.jsx'))

const stamp = value => chartTime(value) === null ? 'Unavailable' : chartStamp(chartTime(value))
const pips = (value, reason) => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${value.toFixed(1)} pips` : reason === 'data_gap' ? 'Unavailable' : 'Pending'
const statuses = { covered: 'History covered', partial_history: 'Partial history', not_requested: 'Origin not set', no_completed_candles: 'No completed candles', after_cutoff: 'After trade cutoff' }
const windowLabels = { complete: 'Full window', cutoff: 'Cutoff reached', next_visit: 'Next visit started', data_gap: 'Stopped at data gap' }

function zoneLabel(zone) {
  const original = savedRole(zone) && zone.role_history.state !== 'original'
  if (zone.label.toLowerCase() === zone.kind) return original ? `${zone.label} (original)` : zone.label
  return `${zone.label} · ${original ? 'original ' : ''}${zone.kind}`
}

function ZonePicker({ zones, zone, allSelected, onZoneChange, ...props }) {
  return <select {...props} value={allSelected ? 'all' : zone.id} onChange={event => onZoneChange(event.target.value)}>
    {zones.length > 1 && <option value="all">All zones</option>}
    {zones.map(item => <option key={item.id} value={item.id}>{item.id} · {zoneLabel(item)}</option>)}
  </select>
}

function ZoneMetrics({ history }) {
  return <dl className="zh-metrics">
    <div><dt>Observed visit groups</dt><dd>{history.visit_count}</dd></div>
    <div><dt>Overlapping candles</dt><dd>{history.overlap_candles}</dd></div>
    <div><dt>Closes above / inside / below</dt><dd>{history.close_counts.above} / {history.close_counts.inside} / {history.close_counts.below}</dd></div>
  </dl>
}

function ZoneList({ zones }) {
  return <ul className="zh-zone-list" aria-label="Saved zones and visits" tabIndex={0}>
    {zones.map(zone => {
      const { history } = zone
      return <li key={zone.id}>
        <div><strong><span className={`zh-${zone.kind}`}>{zone.id}</span> {zoneLabel(zone)}</strong>
          <RoleBadge value={savedRole(zone)} /></div>
        <div><span>{zone.lower}–{zone.upper}</span>
          <span>{history?.coverage_start
            ? <>{history.status === 'partial_history' && 'Partial · '}{history.visit_count} {history.visit_count === 1 ? 'visit' : 'visits'}</>
            : statuses[history?.status] ?? 'No history'}</span>
        </div>
      </li>
    })}
  </ul>
}

export function ZoneHistoryCard({ zones, selectedZone: zone, allSelected, onZoneChange, detailsRef, emptyMessage, children, actionLabel = 'Details' }) {
  function showDetails() {
    const details = detailsRef.current
    if (!details) return
    details.open = true
    details.querySelector('summary').focus({ preventScroll: true })
    details.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }
  return <section className="se-card se-zone-history" aria-label="Zone history summary">
    <div className="se-row"><h3>Zone history</h3>
      <button type="button" aria-label={`View zone history ${actionLabel.toLowerCase()}`} onClick={showDetails}>{actionLabel} <span aria-hidden="true">↓</span></button>
    </div>
    {zone ? <>
      {zones.length > 1
        ? <ZonePicker zones={zones} zone={zone} allSelected={allSelected} onZoneChange={onZoneChange} aria-label="Select zone for history and chart" />
        : <strong>{zoneLabel(zone)}</strong>}
      {allSelected ? <ZoneList zones={zones} /> : <ZoneSummary zone={zone} />}
    </> : <p>{emptyMessage}</p>}
    {children}
  </section>
}

function ZoneSummary({ zone }) {
  const { history } = zone
  const latest = savedTesting(history)?.candles.at(-1)
  return <>
    <p className="zh-price-role"><span>{zone.lower}–{zone.upper} · {zone.timeframe} zone</span>
      <RoleBadge value={savedRole(zone)} /></p>
    {history?.coverage_start ? <>
      <ZoneMetrics history={history} />
      {latest && <p className="zh-latest-test">Latest test · <strong>{testLabel(latest)}</strong>
        {latest.sustained && <span className="zh-test-sustained"> · Sustained</span>}</p>}
      <p>{history.status === 'partial_history' && <strong>Partial history · </strong>}
        {history.candle_count} completed H4 {history.candle_count === 1 ? 'candle' : 'candles'}</p>
    </> : <>
      {zone.last_close_position && <p>Last H4 close · {zone.last_close_position} the zone</p>}
      <p className="zh-empty">{statuses[history?.status] ?? 'No history saved for this zone'}</p>
    </>}
  </>
}

function ZoneLevels({ zones, reference, lastClose }) {
  const showRoles = zones.some(savedRole)
  return <div className="zh-levels">
    {zones.map(zone => <dl key={zone.id}>
      <div className={`zh-${zone.kind}`}>
        <dt>{zone.id} · {zoneLabel(zone)} · {zone.timeframe}</dt>
        <dd>{zone.lower === zone.upper ? zone.lower : `${zone.lower}–${zone.upper}`}</dd>
      </div>
      {showRoles && <div><dt>Role at capture</dt><dd>{savedRole(zone) ? <RoleBadge value={zone.role_history} /> : '—'}</dd></div>}
      {zonePriceFacts(zone, reference, lastClose).map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>)}
  </div>
}

export default function SetupZoneHistory({ zones, detailsRef, reference, lastClose, ...props }) {
  return <details className="zone-history" ref={detailsRef}>
    <summary>Support &amp; resistance · Zone history ({zones.length})</summary>
    <h4>Zones at capture</h4>
    <ZoneLevels zones={zones} reference={reference} lastClose={lastClose} />
    <ZoneHistoryContent zones={zones} {...props} />
  </details>
}

export function ZoneHistoryContent({ zones, selectedZone: zone, allSelected, onZoneChange, onSelect, showCloses, onShowCloses, showPatterns, onShowPatterns, trade = false }) {
  const shown = allSelected ? zones : [zone]
  return <>
    <div className="zh-heading">
      <div><h4>Zone history</h4><p>Completed H4 candles · New York time · No effect on strategy points</p></div>
      {zones.length > 1 && <label>History and chart<ZonePicker zones={zones} zone={zone} allSelected={allSelected} onZoneChange={onZoneChange} /></label>}
    </div>
    <div className="zh-controls">
      {shown.some(item => item.history?.coverage_start) && <label className="zh-toggle"><input type="checkbox" checked={showCloses}
        onChange={event => onShowCloses(event.target.checked)} />Show close-position changes on chart</label>}
      {shown.some(item => item.patterns?.counts) && <label className="zh-toggle"><input type="checkbox" checked={showPatterns}
        onChange={event => onShowPatterns(event.target.checked)} />Show pattern events on chart</label>}
    </div>
    {allSelected ? zones.map(item => <details className="zh-zone" key={item.id}>
      <summary>{item.id} · {zoneLabel(item)} · {item.lower}–{item.upper} <RoleBadge value={savedRole(item)} /></summary>
      <ZoneDetails zone={item} onSelect={onSelect} trade={trade} />
    </details>) : <ZoneDetails key={zone.id} zone={zone} onSelect={onSelect} trade={trade} />}
  </>
}

function ZoneTesting({ zone, onSelect }) {
  const [open, setOpen] = useState(false)
  const testing = savedTesting(zone.history)
  if (!testing) return null
  const { counts, candles, sustained_after: threshold, sustained_visits: sustained } = testing
  const line = Number(zone.lower) === Number(zone.upper)
  return <details className="zh-testing" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Zone testing · {candles.length} H4 {candles.length === 1 ? 'candle' : 'candles'} · {sustained} sustained {sustained === 1 ? 'visit' : 'visits'}</summary>
    <div className="zh-test-counts">
      <span>Edge touches <b>{counts.touch}</b></span>
      {line ? <span>Line crosses <b>{counts.line_cross}</b></span> : <>
        <span>Penetrations <b>{counts.penetration}</b></span>
        <span>Full spans <b>{counts.full_span}</b></span>
      </>}
    </div>
    <p className="zh-help">{line
      ? 'An edge touch reaches the level. A line cross has a low below it and a high above it.'
      : 'An edge touch reaches only the boundary. A penetration reaches inside. A full span covers both edges. Overlap measures the part of the zone inside the candle’s high–low range.'}
      {' '}Sustained testing starts on the close of H4 candle #{threshold} in a continuous visit. A range alone cannot confirm a breakout.</p>
    {open && candles.length > 0 && <div className="zh-table-scroll" role="region" aria-label="Zone tests by H4 candle" tabIndex={0}>
      <table className="zh-tests"><thead><tr><th>H4 close · ET</th><th>Visit</th><th>Contact</th>
        <th>Low – high</th><th>Close</th></tr></thead>
        <tbody>{[...candles].reverse().map(test =>
          <tr key={test.candle_id}>
            <td><button type="button" onClick={() => onSelect(chartTime(test.open_time))}>{stamp(test.close_time)}</button></td>
            <td>{test.visit_id.replace(`${zone.id}-`, '')} · H4 #{test.index_in_visit}
              {test.sustained && <small className="zh-test-sustained">{test.index_in_visit === threshold ? 'Sustained from here' : 'Sustained'}</small>}</td>
            <td>{testLabel(test)}{!line && <small>{overlapLabel(test)} overlap</small>}</td>
            <td><span className="zh-mobile-label">Low – high</span>{test.low.toFixed(5)} – {test.high.toFixed(5)}</td>
            <td><span className="zh-mobile-label">Close </span>{test.close.toFixed(5)}<small>{line && test.close_position === 'inside' ? 'at the level' : test.close_position + (line ? ' the level' : ' the zone')}</small></td>
          </tr>)}</tbody>
      </table>
    </div>}
  </details>
}

function ZoneDetails({ zone, onSelect, trade }) {
  const history = zone.history
  return <>
    {!history ? <p className="zh-notice">This older setup has no saved zone history.</p> : <>
      <div className="zh-scope"><strong>{zone.id} · {statuses[history.status] ?? 'Unavailable'}</strong>
        {history.origin_at && <span>Origin · {stamp(history.origin_at)}</span>}</div>
      {history.status === 'after_cutoff' && <p className="zh-notice">This zone’s origin or observation is after the trade cutoff. It is shown for reference only.</p>}
      {history.status === 'not_requested' && <p className="zh-notice">{trade
        ? 'No origin was recorded. Manual zones can be updated with Add or edit zones. Linked setup levels are read-only.'
        : 'Add an origin in Edit setup and save a new version to check past visits and price-action rules.'}</p>}
      {history.status === 'no_completed_candles' && <p className="zh-notice">No whole H4 candle opening at or after the origin has completed within the available history and cutoff.</p>}
      {history.coverage_start && <>
        <p className="zh-coverage">Observed window: {stamp(history.coverage_start)} – {stamp(history.coverage_end)} · {history.candle_count} completed candles</p>
        {history.origin_before_history && <p className="zh-notice">The origin is older than the earliest available candle, {stamp(history.available_from)}. Counts cover the displayed window only.</p>}
        {history.gap_count > 0 && <p className="zh-notice">{history.gap_count} unexpected gap(s) in the observed window. Groups on either side of a gap may be part of the same visit; followup movement stops at gaps.</p>}
        <ZoneMetrics history={history} />
        <ZoneRolePanel zone={zone} onSelect={onSelect} />
        <ZoneTesting zone={zone} onSelect={onSelect} />
        <p className="zh-help">Gold circles mark visit starts. V* marks a group already overlapping at the history boundary or after a gap. Zone lines begin with the observed window. Select an event below to inspect its candle.</p>
        <details><summary>Visit groups ({history.visit_count})</summary>
          {history.visits.length ? <div className="zh-table-scroll" role="region" aria-label="Zone visit groups" tabIndex={0}>
            <table><thead><tr><th>Visit</th><th>Overlap window</th><th>Last overlap close</th><th>Following movement</th><th>Window status</th></tr></thead>
              <tbody>{[...history.visits].reverse().map(visit => <tr key={visit.id}>
                <td><button type="button" onClick={() => onSelect(chartTime(visit.first_candle.open_time))}>{visit.id.replace(`${zone.id}-`, '')}{visit.boundary_start ? '*' : ''}</button><small>{visit.overlap_candles} candle(s)</small></td>
                <td>{stamp(visit.first_candle.open_time)}<small>through {stamp(visit.last_candle.close_time)}</small></td>
                <td><button type="button" onClick={() => onSelect(chartTime(visit.last_candle.open_time))}>{visit.last_candle.close.toFixed(5)}</button><small>{visit.last_close_position}</small></td>
                <td>{pips(visit.followup.close_change_pips, visit.followup.stop_reason)}<small>{visit.followup.candle_count} of up to {history.followup_candles} following candles</small>
                  {visit.followup.last_candle && <small>through {stamp(visit.followup.last_candle.close_time)}</small>}
                  {visit.followup.candle_count > 0 && <small>High above / low below last overlap close: {visit.followup.high_above_last_overlap_close_pips.toFixed(1)} / {visit.followup.low_below_last_overlap_close_pips.toFixed(1)} pips</small>}</td>
                <td>{visit.end_status === 'overlapping_at_cutoff' ? 'Overlap ongoing at cutoff' : windowLabels[visit.followup.stop_reason]}
                  {visit.boundary_start && <small>Start may precede observed history</small>}</td>
              </tr>)}</tbody></table>
          </div> : <p className="zh-help">No overlapping candle ranges were observed in this window.</p>}
        </details>
        <details><summary>Close-position changes ({history.events.filter(event => event.kind === 'close_position').length})</summary>
          <ul className="zh-events">{[...history.events].reverse().filter(event => event.kind === 'close_position').map(event =>
            <li key={event.id}><button type="button" onClick={() => onSelect(chartTime(event.open_time))}>
              <strong>{zoneEventLabel(event)}</strong><span>{stamp(event.close_time)} · {event.close.toFixed(5)}</span>
            </button></li>)}</ul>
        </details>
        <details className="zh-definitions"><summary>How these observations are counted</summary>
          <p>A visit groups consecutive H4 candles whose high–low ranges overlap the zone, including its edges. It does not count individual intrabar touches. Scheduled market closures do not split consecutive trading candles.</p>
          <p>Followup starts from the last overlapping candle’s close and covers up to three following completed, non-overlapping candles. It stops at a new visit, an unexpected data gap, or the cutoff. Positive/negative movement describes price change, not a trade outcome.</p>
          <p>The origin is your annotation. Visit counts do not establish when a zone formed or its strength. Rejection, breakout and retest matches, when available, are evaluated separately below.</p>
        </details>
      </>}
    </>}
    {history?.status !== 'after_cutoff' && (history || zone.patterns) && <Suspense fallback={<p className="zh-help" role="status">Loading price-action details…</p>}>
      <SetupZonePatterns patterns={zone.patterns} historyStatus={history?.status} onSelect={onSelect} />
    </Suspense>}
  </>
}
