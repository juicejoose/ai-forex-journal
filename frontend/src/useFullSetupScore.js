import { useEffect, useState } from 'react'
import { API } from './api.js'
import { validFullSetupScore } from './setupEvaluation.js'

// SetupReview is keyed by version ID. Only older snapshots require a reconstruction.
export default function useFullSetupScore({ id, snapshot }, active) {
  const [result, setResult] = useState(null)
  const stored = snapshot.full_setup_score
  useEffect(() => {
    if (!active || stored || result) return
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 90000)
    let disposed = false
    async function load() {
      try {
        const response = await fetch(API + '/setup-snapshots/' + id + '/full-score', {
          signal: controller.signal, cache: 'no-store',
        })
        const data = await response.json().catch(() => null)
        if (!response.ok || !validFullSetupScore(data, snapshot)) {
          throw new Error(typeof data?.detail === 'string' ? data.detail : 'Full setup score unavailable.')
        }
        if (!disposed) setResult({ data })
      } catch (error) {
        if (!disposed) setResult({ error: error.name === 'AbortError' ? 'Score request timed out.' : error.message })
      } finally {
        clearTimeout(timeout)
      }
    }
    load()
    return () => { disposed = true; clearTimeout(timeout); controller.abort() }
  }, [id, snapshot, active, stored, result])
  if (stored) return validFullSetupScore(stored, snapshot) ? { data: stored } : { error: 'Saved score does not match the captured candles.' }
  return { ...result, reconstructed: true, retry: () => setResult(null) }
}
