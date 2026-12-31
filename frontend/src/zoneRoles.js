const names = { support: 'Support', resistance: 'Resistance' }
const states = { original: 'Original', potential: 'Potential', confirmed: 'Confirmed', reclaimed: 'Reclaimed' }

// Use only the state saved by Python. Original zone kinds and pattern matches stay separate.
export function savedRole(zone) {
  const data = zone?.role_history
  return data?.version === 'zone_roles_v1' && data.original_role === zone.kind &&
    ['covered', 'partial_history', 'insufficient_data'].includes(data.status) ? data : null
}

export function roleHistoryRows(data) {
  // Full chart history and bounded AI context each describe their own saved window.
  const events = data.events ?? data.recent_events ?? []
  const total = data.event_count ?? events.length
  return { events: [...events].reverse(), total }
}

export function roleNote(data) {
  if (data.state === 'unknown') return 'The available H4 history cannot establish a role.'
  if (data.state === 'potential') {
    const bars = data.bars_since_break
    if (bars >= 6) return `${bars} H4 candles since the break. A later hold can still confirm the role until price reclaims the zone.`
    const progress = Number.isInteger(bars) ? ` · ${bars} of 6 H4 candles observed` : ''
    return `Watching for a held retest${progress}. A close back through the full zone restores the prior role.`
  }
  if (data.state === 'confirmed') return 'A held retest established this role under your H4 rules.'
  if (data.state === 'reclaimed') return 'Price closed back through the full zone before a retest held.'
  return 'No role change recorded in this window.'
}

export function roleLabel(value) {
  const { state, role } = value ?? {}
  return Object.hasOwn(states, state) && Object.hasOwn(names, role)
    ? states[state] + ' ' + role : 'Role unknown'
}

export function roleEventLabel({ kind, role }) {
  if (kind === 'gap') return 'Data gap'
  if (!Object.hasOwn(names, role)) return 'Role unknown'
  switch (kind) {
    case 'break': return role === 'resistance' ? 'Break below support' : 'Break above resistance'
    case 'held_retest': return 'Held retest'
    case 'late_retest': return 'Late retest'
    case 'rejection': return names[role] + ' rejection'
    case 'reclaim': return names[role] + ' reclaimed'
    default: return 'Role observation'
  }
}
