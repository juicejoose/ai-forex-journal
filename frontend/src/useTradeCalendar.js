import { useEffect, useState } from 'react'
import { API } from './api.js'
import { validCalendar } from './tradeEvents.js'

export default function useTradeCalendar(active, refreshKey = 0) {
  const [data,setData] = useState(null)
  const [error,setError] = useState('')
  useEffect(() => {
    if (!active) return
    let controller, disposed = false, loading = false
    async function refresh() {
      if (disposed || loading || document.hidden) return
      loading = true
      controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 30000)
      try {
        const response = await fetch(API + '/economic-events', {signal:controller.signal,cache:'no-store'})
        if (!response.ok) throw new Error()
        const value = await response.json()
        if (!validCalendar(value)) throw new Error()
        if (!disposed) { setData(value); setError('') }
      } catch {
        if (!disposed) setError('Calendar refresh unavailable.')
      } finally { clearTimeout(timeout); loading = false }
    }
    refresh()
    const timer = setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
    return () => { disposed = true; controller?.abort(); clearInterval(timer); document.removeEventListener('visibilitychange',refresh) }
  },[active, refreshKey])
  return {data,error}
}
