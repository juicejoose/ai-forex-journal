import { localInputTime } from './setupDrawing.js'

export function tradeZoneGroups(context) {
  return {
    setup: context?.setup?.snapshot?.zones ?? [],
    entry: (context?.entry_zone_corrections ?? context?.entry_zones ?? []).filter(Boolean),
    edits: context?.review_zones ?? [],
  }
}

export function savedTradeZones(context) {
  return Object.values(tradeZoneGroups(context)).flat()
}

export function zoneDraft(zone) {
  return zone && {key:crypto.randomUUID(), label:zone.label, kind:zone.kind,
    ...(zone.critical ? {critical:true} : {}),
    lower:String(zone.lower), upper:String(zone.upper), timeframe:zone.timeframe,
    originAt:zone.origin_at ? localInputTime(zone.origin_at) : '', original:zone}
}

export function zoneDrafts(zones) {
  return zones.map(zoneDraft)
}

export function chartZones(zones) {
  return zones.map(zone => ({...zone, originAt:zone.origin_at ?? ''}))
}

// A linked setup can carry older history. Only the current timeline supplies trade observations.
export function tradeZoneSelection(saved, history, zoneId) {
  const zones = Array.isArray(history?.zones) && history.zones.length === saved.length &&
    history.zones.every((zone, i) => zone.label === saved[i].label && zone.history?.status)
    ? history.zones : []
  const selectedZone = zones.find(zone => zone.id === zoneId) ?? zones[0]
  const allSelected = zones.length > 1 && zoneId === 'all'
  const visible = allSelected ? zones : selectedZone ? [selectedZone] : saved
  return {
    zones, selectedZone, allSelected,
    bands: chartZones(visible),
    overlays: selectedZone ? visible.filter(zone => zone.history?.coverage_start) : [],
  }
}

function zoneInput(z, cutoff, cutoffLabel) {
  const lower=z.lower.trim(),upper=z.upper.trim()
  if(!z.label.trim() || !/^\d+(\.\d{1,5})?$/.test(lower) || !/^\d+(\.\d{1,5})?$/.test(upper) || Number(lower)<=0 || Number(upper)>100 || Number(lower)>Number(upper)) throw new Error('Each zone needs a name and positive lower/upper prices in order, with up to five decimals.')
  const origin=z.originAt ? new Date(z.originAt) : null
  if(origin && (!Number.isFinite(origin.getTime()) || origin.getTime()>cutoff)) throw new Error('Choose a valid zone origin at or before the ' + cutoffLabel + '.')
  return {label:z.label.trim(),kind:z.kind,lower,upper,timeframe:z.timeframe,origin_at:origin?.toISOString() ?? null,
    ...(z.critical ? {critical:true} : {})}
}

function validateLabels(zones) {
  const labels = zones.map(z => z.label.trim().toLowerCase())
  if (labels.length > 8 || new Set(labels).size !== labels.length) throw new Error('Use at most eight zones with distinct names, including any linked setup zones.')
}

export function zoneInputs(drafts, cutoff, cutoffLabel, linkedZones = []) {
  const zones = drafts.map(z => zoneInput({...z, originAt:draftOrigin(z)}, cutoff, cutoffLabel))
  validateLabels([...linkedZones, ...zones])
  return zones
}

export function draftOrigin(draft) {
  const saved = draft.pickedOrigin ?? draft.original?.origin_at
  return saved && draft.originAt === localInputTime(saved) ? saved : draft.originAt
}

function editedZone(draft, cutoff, label) {
  if (!draft) return null
  const originAt = draftOrigin(draft)
  const zone = zoneInput({...draft, originAt}, cutoff, label)
  if (originAt && originAt === draft.original?.origin_at) zone.origin_at = originAt
  if (draft.original?.observed_at) zone.observed_at = draft.original.observed_at
  return zone
}

export function tradeZoneEdits(context, form, entryAt, now) {
  const changes = {}
  if (!form.entryZonesEdited && !form.zonesEdited) return changes
  const {setup, entry, edits} = tradeZoneGroups(context)
  if (form.entryZonesEdited) {
    // Preserve the slot of a removed zone so it can be restored by its original index.
    changes.entry_zone_corrections = form.entryZoneCorrections.map(z => editedZone(z, Date.parse(entryAt), 'entry time'))
  }
  if (form.zonesEdited) changes.review_zones = form.reviewZones.map(z => editedZone(z, now, 'edit time'))
  validateLabels([...setup, ...(changes.entry_zone_corrections ?? entry).filter(Boolean), ...(changes.review_zones ?? edits)])
  return changes
}
