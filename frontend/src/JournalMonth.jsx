import { useEffect, useState } from 'react'
import { API } from './api.js'
import { formatMonth, isDateKey, isMonthKey } from './journalCalendar.js'

const endpoint = `${API}/journal/month`
const statuses = ['queued', 'running', 'existing', 'saved', 'stopped', 'incomplete', 'failed']
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function checkedBatch(batch) {
  if (batch === null) return null
  if (!batch?.id || !isMonthKey(batch.month) || typeof batch.running !== 'boolean' ||
      !batch.days || !Object.entries(batch.days).every(([day, status]) =>
        isDateKey(day) && day.startsWith(batch.month) && statuses.includes(status))) {
    throw new Error('Invalid progress')
  }
  return batch
}

function BatchStatus({ batch, pending, onStop, onDismiss }) {
  const days = Object.keys(batch.days)
  const group = (status) => days.filter((date) => batch.days[date] === status)
  const dates = (status) => group(status).map((day) => shortDate.format(new Date(day))).join(', ')
  const queued = group('queued').length
  const processed = days.length - queued - group('running').length - group('stopped').length
  const done = group('stopped').length ? 'Stopped' : 'Finished'
  return <div className="jh-month-panel">
    <div className="jh-month-copy" role="status">
      <strong>{formatMonth(batch.month)} · {batch.running
        ? `${processed} of ${days.length} checked`
        : done} · {group('saved').length} saved</strong>
      {batch.running && <progress aria-label="Days checked" value={processed} max={days.length} />}
      {batch.running && <p>{dates('running') ? `Generating for ${dates('running')}…` : 'Preparing next session…'} You can leave this page.</p>}
      {group('existing').length > 0 && <p>Already saved for {dates('existing')}.</p>}
      {group('incomplete').length > 0 && <p>Skipped {dates('incomplete')} due to incomplete session data.</p>}
      {group('failed').length > 0 && <p className="jh-error">Generation failed for {dates('failed')}. You can retry missing journals later.</p>}
      {group('stopped').length > 0 && <p>{group('stopped').length} skipped by request.</p>}
    </div>
    {batch.running ? queued > 0 &&
      <button type="button" className="jh-button" onClick={onStop} disabled={pending}>Stop remaining</button> :
      <button type="button" className="jh-button" onClick={onDismiss}>Dismiss</button>}
  </div>
}

export default function JournalMonth({ month, disabled, onProcessed }) {
  const [batch, setBatch] = useState(null)
  const [preview, setPreview] = useState(null)
  const [pending, setPending] = useState('')
  const [dismissed, setDismissed] = useState(null)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    if (pending || preview) return
    const controller = new AbortController()
    const { signal } = controller
    let timer
    async function refresh() {
      let delay = 3000
      try {
        const response = await fetch(endpoint, { signal })
        if (!response.ok) throw new Error()
        const latest = checkedBatch((await response.json()).batch)
        if (signal.aborted) return
        setBatch(latest)
        setOffline(false)
        if (!latest?.running) delay = 30000
      } catch {
        if (!signal.aborted) setOffline(true)
      }
      if (!signal.aborted) timer = setTimeout(refresh, delay)
    }
    refresh()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [pending, preview])

  useEffect(() => {
    if (!batch) return
    const saved = Object.values(batch.days).filter((status) => status === 'saved' || status === 'existing').length
    if (saved) onProcessed(`${batch.id}:${saved}`)
  }, [batch, onProcessed])

  async function checkMonth() {
    setPending('preview')
    setError('')
    try {
      const response = await fetch(`${endpoint}?month=${month}`)
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (data.month !== month || !Array.isArray(data.dates) ||
          !data.dates.every((day) => isDateKey(day) && day.startsWith(month))) throw new Error()
      const latest = checkedBatch(data.batch)
      setBatch(latest)
      setOffline(false)
      if (!latest?.running) setPreview(data.dates)
    } catch {
      setError('Couldn’t check missing dates. Try again.')
    } finally {
      setPending('')
    }
  }

  async function submit(stop = false) {
    setPending(stop ? 'stop' : 'start')
    setError('')
    try {
      const response = await fetch(stop ? `${endpoint}/${batch.id}/stop` : endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: stop ? undefined : JSON.stringify({ month, dates: preview }),
      })
      const data = await response.json()
      if (response.status === 409) {
        setError(data.detail)
      } else {
        if (!response.ok) throw new Error()
        setBatch(checkedBatch(data))
      }
    } catch {
      setError('Couldn’t confirm this request. Check progress before trying again.')
    } finally {
      setPreview(null)
      setPending('')
    }
  }

  const count = preview?.length
  const showResult = batch && batch.month === month && batch.id !== dismissed
  return <>
    {!batch?.running && !preview && <button type="button" className="jh-button jh-month-action jh-month-primary"
      onClick={checkMonth} disabled={disabled || Boolean(pending)}>
      {pending === 'preview' ? 'Checking dates…' : 'Generate missing journals'}
    </button>}
    {preview && <div className="jh-month-panel">
      <div className="jh-month-copy" role="status">
        <strong>{formatMonth(month)} · {count ? `${count} missing ${count === 1 ? 'session' : 'sessions'}` : 'No missing days to generate'}</strong>
        {count > 0 ? <>
          <p>Save a EUR/USD four-factor journal for each empty date with six completed H4 candles. Existing entries stay unchanged.</p>
          <p>No OpenAI credits used. You can generate a summary in each saved journal.</p>
        </> : <p>Only missing sessions after the 5 p.m. New York close qualify. Market holidays are skipped.</p>}
      </div>
      <div className="jh-month-controls">
        <button type="button" className="jh-button" onClick={() => setPreview(null)} disabled={Boolean(pending)}>{count ? 'Cancel' : 'Close'}</button>
        {count > 0 && <button type="button" className="jh-button jh-month-primary" onClick={() => submit()}
          disabled={disabled || Boolean(pending)}>{pending ? 'Starting…' : 'Generate & save'}</button>}
      </div>
    </div>}
    {!preview && (batch?.running || showResult) && <BatchStatus batch={batch} pending={Boolean(pending)}
      onStop={() => submit(true)} onDismiss={() => setDismissed(batch.id)} />}
    {(error || offline) && <p role="alert" className="jh-error">{error || 'Progress unavailable. Reconnecting…'}</p>}
  </>
}
