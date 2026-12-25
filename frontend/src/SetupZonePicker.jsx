import { useEffect, useRef, useState } from 'react'
import { setupTime } from './setupEvaluation.js'
import { copySetupZones, zoneCopyOptions, zoneSources } from './setupZoneReuse.js'
import './SetupZonePicker.css'

function ZoneChoices({ source, existing, onApply }) {
  const options = zoneCopyOptions(source, existing)
  const available = options.flatMap(({ duplicate }, index) => duplicate ? [] : [index])
  const slots = 8 - existing.length
  const [selected, setSelected] = useState(() => available.length <= slots ? available : [])
  const full = selected.length >= slots

  function toggle(index) {
    setSelected(current => current.includes(index)
      ? current.filter(value => value !== index) : [...current, index])
  }

  return <>
    <div className="se-row se-pick-count">
      <strong>{selected.length} selected · {slots} {slots === 1 ? 'slot' : 'slots'} available</strong>
      {available.length > 0 && available.length <= slots &&
        <button type="button" onClick={() => setSelected(selected.length === available.length ? [] : available)}>
          {selected.length === available.length ? 'Clear selection' : 'Select all'}
        </button>}
    </div>
    <div className="se-pick-list" role="group" aria-label="Zones to copy">
      {options.map(({ zone, label, duplicate }, index) => {
        const checked = selected.includes(index)
        return <label key={index} className="se-pick-option">
          <input type="checkbox" checked={checked} disabled={duplicate || (!checked && full)} onChange={() => toggle(index)} />
          <span>
            <strong>{zone.label}</strong>
            <span>{zone.kind === 'support' ? 'Support' : 'Resistance'} · {zone.timeframe ?? 'H4'} · {zone.lower} – {zone.upper}{zone.critical && ' · Critical'}</span>
            {zone.origin_at && <small>Origin · {setupTime(zone.origin_at)}</small>}
            {duplicate ? <small>Already in this setup</small> : label !== zone.label && <small>Copies as “{label}”</small>}
          </span>
        </label>
      })}
    </div>
    <button type="button" className="se-primary se-pick-apply" disabled={!selected.length || selected.length > slots}
      onClick={() => onApply(copySetupZones(source, existing, selected))}>
      {selected.length ? `Add ${selected.length} ${selected.length === 1 ? 'zone' : 'zones'}` : 'Add selected zones'}
    </button>
  </>
}

export default function SetupZonePicker({ existing, editingId, cutoffAt, loadPage, onCancel, onApply }) {
  const dialogRef = useRef(null)
  const [sourceId, setSourceId] = useState('')
  const [items, setItems] = useState([])
  const [offset, setOffset] = useState(0)
  const [next, setNext] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const ready = Number.isFinite(Date.parse(cutoffAt))
  const sources = zoneSources(items, cutoffAt, editingId)
  const source = sources.find(item => item.id === sourceId) ?? sources[0]

  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    if (!ready || offset === null) return
    const controller = new AbortController()
    loadPage(offset, controller.signal).then(page => {
      if (controller.signal.aborted) return
      const end = offset + page.items.length
      setItems(previous => [...previous, ...page.items.filter(item => !previous.some(old => old.id === item.id))])
      setNext(end < page.total && end > offset ? end : null)
      setOffset(null)
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message)
    })
    return () => controller.abort()
  }, [ready, offset, loadPage, retry])

  return <dialog className="se-zone-picker" ref={dialogRef} aria-labelledby="zone-picker-title"
    onCancel={event => { event.preventDefault(); onCancel() }}>
    <div className="se-row">
      <h2 id="zone-picker-title">Reuse zones</h2>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
    <p className="se-help">Copy levels from an earlier setup. You can edit the copies here without changing the original.</p>
    {!ready ? <p role="status">Choose a valid cutoff and wait for the chart to load.</p> : <>
      {source && <label className="se-pick-source">Saved setup
        <select value={source.id} onChange={event => setSourceId(event.target.value)}>
          {sources.map(item => <option value={item.id} key={item.id}>
            {item.title || (item.direction === 'long' ? 'Long setup' : 'Short setup')} · {setupTime(item.cutoff_at)} · {item.zones.length} {item.zones.length === 1 ? 'zone' : 'zones'}
          </option>)}
        </select>
      </label>}
      {!source && offset === null && <p role="status">{next !== null
        ? 'No matching zones in the setups loaded so far. Try loading older setups.'
        : `No other saved setups with zones found at or before ${setupTime(cutoffAt)}.`}</p>}
      {error ? <div role="alert" className="se-row se-error">{error}
        <button type="button" onClick={() => { setError(''); setRetry(value => value + 1) }}>Retry</button>
      </div> : offset !== null ? <p role="status">Loading saved setups…</p> :
        next !== null && <button type="button" onClick={() => setOffset(next)}>Load older setups</button>}
      {source && <ZoneChoices key={source.id} source={source} existing={existing} onApply={onApply} />}
    </>}
  </dialog>
}
