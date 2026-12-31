import { useEffect, useRef, useState } from 'react'
import { API } from './api.js'
import { setupTime } from './setupEvaluation.js'
import { copySetupZones, zoneCopyOptions, zoneSources } from './setupZoneReuse.js'
import './SetupZonePicker.css'

async function loadZoneSources(type, cutoffAt, offset, signal) {
  const query = new URLSearchParams({ limit: 25, offset })
  if (type === 'trade') query.set('cutoff_at', cutoffAt)
  else query.set('include_zones', 'true')
  const path = type === 'trade' ? '/trade-zone-sources' : '/setup-snapshots'
  const response = await fetch(`${API}${path}?${query}`, { signal, cache: 'no-store' })
  const page = await response.json().catch(() => null)
  if (!response.ok || !Array.isArray(page?.items)) {
    throw new Error(typeof page?.detail === 'string' ? page.detail : `Could not load saved ${type}s. Please try again.`)
  }
  return page
}

function ZoneChoices({ source, existing, onApply, forTrade }) {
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
            {zone.available_at && <small>Edited · {setupTime(zone.available_at)}</small>}
            {duplicate ? <small>Already in this {forTrade ? 'trade' : 'setup'}</small> : label !== zone.label && <small>Copies as “{label}”</small>}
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

function SourceList({ type, existing, editingId, cutoffAt, onApply, forTrade }) {
  const [sourceId, setSourceId] = useState('')
  const [items, setItems] = useState([])
  const [offset, setOffset] = useState(0)
  const [next, setNext] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const sources = zoneSources(items, cutoffAt, editingId)
  const source = sources.find(item => item.id === sourceId) ?? sources[0]

  useEffect(() => {
    if (offset === null) return
    const controller = new AbortController()
    loadZoneSources(type, cutoffAt, offset, controller.signal).then(page => {
      if (controller.signal.aborted) return
      const end = offset + page.items.length
      setItems(previous => [...previous, ...page.items.filter(item => !previous.some(old => old.id === item.id))])
      setNext(end < page.total && end > offset ? end : null)
      setOffset(null)
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message)
    })
    return () => controller.abort()
  }, [type, cutoffAt, offset, retry])

  return <>
    {source && <label className="se-pick-source">Saved {type}
      <select value={source.id} onChange={event => setSourceId(event.target.value)}>
        {sources.map(item => <option value={item.id} key={item.id}>
          {item.title || (item.direction === 'long' ? 'Long ' : 'Short ') + type} · {setupTime(item.cutoff_at)} · {item.zones.length} {item.zones.length === 1 ? 'zone' : 'zones'}
        </option>)}
      </select>
    </label>}
    {!source && offset === null && <p role="status">{next !== null
      ? `No matching zones in the ${type}s loaded so far. Try loading older ${type}s.`
      : `No other saved ${type}s with zones found at or before ${setupTime(cutoffAt)}.`}</p>}
    {error ? <div role="alert" className="se-row se-error">{error}
      <button type="button" onClick={() => { setError(''); setRetry(value => value + 1) }}>Retry</button>
    </div> : offset !== null ? <p role="status">Loading saved {type}s…</p> :
      next !== null && <button type="button" onClick={() => setOffset(next)}>Load older {type}s</button>}
    {source && <ZoneChoices key={source.id} source={source} existing={existing} forTrade={forTrade} onApply={onApply} />}
  </>
}

const help = {
  setup: 'Choose a saved setup or trade, then select the zones to copy. The original stays unchanged.',
  entry: 'Copy zones into this trade entry. You can edit the copies without changing the originals.',
  edit: 'Add editable copies for future reviews. Your original entry stays unchanged.',
  coach: 'Use these levels for this review only. Your saved trade zones stay unchanged.',
}

export default function SetupZonePicker({ existing, editingId, cutoffAt, onCancel, onApply, destination = 'setup' }) {
  const destinationType = destination === 'setup' ? 'setup' : 'trade'
  const forTrade = destinationType === 'trade'
  const dialogRef = useRef(null)
  const [type, setType] = useState(destinationType)
  const ready = Number.isFinite(Date.parse(cutoffAt))
  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return <dialog className="se-zone-picker" ref={dialogRef} aria-labelledby="zone-picker-title"
    onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onCancel() }}>
    <div className="se-row">
      <h2 id="zone-picker-title">Reuse zones</h2>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
    <p className="se-help">{help[destination]}</p>
    {!ready ? <p role="status">{forTrade
      ? `Choose a valid ${editingId ? 'exit' : 'entry'} time before reusing zones.`
      : 'Choose a valid cutoff and wait for the chart to load.'}</p> : <>
      <div className="se-pick-tabs" role="group" aria-label="Copy zones from">
        <button type="button" aria-pressed={type === 'trade'} onClick={() => setType('trade')}>Trades</button>
        <button type="button" aria-pressed={type === 'setup'} onClick={() => setType('setup')}>Setups</button>
      </div>
      <SourceList key={type + cutoffAt} type={type} forTrade={forTrade} existing={existing}
        editingId={type === destinationType ? editingId : null} cutoffAt={cutoffAt} onApply={onApply} />
    </>}
  </dialog>
}
