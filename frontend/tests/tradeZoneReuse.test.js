import test from 'node:test'
import assert from 'node:assert/strict'
import { zoneSources, zoneCopyOptions, copySetupZones } from '../src/setupZoneReuse.js'
import { tradeZoneChoices, tradeCopyAvailable, tradeCopyCutoff, tradePickerTime, zoneDraft } from '../src/tradeZones.js'
import { blankTrade, tradeRequest, tradeEditRequest } from '../src/tradeLog.js'
import { coachRequest } from '../src/tradeCoach.js'

const entryAt = '2026-11-03T14:00:00Z'
const now = Date.parse('2026-11-05T16:00:00Z')
const form = { ...blankTrade(), entryAt, entryPrice:'1.12100', reason:'Testing prior support.' }
const floor = {
  label:'Floor', kind:'support', timeframe:'D1', lower:'1.12000', upper:'1.12050', critical:true,
  origin_at:'2026-11-01T01:30:46.123456-05:00', observed_at:'2026-11-02T07:15:45.987654Z',
}
const high = { label:'High', kind:'resistance', timeframe:'W1', lower:'1.13', upper:'1.135' }
const source = { id:'earlier', cutoff_at:'2026-11-02T10:00:00Z', zones:[floor, high] }

test('new entries use the fill time, edits use now or the exit, and missing or future dates cannot open sources', () => {
  const freeze = (editing, entry, exit) => tradePickerTime(tradeCopyCutoff(editing, entry, exit), now)
  assert.equal(Date.parse(freeze(false, entryAt)), Date.parse(entryAt))
  assert.equal(Date.parse(freeze(true, entryAt)), now)
  assert.equal(Date.parse(freeze(true, entryAt, '2026-11-04T09:30-05:00')), Date.parse('2026-11-04T14:30Z'))
  assert.equal(freeze(false, ''), null)
  assert.equal(freeze(true, entryAt, ''), null)
  assert.equal(freeze(false, '2026-11-08T12:00Z'), null)
})

test('trades and setups supply editable entry levels without carrying over roles, scores or history', () => {
  const enriched = { ...source, zones:[{ ...floor, id:'Z1', role_history:{role:'resistance'},
    patterns:{}, history:{}, score:3 }, high] }
  const entryZones = copySetupZones(enriched, [], [0,1])
  const payload = tradeRequest({ ...form, entryZones }, now)
  assert.deepEqual(payload.entry_zones, [floor, { ...high, origin_at:null }])
  assert.equal(payload.setup_id, null)
  assert.equal(tradeZoneChoices([], [], entryZones)[0].originAt, floor.origin_at)
  entryZones[0].label = 'New floor'
  entryZones[0].critical = false
  assert.equal(enriched.zones[0].label, 'Floor')
  assert.equal(enriched.zones[0].critical, true)
  assert.equal(tradeRequest({ ...form, entryZones }, now).entry_zones[0].critical, undefined)
})

test('linked, active corrected and review levels share names, duplicate checks and eight slots', () => {
  const extra = { ...high, label:'Low', upper:'1.14' }
  const active = tradeZoneChoices([floor], [null, zoneDraft(high)], [zoneDraft(extra)])
  const newZone = { ...floor, label:'LOW', lower:'1.11995' }
  const other = { ...source, zones:[{ ...floor, label:'Old' }, high, extra, newZone] }
  assert.deepEqual(zoneCopyOptions(other, active).map(z => z.duplicate), [true,true,true,false])
  const copies = copySetupZones(other, active, [0,1,2,3]).slice(active.length)
  assert.deepEqual(copies.map(z => z.label), ['LOW (2)'])
  const existing = [...active, ...Array.from({ length:5 }, (_, i) => ({ ...high, label:'Level ' + i }))]
  assert.throws(() => copySetupZones(other, existing, [3]), /eight/)
})

test('the picker omits the current trade, later sources and individual levels unavailable at entry', () => {
  const future = '2026-11-03T14:00:01Z'
  const mixed = { ...source, zones:[floor, ...['origin_at', 'observed_at', 'available_at']
    .map(field => ({ ...high, [field]:future }))] }
  const sources = zoneSources([source, { ...source, cutoff_at:future, id:'later' },
    { ...mixed, id:'other' }, { ...source, id:'empty', zones:[] }], entryAt, source.id)
  assert.deepEqual(sources, [{ ...source, id:'other', zones:[floor] }])
  assert.equal(mixed.zones.length, 4)
})

test('moving entry earlier hides and prevents saving later copies, including levels without an origin', () => {
  for (const available_at of [undefined, entryAt]) {
    const entryZones = copySetupZones({ ...source, zones:[{ ...high, available_at }] }, [], [0])
    const boundary = Date.parse(available_at ?? source.cutoff_at)
    const [level] = tradeZoneChoices([], [], entryZones)
    assert.equal(tradeCopyAvailable(level, boundary), true)
    assert.equal(tradeCopyAvailable(level, boundary - 1), false)
    const earlier = new Date(boundary - 1).toISOString()
    assert.throws(() => tradeRequest({ ...form, entryZones, entryAt:earlier }, now), /unavailable/)
    assert.deepEqual(tradeRequest({ ...form, entryZones }, now).entry_zones, [{ ...high, origin_at:null }])
  }
})

test('edit copies only add review zones and respect the full exit time', () => {
  const record = { revision:2, entry:{ entry_at:entryAt }, context:{ entry_zones:[high] } }
  const available_at = '2026-11-04T13:00:00Z'
  const reviewZones = copySetupZones({ ...source, zones:[{ ...floor, available_at }] }, [], [0])
  const draft = { ...form, reviewZones, zonesEdited:true }
  const open = tradeEditRequest(record, draft, null, now)
  assert.deepEqual(open.review_zones, [floor])
  assert.equal(open.entry_zone_corrections, undefined)
  assert.equal(open.entry.entry_zones, undefined)
  const closed = { ...record, exit:{ exit_at:available_at } }
  const exit = { price:'1.12', at:available_at, notes:'' }
  assert.deepEqual(tradeEditRequest(closed, draft, exit, now).review_zones, [floor])
  assert.throws(() => tradeEditRequest(closed, draft, { ...exit, at:'2026-11-04T12:59:00Z' }, now), /exit time/)
})

test('custom coach review copies apply only when the saved-zone option is off', () => {
  const zones = copySetupZones(source, [], [0])
  const draft = { zones, observations:'Review a previous floor.', inherit:false }
  assert.deepEqual(coachRequest(draft, now).zones, [floor])
  assert.equal(coachRequest({ ...draft, inherit:true }, now).zones, null)
})
