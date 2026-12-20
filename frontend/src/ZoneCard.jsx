import { useId } from 'react'
import { setupTime } from './setupEvaluation.js'
import './ZoneCard.css'

export default function ZoneCard({count, onAdd, onReuse, disabled, children}) {
  const headingId = useId()
  return <fieldset className="zone-card" aria-labelledby={headingId} disabled={disabled}>
    <div className="zone-card-header">
      <h3 id={headingId}>Support &amp; resistance zones <span>· {count}/8</span></h3>
      <div className="zone-card-actions">
        {onReuse && <button type="button" aria-haspopup="dialog" disabled={count >= 8} onClick={onReuse}>Reuse zones</button>}
        <button type="button" disabled={count >= 8} onClick={onAdd}>Add zone</button>
      </div>
    </div>
    <ul className="zone-list">{children}</ul>
  </fieldset>
}

function price(value) {
  return value && Number.isFinite(Number(value)) ? Number(value).toFixed(5) : '—'
}

export function ZoneRow({zone, source, origin, startOpen, children}) {
  const summary = <>
    <span className="zone-line"><strong>{zone.label || 'Unnamed zone'}</strong><span>{source}</span></span>
    <span className="zone-line">
      <span>{zone.kind === 'support' ? 'Support' : 'Resistance'} · {zone.timeframe}</span>
      <span>{price(zone.lower)} – {price(zone.upper)}</span>
    </span>
    {origin && <small>Origin · <time dateTime={origin}>{setupTime(origin)}</time></small>}
  </>
  if (!children) return <li>{summary}</li>
  return <li>
    <details open={startOpen} onInvalidCapture={event => { event.currentTarget.open = true }}>
      <summary>{summary}<span className="zone-toggle">Edit zone</span></summary>
      {children}
    </details>
  </li>
}
