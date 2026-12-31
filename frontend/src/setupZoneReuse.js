import { savedZoneForm, setupZoneOrigin } from './setupEvaluation.js'

export function zoneSources(items, cutoffAt, editingId) {
  const cutoff = Date.parse(cutoffAt)
  return items.flatMap(item => {
    if (item.id === editingId || !item.zones?.length || !(Date.parse(item.cutoff_at) <= cutoff)) return []
    const zones = item.zones.filter(zone => [zone.available_at, zone.origin_at, zone.observed_at]
      .every(stamp => !stamp || Date.parse(stamp) <= cutoff))
    return zones.length ? [{ ...item, zones }] : []
  })
}

export function zoneCopyOptions(source, existing) {
  const names = new Set(existing.map(zone => zone.label.trim().toLowerCase()))
  return source.zones.map(zone => {
    const duplicate = existing.some(other =>
      other.kind === zone.kind && other.timeframe === (zone.timeframe ?? 'H4') &&
      Number(other.lower) === Number(zone.lower) && Number(other.upper) === Number(zone.upper) &&
      (zone.origin_at ? Date.parse(setupZoneOrigin(other)) === Date.parse(zone.origin_at) : !other.originAt))
    let label = zone.label.trim()
    for (let i = 2; !duplicate && names.has(label.toLowerCase()); i++) {
      const suffix = ` (${i})`
      label = zone.label.trim().slice(0, 80 - suffix.length).trimEnd() + suffix
    }
    if (!duplicate) names.add(label.toLowerCase())
    return { zone, label, duplicate }
  })
}

export function copySetupZones(source, existing, selected) {
  const additions = zoneCopyOptions(source, existing)
    .filter(({ duplicate }, index) => !duplicate && selected.includes(index))
    .map(({ zone, label }) => ({
      ...savedZoneForm(zone, crypto.randomUUID()), label,
      copiedFromCutoff: Date.parse(zone.available_at) > Date.parse(source.cutoff_at) ? zone.available_at : source.cutoff_at,
    }))
  if (existing.length + additions.length > 8) throw new Error('You can use up to eight zones.')
  return [...existing, ...additions]
}
