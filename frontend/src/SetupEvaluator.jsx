import { useEffect, useRef, useState } from 'react'
import { API } from './api.js'
import SetupReview from './SetupReview.jsx'
import { setupRequest, setupEditForm, setupEditRequest, setupTime, previewRequest, setupPageOffset } from './setupEvaluation.js'
import SetupChartEditor from './SetupChartEditor.jsx'
import { TradePlanFields } from './SetupTradePlan.jsx'
import DeleteSetupDialog from './DeleteSetupDialog.jsx'
import './SetupEvaluator.css'

const freshForm = () => ({ title: '', direction: 'long', mode: 'live', asOf: '', includeQuote: true, zones: [], observations: '',
  tradePlan: { entryPrice: '', stopLoss: '', takeProfit: '' } })

async function request(path, body, signal, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(`${API}${path}`, { method, signal,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (response.ok && response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(typeof data?.detail === 'string' ? data.detail : `Request failed (${response.status}). Check the setup inputs and try again.`)
    error.status = response.status
    throw error
  }
  if (!data) throw new Error('The server returned an empty response.')
  return data
}

export default function SetupEvaluator({ active, onBusyChange, onDirtyChange, onRecordTrade }) {
  const [form, setForm] = useState(freshForm)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [record, setRecord] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [notice, setNotice] = useState('')
  const [historyOpen, setHistoryOpen] = useState(true)
  const historyRef = useRef(null)
  const nameRef = useRef(null)
  const deleteReturnRef = useRef(null)
  const historyRevision = useRef(0)
  const [preview, setPreview] = useState(null)
  const [drawing, setDrawing] = useState(null)
  const previewRetry = useRef(null)
  const previewRef = useRef(null)
  const [history, setHistory] = useState({ items: [], total: 0 })
  const [historyError, setHistoryError] = useState('')
  const [offset, setOffset] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const captureRequest = useRef(null)
  const aiRequest = useRef(null)
  const resultRef = useRef(null)
  const errorRef = useRef(null)
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone

  useEffect(() => { onBusyChange(Boolean(busy)) }, [busy, onBusyChange])
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [error])
  useEffect(() => {
    if (!dirty) return
    const warn = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const revision = ++historyRevision.current
    request(`/setup-snapshots?limit=10&offset=${offset}`, undefined, controller.signal)
      .then(data => {
        if (controller.signal.aborted || historyRevision.current !== revision) return
        const page = setupPageOffset(offset, data.total)
        if (page !== offset) { setOffset(page); return }
        setHistory(data); setHistoryError('')
      })
      .catch(err => { if (!controller.signal.aborted && historyRevision.current === revision) setHistoryError(err.message) })
    return () => controller.abort()
  }, [active, offset, refresh])

  function resetDraft() {
    setEditing(false)
    setForm(freshForm())
    setDirty(false)
    setDrawing(null)
    setPreview(null)
    previewRetry.current = null
    captureRequest.current = null
  }
  function openForm() {
    setError('')
    setNotice('')
    setHistoryOpen(false)
    setCreating(true)
    requestAnimationFrame(() => nameRef.current?.focus())
  }
  function editSetup() {
    if ((dirty || drawing || preview) && !window.confirm('Discard the current draft to edit this saved setup?')) return
    resetDraft()
    setForm(setupEditForm(record.snapshot))
    setEditing(true)
    openForm()
  }
  function cancelSetup() {
    if ((dirty || drawing) && !window.confirm(editing ? 'Discard your changes?' : 'Discard your unsaved setup?')) return
    resetDraft()
    setError('')
    setCreating(false)
    if (!record) setHistoryOpen(true)
  }
  function edit(values) {
    if (['mode', 'asOf', 'includeQuote'].some(key => key in values)) {
      setPreview(null)
      setDrawing(null)
      previewRetry.current = null
    }
    if ('zones' in values) setDrawing(null)
    setForm(current => ({ ...current, ...values }))
    setDirty(true)
    setError('')
  }
  function editZone(index, values) {
    edit({ zones: form.zones.map((zone, i) => i === index ? { ...zone, ...values } : zone) })
  }
  function showRecord(value, { keepHistoryOpen = false } = {}) {
    setCreating(false)
    if (!keepHistoryOpen) setHistoryOpen(false)
    setNotice('')
    setRecord(value)
    aiRequest.current = null
    requestAnimationFrame(() => {
      resultRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      resultRef.current?.focus({ preventScroll: true })
    })
  }
  async function loadPreview() {
    if (busy) return
    setError('')
    setDrawing(null)
    try {
      const body = previewRequest(form, 'pending')
      const signature = JSON.stringify(body)
      if (previewRetry.current?.signature !== signature) previewRetry.current = { signature, id: crypto.randomUUID() }
      body.request_id = previewRetry.current.id
      setBusy('Loading a fixed chart preview…')
      const data = await request('/setup-previews', body)
      setPreview(data)
      previewRetry.current = null
    } catch (err) {
      // An expired retry needs a new preview ID; network failures keep the old ID.
      if (err.status === 409) previewRetry.current = null
      setError(err.message)
    }
    finally { setBusy('') }
  }
  function pickOrigin(key) {
    setDrawing({ kind: 'origin', key })
    previewRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  async function capture(event) {
    event.preventDefault()
    if (busy) return
    setError('')
    try {
      if (drawing) throw new Error('Finish or cancel the drawing before capturing the setup.')
      const path = editing ? `/setup-snapshots/${record.id}/revisions` : '/setup-snapshots'
      const body = editing ? setupEditRequest(form, 'pending', record.snapshot.cutoff_at) : setupRequest(form, 'pending', preview)
      const signature = JSON.stringify([path, body])
      if (captureRequest.current?.signature !== signature) captureRequest.current = { signature, id: crypto.randomUUID() }
      body.request_id = captureRequest.current.id
      setBusy(editing ? 'Saving your setup changes…' : 'Capturing completed candles and saving your setup…')
      const data = await request(path, body)
      showRecord(data)
      resetDraft()
      setOffset(0)
      setRefresh(value => value + 1)
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }
  async function openRecord(id, options) {
    if (busy) return
    setError('')
    setBusy('Opening saved setup…')
    try { showRecord(await request(`/setup-snapshots/${id}`), options) }
    catch (err) { setError(err.message) }
    finally { setBusy('') }
  }
  function askDelete(target, opener) {
    deleteReturnRef.current = opener
    setDeleteError('')
    setNotice('')
    setDeleteTarget(target)
  }
  function cancelDelete() {
    setDeleteTarget(null)
    requestAnimationFrame(() => deleteReturnRef.current?.focus())
  }
  async function confirmDelete() {
    if (busy || !deleteTarget) return
    const target = deleteTarget
    setDeleteError('')
    setBusy('Deleting saved setup…')
    try {
      const query = target.version > 1 ? '?all_versions=true' : ''
      try { await request(`/setup-snapshots/${target.id}${query}`, undefined, undefined, 'DELETE') }
      catch (err) { if (err.status !== 404) throw err }
      // Ignore an older list response that still contains the deleted setup.
      historyRevision.current += 1
      setHistory(current => ({ ...current, items: current.items.filter(item => item.id !== target.id), total: Math.max(0, current.total - 1) }))
      setOffset(current => setupPageOffset(current, Math.max(0, history.total - 1)))
      if (record?.id === target.id || record?.versions?.some(item => item.id === target.id)) {
        setRecord(null)
        setHistoryOpen(true)
        aiRequest.current = null
      }
      setDeleteTarget(null)
      setError('')
      setNotice('Saved setup and its AI assessments deleted.')
      setRefresh(value => value + 1)
      requestAnimationFrame(() => historyRef.current?.focus())
    } catch (err) { setDeleteError(err.message) }
    finally { setBusy('') }
  }
  async function evaluate() {
    if (busy || !record) return
    setError('')
    setBusy('Generating an assessment from this saved snapshot…')
    aiRequest.current ??= crypto.randomUUID()
    try {
      const attempt = await request(`/setup-snapshots/${record.id}/evaluate`, { request_id: aiRequest.current })
      setRecord(current => ({ ...current, evaluations: [attempt, ...current.evaluations.filter(item => item.id !== attempt.id)] }))
      // A network retry reuses the request ID. A completed/failed attempt permits a deliberate new review.
      if (attempt.status !== 'pending') aiRequest.current = null
    } catch (err) { setError(err.message) }
    finally { setBusy('') }
  }

  const fieldsDisabled = Boolean(busy)
  const chart = editing ? record : preview

  return <section id="setup-panel" className="setup-evaluator" aria-label="Evaluate setup" hidden={!active} tabIndex={-1}>
    <header className="se-heading">
      <div><h2>{editing ? 'Edit setup' : 'Evaluate a setup'}</h2><p>EUR/USD · H4 · Four-factor strategy</p></div>
      {creating
        ? <button type="button" disabled={fieldsDisabled} onClick={cancelSetup}>{editing ? 'Cancel edit' : 'Cancel setup'}</button>
        : <button type="button" className="se-primary" disabled={fieldsDisabled} onClick={openForm}>
          {dirty || drawing || preview ? 'Resume draft' : 'New setup'}
        </button>}
    </header>
    {error && <p ref={errorRef} className="se-error" role="alert">{error}</p>}
    {busy && <p className="se-notice" role="status">{busy}</p>}
    {notice && <p className="se-notice" role="status">{notice}</p>}
    <div className="se-workspace">
      <aside className="se-card se-history" aria-label="Setup history" hidden={editing}>
        <div className="se-row">
          <h3><button type="button" ref={historyRef} className="se-history-toggle" aria-expanded={historyOpen}
            aria-controls="setup-history-content" onClick={() => setHistoryOpen(open => !open)}>
            Setup history <span aria-hidden="true">{historyOpen ? '▾' : '▸'}</span>
            <small>{history.total} {history.total === 1 ? 'setup' : 'setups'}</small>
          </button></h3>
          {historyOpen && <button type="button" disabled={fieldsDisabled} onClick={() => setRefresh(value => value + 1)}>Refresh</button>}
        </div>
        <div id="setup-history-content" hidden={!historyOpen}>
          {historyError && <p className="se-error" role="alert">{historyError}</p>}
          {!historyError && history.total === 0 && <p className="se-empty">Your first captured setup will appear here.</p>}
          {history.items.length > 0 && <ul>{history.items.map(item => <li key={item.id}><button className="se-open-setup" type="button" disabled={fieldsDisabled} aria-pressed={(record?.versions?.[0]?.id ?? record?.id) === item.id} onClick={() => openRecord(item.id)}>
            <strong>{item.title || `${item.direction === 'long' ? 'Long' : 'Short'} setup`}</strong><span>{setupTime(item.cutoff_at)}</span>
            <small>{item.direction.toUpperCase()} · {item.mode === 'live' ? 'Captured live' : 'Historical'}{item.version > 1 && ` · v${item.version}`}</small>
          </button><button type="button" className="se-delete-link" disabled={fieldsDisabled}
            aria-label={`Delete ${item.title || `${item.direction === 'long' ? 'Long' : 'Short'} setup`} · ${setupTime(item.cutoff_at)}`}
            onClick={event => askDelete(item, event.currentTarget)}>Delete</button></li>)}</ul>}
          {history.total > 10 && <div className="se-row se-paging"><button type="button" disabled={fieldsDisabled || offset === 0} onClick={() => setOffset(value => Math.max(0, value - 10))}>Previous</button>
            <span className="se-help">{offset + 1}–{Math.min(offset + 10, history.total)} / {history.total}</span>
            <button type="button" disabled={fieldsDisabled || offset + 10 >= history.total} onClick={() => setOffset(value => value + 10)}>Next</button></div>}
        </div>
      </aside>
      {creating && <form className="se-card se-form" aria-label={editing ? 'Edit setup' : 'New setup'} onSubmit={capture}>
        {editing && <p className="se-notice">Market data and scores stay fixed at {setupTime(record.snapshot.cutoff_at)}. Saving preserves earlier versions, AI assessments and linked trades.</p>}
        <fieldset disabled={fieldsDisabled}>
          <div className={chart ? 'se-capture-layout se-with-chart' : 'se-capture-layout'}>
            <div className="se-inputs">
              <div>
                <div className="se-fields">
                  <label>Setup name <span className="se-help">(optional)</span>
                    <input ref={nameRef} value={form.title} maxLength={120} onChange={e => edit({ title: e.target.value })} placeholder="e.g. Support test before London" />
                  </label>
                  <label>Proposed direction
                    <select value={form.direction} onChange={e => edit({ direction: e.target.value })}><option value="long">Long / bullish</option><option value="short">Short / bearish</option></select>
                  </label>
                  {!editing && <>
                    <label>Evaluation time
                      <select value={form.mode} onChange={e => edit({ mode: e.target.value })}><option value="live">Now</option><option value="historical">Historical cutoff</option></select>
                    </label>
                    {form.mode === 'historical' ? <label>Cutoff · {timezone}
                      <input type="datetime-local" required value={form.asOf} onChange={e => edit({ asOf: e.target.value })} />
                    </label> : <label className="se-checkbox"><input type="checkbox" checked={form.includeQuote} onChange={e => edit({ includeQuote: e.target.checked })} />Include a fresh practice quote</label>}
                  </>}
                </div>
                {form.mode === 'historical' && <p className="se-notice">A historical reconstruction uses only candles completed by the cutoff. Zones, notes and any trade plan entered now are labelled retrospective.</p>}
              </div>
              <TradePlanFields value={form.tradePlan} direction={form.direction} onChange={tradePlan => edit({ tradePlan })} />
            </div>
            <div className="se-preview" ref={previewRef}>
              {!editing && <>
                <div className="se-row"><div><h4>Chart preview</h4>{!preview && <p className="se-help">Load completed candles to mark zones visually, or enter prices manually.</p>}</div>
                  <button type="button" onClick={loadPreview}>{preview ? 'Refresh chart' : 'Load chart'}</button></div>
                {preview && <p className="se-help">Refreshing keeps your zones. Capture this preview by {setupTime(preview.expires_at)} to save it.</p>}
              </>}
              {chart && active && <SetupChartEditor key={chart.id} preview={chart} editing={editing} zones={form.zones} onZonesChange={zones => edit({ zones })}
                drawing={drawing} onDrawingChange={setDrawing} disabled={fieldsDisabled} />}
            </div>
            <div className="se-annotations">
              <div className="se-row se-zone-heading"><div><h4>Your support &amp; resistance</h4><p className="se-help">Optional · up to eight zones · equal prices create a single level</p></div>
                <button type="button" onClick={() => edit({ zones: [...form.zones, { key: crypto.randomUUID(), label: '', kind: 'support', timeframe: 'H4', lower: '', upper: '', originAt: '' }] })} disabled={form.zones.length >= 8}>+ Add zone</button></div>
              {form.zones.length === 0 && <p className="se-empty">Add your levels to compare price with support and resistance. Without zones, the review covers strategy evidence only.</p>}
              {form.zones.map((zone, index) => <div className="se-zone" key={zone.key}>
                <div className="se-row"><strong>Zone {index + 1}</strong><button type="button" aria-label={`Remove zone ${index + 1}`} onClick={() => edit({ zones: form.zones.filter((_, i) => i !== index) })}>Remove</button></div>
                <div className="se-fields se-zone-fields">
                  <label>Name<input required maxLength={80} value={zone.label} onChange={e => editZone(index, { label: e.target.value })} placeholder="e.g. Prior swing low" /></label>
                  <label>Type<select value={zone.kind} onChange={e => editZone(index, { kind: e.target.value })}><option value="support">Support</option><option value="resistance">Resistance</option></select></label>
                  <label>Chart<select value={zone.timeframe} onChange={e => editZone(index, { timeframe: e.target.value })}><option>H4</option><option>D1</option><option>W1</option></select></label>
                  <label>Lower price<input required inputMode="decimal" value={zone.lower} onChange={e => editZone(index, { lower: e.target.value })} placeholder="1.08000" /></label>
                  <label>Upper price<input required inputMode="decimal" value={zone.upper} onChange={e => editZone(index, { upper: e.target.value })} placeholder="1.08200" /></label>
                  <label className="se-zone-origin">Origin time · {timezone} <span className="se-help">(optional)</span>
                    <input type="datetime-local" value={zone.originAt ?? ''} onChange={e => editZone(index, { originAt: e.target.value })} />
                  </label>
                </div>
                {chart && <button type="button" onClick={() => pickOrigin(zone.key)}>Pick origin for {zone.label || `zone ${index + 1}`} on chart</button>}
                <p className="se-help">Historical checks use whole H4 candles opening at or after this time, up to the cutoff. Up to 300 earlier candles are available; older origins show partial coverage.</p>
              </div>)}
              <label className="se-notes">Your chart observations <span className="se-help">(optional)</span>
                <textarea rows={3} maxLength={5000} value={form.observations} onChange={e => edit({ observations: e.target.value })} placeholder="What are you watching? Keep observations separate from a confirmed signal." />
              </label>
            </div>
          </div>
          <div className="se-row se-submit">
            <p className="se-help">{editing ? 'Saves a new version. You can request a fresh AI assessment after saving.' :
              <>Saves a fixed record of your inputs and market evidence.<br />AI review is a separate next step.</>}</p>
            <button className="se-primary" type="submit" disabled={editing && !dirty}>{editing ? 'Save changes' : 'Capture setup'}</button>
          </div>
        </fieldset>
      </form>}
      {!creating && record && <SetupReview key={record.id} record={record} active={active} resultRef={resultRef}
        disabled={fieldsDisabled} onRecordTrade={onRecordTrade} onDelete={askDelete} onEdit={editSetup} onOpenVersion={openRecord} onEvaluate={evaluate}
        onCheckStatus={() => openRecord(record.id, { keepHistoryOpen: true })} />}
    </div>
    {deleteTarget && <DeleteSetupDialog setup={deleteTarget} pending={Boolean(busy)} error={deleteError}
      onCancel={cancelDelete} onConfirm={confirmDelete} />}
  </section>
}
