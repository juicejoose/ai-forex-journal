export default function TradeZoneFields({zones, fixedZones, fixedLabel, maxOrigin, disabled, onChange, onAdd}) {
  function editZone(key, patch) {
    onChange(zones.map(zone => zone.key === key ? {...zone, ...patch} : zone))
  }
  return (
    <fieldset className="trade-entry-zones" disabled={disabled}>
      <legend>Support &amp; resistance zones · {zones.length + fixedZones.length}/8</legend>
      {fixedZones.length > 0 && <p className="trade-help">{fixedLabel}: {fixedZones.map(z=>z.label).join(', ')}</p>}
      {zones.map(zone => <div className="trade-zone-fields" key={zone.key}>
        <label>Name<input maxLength={80} value={zone.label} onChange={e=>editZone(zone.key,{label:e.target.value})} /></label>
        <label>Type<select value={zone.kind} onChange={e=>editZone(zone.key,{kind:e.target.value})}><option value="support">Support</option><option value="resistance">Resistance</option></select></label>
        {['lower','upper'].map(side=><label key={side}>{side==='lower' ? 'Lower price' : 'Upper price'}
          <input inputMode="decimal" value={zone[side]} onChange={e=>editZone(zone.key,{[side]:e.target.value})} /></label>)}
        <label>Origin time (optional) · {Intl.DateTimeFormat().resolvedOptions().timeZone}
          <input type="datetime-local" value={zone.originAt} max={maxOrigin || undefined} onChange={e=>editZone(zone.key,{originAt:e.target.value})} /></label>
        <button type="button" aria-label={'Remove ' + (zone.label || 'zone')} onClick={()=>onChange(zones.filter(z=>z.key!==zone.key))}>Remove</button>
      </div>)}
      <button type="button" disabled={fixedZones.length + zones.length >= 8} onClick={()=>{
        onAdd?.()
        onChange([...zones,{key:crypto.randomUUID(),kind:'support',label:'',timeframe:'H4',lower:'',upper:'',originAt:''}])
      }}>Add zone manually</button>
    </fieldset>
  )
}
