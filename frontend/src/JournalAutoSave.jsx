import { useEffect, useState } from 'react'
import { API } from './api.js'
import { isDateKey } from './journalCalendar.js'

const endpoint = `${API}/journal/auto-save`
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const day = (date) => shortDate.format(new Date(`${date}T12:00:00Z`))
const retryTime = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York',
})

async function requestSchedule(options) {
  const response = await fetch(endpoint, options)
  if (!response.ok) throw new Error('Schedule unavailable')
  const data = await response.json()
  if (typeof data?.enabled !== 'boolean' || (data.enabled && !isDateKey(data.next_date)) ||
      (data.last_date != null && !isDateKey(data.last_date)) ||
      (data.retry_at != null && !Number.isFinite(Date.parse(data.retry_at)))) {
    throw new Error('Invalid schedule')
  }
  return data
}

function ScheduleStatus({ schedule }) {
  if (!schedule) return 'Checking schedule…'
  if (!schedule.enabled) return 'Off'
  const next = day(schedule.next_date)
  if (schedule.running) return `Preparing ${next}…`
  if (schedule.retry_at) return `Retrying ${next} at ${retryTime.format(new Date(schedule.retry_at))} NY`
  const last = schedule.last_date && day(schedule.last_date)
  return <>
    {schedule.last_status === 'saved' && `Saved ${last} · `}
    {schedule.last_status === 'existing' && `${last} already saved · `}
    {schedule.last_status === 'closed' && `${last} market closed · `}
    {schedule.last_status === 'incomplete' && <span className="jh-error">{last} skipped, incomplete data · </span>}
    {schedule.last_status === 'failed' && <span className="jh-error">{last} failed, generate manually · </span>}
    Next {next}
  </>
}

export default function JournalAutoSave({ active, onProcessed }) {
  const [schedule, setSchedule] = useState(null)
  const [saving, setSaving] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)

  useEffect(() => {
    if (!active || saving) return
    const controller = new AbortController()
    const { signal } = controller
    let loading = false
    async function refresh() {
      if (document.hidden || loading) return
      loading = true
      try {
        const data = await requestSchedule({ signal })
        if (signal.aborted) return
        setSchedule(data)
        setLoadFailed(false)
        onProcessed(data.last_date ?? '')
      } catch {
        if (!signal.aborted) setLoadFailed(true)
      } finally {
        loading = false
      }
    }
    refresh()
    const timer = setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [active, saving, onProcessed])

  async function changeSchedule(event) {
    const enabled = event.target.checked
    setSaving(true)
    setSaveFailed(false)
    try {
      const data = await requestSchedule({
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
      })
      setSchedule(data)
      onProcessed(data.last_date ?? '')
    } catch {
      setSaveFailed(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="jh-auto">
      <div>
        <label>
          <input type="checkbox" role="switch" checked={schedule?.enabled ?? false}
            disabled={!schedule || saving || loadFailed} onChange={changeSchedule} aria-describedby="auto-save-info" />
          Auto-save session journals
        </label>
        <p id="auto-save-info">EUR/USD · Four-factor review after 5 p.m. New York on trading days. AI summaries are optional and use credits only when requested.</p>
      </div>
      <div role="status">
        {loadFailed ? <span className="jh-error">Schedule unavailable. Retrying…</span> :
          saving ? 'Updating…' : <ScheduleStatus schedule={schedule} />}
        {saveFailed && <p className="jh-error">Couldn’t confirm the change. Check the switch and try again.</p>}
      </div>
    </div>
  )
}
