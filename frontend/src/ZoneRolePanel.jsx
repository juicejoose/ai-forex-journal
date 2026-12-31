import { chartStamp, chartTime } from './marketChartData.js'
import { roleEventLabel, roleHistoryRows, roleLabel, roleNote, savedRole } from './zoneRoles.js'
import './ZoneRolePanel.css'

export function RoleBadge({ value }) {
  if (!value) return null
  return <span className="zr-badge" data-state={value.state} data-role={value.role}>
    {roleLabel(value)}
  </span>
}

function RoleEvent({ event, onSelect }) {
  const open = chartTime(event.open_time)
  const close = chartTime(event.close_time)
  const bars = event.bars_since_break
  const content = <>
    <span><b>{roleEventLabel(event)}</b>{bars > 0 && ` · H4 #${bars} after break`}</span>
    <RoleBadge value={event} />
    <span>{close !== null && chartStamp(close)}{Number.isFinite(event.close) && ' · ' + event.close.toFixed(5)}</span>
  </>
  return <li>{onSelect && open !== null && event.kind !== 'gap'
    ? <button type="button" className="zr-event" onClick={() => onSelect(open)}>{content}</button>
    : <div className="zr-event">{content}</div>}</li>
}

export default function ZoneRolePanel({ zone, onSelect, boundaryLabel }) {
  const data = savedRole(zone)
  if (!data) return null
  const since = chartTime(data.since)
  const { events, total } = roleHistoryRows(data)
  return <section className="zr-panel" aria-label={'Zone role for ' + zone.label}>
    <div className="zr-summary">
      <div>Original role <b>{data.original_role}</b></div>
      {boundaryLabel && <div>{boundaryLabel} <RoleBadge value={data.at_boundary} />
        {!data.at_boundary && 'Unavailable'}</div>}
      <div>At cutoff <RoleBadge value={data} /></div>
      {since !== null && <div>Since {chartStamp(since)}</div>}
    </div>
    <div>{roleNote(data)} Role changes add no points. Pattern scoring uses the original role.</div>
    <details className="zr-history">
      <summary>Role history ({events.length < total ? `latest ${events.length} of ${total}` : total})</summary>
      <div>One H4 close beyond the zone starts a potential reversal. A later test from the breakout side must touch the zone and close back on that side.
        A hold after six candles counts as a late retest. A data gap interrupts tracking.</div>
      {events.length > 0 && <ol>{events.map(event => <RoleEvent key={event.id} event={event} onSelect={onSelect} />)}</ol>}
    </details>
  </section>
}
