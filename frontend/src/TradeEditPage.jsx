import { useEffect, useMemo, useRef, useState } from 'react'
import { localInputTime } from './setupDrawing.js'
import { setupTime } from './setupEvaluation.js'
import { tradeEditRequest } from './tradeLog.js'
import TradeZoneFields, { TradeZoneInputs, TradeZoneRow } from './TradeZoneFields.jsx'
import { draftOrigin, tradeZoneGroups, zoneDraft, zoneDrafts } from './tradeZones.js'
import TradeEntryChart from './TradeEntryChart.jsx'
import useTradeChartPicker from './useTradeChartPicker.js'
import TradeEntryFields from './TradeEntryFields.jsx'

const fieldNames = {title:'Trade name', direction:'Direction', entry_price:'Entry price', entry_at:'Entry time',
  initial_stop_loss:'Initial stop', initial_take_profit:'Initial target', entry_reason:'Reason for entry',
  entry_observations:'Entry observations', exit_price:'Exit price', exit_at:'Exit time', exit_notes:'Exit notes',
  review_zones:'Zones for future reviews'}

function zoneText(zone) {
  if (!zone) return 'Removed'
  return zone.label + ' (' + zone.kind + ', ' + zone.timeframe + ', ' + zone.lower + '–' + zone.upper +
    (zone.critical ? ', critical' : '') + (zone.origin_at ? ', origin ' + setupTime(zone.origin_at) : '') + ')'
}

function dateLabel(key,value) {
  if (key === 'review_zones') return value.map(zoneText).join(', ') || 'None'
  return key.endsWith('_at') ? setupTime(value) : value || 'Empty'
}

export function TradeEditHistory({edits}) {
  if (!edits?.length) return null
  return <details className="trade-edit-history"><summary>Edit history ({edits.length})</summary>
    {edits.map(edit=><section key={edit.revision}><h4>Revision {edit.revision} · {setupTime(edit.at)}</h4>
      <ul>{Object.entries(edit.changes).map(([key,change])=>key === 'entry_zone_corrections'
        ? change.before.map((zone,index) => zoneText(zone) !== zoneText(change.after[index]) &&
          <li key={key+index}><strong>Entry zone {index+1}</strong> · {zoneText(zone)} → {zoneText(change.after[index])}</li>)
        : <li key={key}>
        <strong>{fieldNames[key] ?? key}</strong> · {dateLabel(key,change.before)} → {dateLabel(key,change.after)}
      </li>)}</ul></section>)}
  </details>
}

function EntryZoneRow({original, zone, maxOrigin, onChange, originPicker}) {
  const restore = () => onChange(zoneDraft(original))
  if (!zone) return <li className="trade-row">
    <span>{original.label} · Removed</span>
    <button type="button" onClick={restore}>Restore original</button>
  </li>
  const corrected = ['label','kind','lower','upper','timeframe'].some(key => zone[key] !== original[key]) ||
    Boolean(zone.critical) !== Boolean(original.critical) || (draftOrigin(zone) || null) !== (original.origin_at || null)
  return <TradeZoneRow zone={zone} source={corrected ? 'Trade entry · Corrected' : 'Trade entry'}>
    {corrected && <p className="trade-help">Original · {zoneText(original)}</p>}
    <p className="trade-help">Corrections update the chart and future reviews. Entry checks keep the original levels.</p>
    <TradeZoneInputs zone={zone} maxOrigin={maxOrigin} originPicker={originPicker} onChange={patch=>onChange({...zone, ...patch})}
      onRemove={()=>onChange(null)} onRestore={restore} corrected={corrected} />
  </TradeZoneRow>
}

export default function TradeEditPage({ record, zonesOnly, active, timeline, guideRuleSet, pending, onDirty, onSave, onClose }) {
  const entry=record.entry, closed=record.exit
  const timezone=Intl.DateTimeFormat().resolvedOptions().timeZone
  const originals = record.context.entry_zones ?? []
  const {setup} = useMemo(()=>tradeZoneGroups(record.context), [record.context])
  const [form,setForm]=useState(()=>({title:entry.title, direction:entry.direction, entryPrice:entry.entry_price,
    entryAt:localInputTime(entry.entry_at), stopLoss:entry.initial_stop_loss ?? '', takeProfit:entry.initial_take_profit ?? '',
    reason:entry.entry_reason, observations:entry.entry_observations,
    entryZoneCorrections:zoneDrafts(record.context.entry_zone_corrections ?? originals),
    reviewZones:zoneDrafts(record.context.review_zones ?? [])}))
  const [exit,setExit]=useState(()=>closed && ({price:closed.exit_price, at:localInputTime(closed.exit_at), notes:closed.exit_notes}))
  const [dirty,setDirty]=useState(false), [error,setError]=useState('')
  const {chartProps, originPicker, cancelPicker, edit} = useTradeChartPicker(form, values=>change(setForm, values))
  const heading = useRef(null)
  const alert = useRef(null)
  useEffect(() => {
    if (!active) return
    heading.current.focus({preventScroll:true})
    heading.current.scrollIntoView({block:'start'})
  }, [active])
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({block:'center'})
  }, [error])

  function change(setter, values) {
    setter(current => ({ ...current, ...values }))
    // A single drawing boundary is temporary. Canceling it should leave a clean form clean.
    const changed = dirty || Object.keys(values).some(key => key !== 'zoneBoundary')
    setDirty(changed)
    onDirty(changed || values.zoneBoundary != null)
    setError('')
  }
  function cancel() {
    if (!pending && ((!dirty && form.zoneBoundary == null) || window.confirm('Discard these trade edits?'))) onClose()
  }
  async function submit(event) {
    event.preventDefault()
    if (pending || !dirty || originPicker.key || form.zoneBoundary != null) return
    try {
      await onSave(tradeEditRequest(record, form, exit))
    } catch (err) { setError(err.message) }
  }

  const exitAt = closed && exit.at === localInputTime(closed.exit_at) ? closed.exit_at : exit?.at
  const zoneFields = <TradeZoneFields editing originPicker={originPicker} zones={form.reviewZones} linkedZones={setup}
    entryZones={form.entryZoneCorrections} tradeId={record.id} reuseCutoff={exitAt} onAdd={cancelPicker}
    maxOrigin={localInputTime(new Date().toISOString())}
    onChange={zones=>edit({reviewZones:zones, zonesEdited:true, zoneBoundary:null})}>
    {originals.map((original,index)=><EntryZoneRow key={original.label} original={original}
      zone={form.entryZoneCorrections[index]} maxOrigin={form.entryAt} originPicker={originPicker}
      onChange={zone=>edit({entryZoneCorrections:form.entryZoneCorrections.with(index, zone), entryZonesEdited:true, zoneBoundary:null})} />)}
  </TradeZoneFields>

  return <section className="trade-editor" aria-labelledby="trade-edit-title"
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (originPicker.key) cancelPicker()
      else cancel()
    }}>
    <header className="page-heading">
      <div>
        <h2 id="trade-edit-title" ref={heading} tabIndex={-1}>{zonesOnly ? 'Edit chart zones' : 'Edit trade'}</h2>
        <p>EUR/USD · H4 · {closed ? 'Closed' : 'Open'} trade</p>
      </div>
      <button type="button" disabled={pending} onClick={cancel}>Cancel edit</button>
    </header>
    <div className="trade-card trade-edit-card">
      <div className="trade-edit-layout">
        <TradeEntryChart active={active} guideRuleSet={guideRuleSet} form={form} {...chartProps}
          cutoff={entry.entry_at} linkedZones={setup} disabled={pending} initialTimeline={timeline}
          editing zonesOnly={zonesOnly} exitAt={exitAt} />
        <form className="trade-form" onSubmit={submit} aria-label={zonesOnly ? 'Edit chart zones' : 'Edit trade'}>
          <fieldset disabled={pending}>
            {zonesOnly ? zoneFields : <div className="trade-fields">
              <TradeEntryFields form={form} timezone={timezone} edit={edit}>
                {zoneFields}
              </TradeEntryFields>
            </div>}
            {!zonesOnly && closed && <section className="trade-edit-exit">
              <h3>Recorded exit</h3>
              <div className="trade-fields">
                <label>Exit price<input required inputMode="decimal" value={exit.price} onChange={e=>change(setExit,{price:e.target.value})} /></label>
                <label>Exit time · {timezone}<input required type="datetime-local" value={exit.at} onChange={e=>change(setExit,{at:e.target.value})} /></label>
                <label className="trade-wide">Exit notes<textarea maxLength={5000} value={exit.notes} onChange={e=>change(setExit,{notes:e.target.value})} /></label>
              </div>
            </section>}
            {form.zoneBoundary != null && <p className="trade-help" role="status">Finish drawing the zone or cancel the selection before saving.</p>}
            {error && <p ref={alert} className="trade-error" role="alert">{error}</p>}
            <div className="trade-actions">
              <button type="button" onClick={cancel}>Cancel</button>
              <button type="submit" disabled={!dirty || form.zoneBoundary != null || Boolean(originPicker.key)} className="trade-primary">{pending ? 'Saving…' : zonesOnly ? 'Save zones' : 'Save changes'}</button>
            </div>
          </fieldset>
        </form>
      </div>
    </div>
  </section>
}
