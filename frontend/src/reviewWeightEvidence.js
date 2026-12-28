import { componentReading, signedPoints } from './assessmentWeighting.js'

// The net is market-relative. Python has already signed the contribution for
// the proposed side and rounded the applied weight. Never reconstruct either.
export function weightReading(part) {
  if (part.candle_count === 0) return '0 closes · Empty period · Weight redistributed'
  if (part.candle_count > 0) {
    const count = part.candle_count
    const period = count === 1 ? '1 close · Net' : count + ' closes · Average net'
    return period + ' ' + (Number.isFinite(part.net_score) ? signedPoints(Number(part.net_score.toFixed(3))) : 'unavailable')
  }
  const reading = componentReading(part) ?? 'Unavailable'
  if (part.key === 'zones' && Array.isArray(part.fact_ids) && part.fact_ids.length) {
    return reading + ' · ' + part.fact_ids.join(', ')
  }
  return reading
}

export function overrideResult({ overrides, limitation }) {
  if (limitation) return 'No weighted score was available to adjust.'
  if (!overrides.triggers.length) return 'No rule matched. The verdict stands.'
  if (!overrides.one_step) return 'A rule matched, but the baseline was ineligible for a downgrade.'
  const effect = overrides.severity === 'cap' ? 'Capped at Mixed evidence.' : 'Lowered one level.'
  return effect + (overrides.triggers.length > 1 ? ' Only the strongest rule applied.' : '')
}
