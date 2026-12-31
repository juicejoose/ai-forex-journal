import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import ZoneCard, { CriticalZoneInput, ZoneRow } from './ZoneCard.jsx'
import { draftOrigin, tradeCopyAvailable, tradeCopyCutoff, tradePickerTime, tradeZoneChoices } from './tradeZones.js'

const ZonePicker = lazy(() => import('./SetupZonePicker.jsx'))

export function TradeZoneRow({zone, source, children}) {
  return <ZoneRow zone={zone} source={source} origin={draftOrigin(zone) ?? zone.origin_at} startOpen={!zone.original && !zone.copiedFromCutoff}>
    {children}
  </ZoneRow>
}

export function TradeZoneInputs({zone, maxOrigin, onChange, onRemove, onRestore, corrected, focusName, originPicker}) {
  return <div className="trade-zone-fields">
    <label>Name<input required autoFocus={focusName} maxLength={80} value={zone.label} onChange={e=>onChange({label:e.target.value})} /></label>
    <label>Type<select value={zone.kind} onChange={e=>onChange({kind:e.target.value})}><option value="support">Support</option><option value="resistance">Resistance</option></select></label>
    {['lower','upper'].map(side=><label key={side}>{side==='lower' ? 'Lower price' : 'Upper price'}
      <input required inputMode="decimal" value={zone[side]} onChange={e=>onChange({[side]:e.target.value})} /></label>)}
    <label>Timeframe<select value={zone.timeframe} onChange={e=>onChange({timeframe:e.target.value})}>
      {['H4','D1','W1'].map(tf=><option key={tf}>{tf}</option>)}
    </select></label>
    <label className="trade-zone-origin">Origin time (optional) · {Intl.DateTimeFormat().resolvedOptions().timeZone}
      <input type="datetime-local" value={zone.originAt} max={maxOrigin || undefined} onChange={e=>onChange({originAt:e.target.value, pickedOrigin:null})} /></label>
    <CriticalZoneInput zone={zone} onChange={onChange} />
    {originPicker && !maxOrigin && <small className="trade-wide">Enter the trade time to pick an origin from the chart.</small>}
    {originPicker && <button className="trade-pick-origin" type="button" disabled={!originPicker.ready || !maxOrigin}
      aria-pressed={originPicker.key === zone.key} onClick={()=>originPicker.select(zone.key)}>
      {originPicker.key === zone.key ? 'Cancel origin selection' : 'Pick origin on chart'}
    </button>}
    <button type="button" aria-label={'Remove ' + (zone.label || 'zone')} onClick={onRemove}>Remove</button>
    {onRestore && <button type="button" disabled={!corrected} onClick={onRestore}>Restore original</button>}
  </div>
}

export default function TradeZoneFields({zones, linkedZones = [], entryZones = [], tradeId, reuseCutoff,
  maxOrigin, onChange, onAdd, editing, reviewOnly, originPicker, children}) {
  const [picker, setPicker] = useState(null)
  const count = zones.length + linkedZones.length + entryZones.filter(Boolean).length
  const cutoff = tradeCopyCutoff(editing || reviewOnly, maxOrigin, reuseCutoff)
  const destination = reviewOnly ? 'coach' : editing ? 'edit' : 'entry'
  const zoneSource = reviewOnly ? 'This review only' : editing ? 'Trade edit' : 'Trade entry'
  function reuse(event) {
    // Keep the modal outside the trade form so its controls cannot submit the trade.
    setPicker({cutoffAt:tradePickerTime(cutoff), host:event.currentTarget.closest('.trade-page')})
  }
  function apply(all) {
    // Linked levels and entry corrections participate in duplicate and slot checks only.
    onAdd?.()
    onChange([...zones, ...all.slice(count)])
    setPicker(null)
  }
  function add() {
    onAdd?.()
    onChange([...zones,{key:crypto.randomUUID(),kind:'support',label:'',timeframe:'H4',lower:'',upper:'',originAt:''}])
  }
  return <>
    <ZoneCard count={count} onAdd={add} onReuse={reuse}>
      {linkedZones.map(zone=><TradeZoneRow key={zone.label} zone={zone} source="Linked setup · Read only" />)}
      {children}
      {zones.map(zone => <TradeZoneRow key={zone.key} zone={zone}
        source={tradeCopyAvailable(zone, cutoff) ? zoneSource : 'Outside selected time'}>
        {editing && <p className="trade-help">This zone applies to future coach reviews.</p>}
        <TradeZoneInputs zone={zone} maxOrigin={maxOrigin} originPicker={originPicker}
          focusName={!zone.original && !zone.label}
          onChange={patch=>onChange(zones.map(z=>z.key===zone.key ? {...z, ...patch} : z))}
          onRemove={()=>onChange(zones.filter(z=>z.key!==zone.key))} />
      </TradeZoneRow>)}
    </ZoneCard>
    {picker && createPortal(<Suspense fallback={<p role="status">Loading zone picker…</p>}>
      <ZonePicker destination={destination} existing={tradeZoneChoices(linkedZones, entryZones, zones)}
        editingId={tradeId} cutoffAt={picker.cutoffAt} onApply={apply} onCancel={() => setPicker(null)} />
    </Suspense>, picker.host)}
  </>
}
