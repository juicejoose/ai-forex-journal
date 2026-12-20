import { useRef } from 'react'
import { ZoneComparison } from './CoachEvidence.jsx'
import { rangeLabel } from './setupRange.js'
import './TradeCoach.css'

export default function SetupZoneEvidence({context, comparison, priorSession}) {
  const dialog = useRef(null)
  const zones = Object.values(context?.zone_reviews ?? {})
  if (!zones.length) return null
  return <details className="se-zone-comparison">
    <summary>Zone comparison ({zones.length})</summary>
    <p>{comparison}</p>
    <button type="button" aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>Zone evidence</button>
    <dialog className="coach-dialog" aria-label="Saved setup zone evidence" ref={dialog}>
      <header className="se-row">
        <h3>Saved setup zone evidence</h3>
        <button type="button" onClick={() => dialog.current.close()}>Close</button>
      </header>
      <p>Custom range · {rangeLabel(context.custom.start)} – {rangeLabel(context.custom.end)} ET</p>
      {priorSession && <p>Latest H4 comes from the previous completed session.</p>}
      <p className="se-help">Zones with saved history only. The comparison uses the range saved with this assessment. Visits and patterns add no strategy points.</p>
      {zones.map(zone => <ZoneComparison key={zone.id} zone={zone} rangeStart={context.custom.start}
        matches={zone.latest_match ? [zone.latest_match] : []} />)}
    </dialog>
  </details>
}
