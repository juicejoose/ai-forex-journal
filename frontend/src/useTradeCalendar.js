import { useEffect, useState } from 'react'
import { API } from './api.js'
import { validCalendar } from './tradeEvents.js'

export default function useTradeCalendar(active) {
  const [data,setData] = useState(null)
  const [error,setError] = useState('')
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let loading = false
    async function refresh() {
      if (loading || document.hidden) return
      loading = true
      try {
        const response = await fetch(API + '/economic-events', {signal:controller.signal,cache:'no-store'})
        if (!response.ok) throw new Error()
        const value = await response.json()
        if (!validCalendar(value)) throw new Error()
        if (!controller.signal.aborted) { setData(value); setError('') }
      } catch {
        if (!controller.signal.aborted) setError('Calendar refresh unavailable.')
      } finally { loading = false }
    }
    refresh()
    const timer = setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange',refresh) }
  },[active])
  return {data,error}
}
