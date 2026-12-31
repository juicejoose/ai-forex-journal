import test from 'node:test'
import assert from 'node:assert/strict'
import { setupChartZones, setupEditForm, setupEditRequest, setupRequest, setupZoneCutoff } from '../src/setupEvaluation.js'
import { copySetupZones, zoneCopyOptions, zoneSources } from '../src/setupZoneReuse.js'
import { zoneDrafts, tradeZoneEdits, zoneInputs } from '../src/tradeZones.js'

const cutoff = '2026-11-03T22:00:00Z'
const source = {
  id: 'other', cutoff_at: '2026-11-02T15:00:00-05:00',
  zones: [
    { label: 'Low', kind: 'support', timeframe: 'W1', lower: '1.12500', upper: '1.12550',
      origin_at: '2026-11-01T06:30:24.123456Z', observed_at: '2026-11-02T09:00:00Z' },
    { label: 'High', kind: 'resistance', timeframe: 'D1', lower: '1.13000', upper: '1.13000' },
  ],
}
const draft = () => setupEditForm({ entry: { direction: 'long', title: 'Independent setup', zones: [] } })

test('trade lookups use a timezone-aware historical cutoff and preserve the frozen cutoff exactly', () => {
  const local = '2026-11-03T09:30'
  assert.equal(setupZoneCutoff(null, 'historical', local), new Date(local).toISOString())
  assert.equal(setupZoneCutoff(null, 'historical', ''), null)
  assert.equal(setupZoneCutoff(null, 'live', local), null)
  const snapshot = { cutoff_at:'2026-11-01T01:30:15.123456-05:00' }
  assert.equal(setupZoneCutoff(snapshot, 'live', local), snapshot.cutoff_at)
})

test('new and edited setups can copy a trade zone once its edit is available, without copying trade evidence', () => {
  const level = { ...source.zones[0], critical:true }
  const trade = { id:'trade', cutoff_at:source.cutoff_at, zones:[
    { ...level, available_at:cutoff, role_history:{role:'resistance'}, patterns:{}, history:{}, score:3 },
    { ...source.zones[1], available_at:'2026-11-04T00:00Z' },
  ] }
  const earlier = '2026-11-03T21:59:59Z'
  assert.deepEqual(zoneSources([trade], earlier, null), [])
  const [eligible] = zoneSources([trade], cutoff, null)
  assert.equal(eligible.zones.length, 1)
  const form = draft()
  form.zones = copySetupZones(eligible, [], [0])
  const preview = { id:'preview', selection:{ mode:'live', as_of:null, include_quote:false }, snapshot:{ cutoff_at:cutoff } }
  assert.deepEqual(setupRequest({ ...form, mode:'live', includeQuote:false }, 'new', preview).zones, [level])
  assert.deepEqual(setupEditRequest(form, 'edit', cutoff).zones, [level])
  assert.equal(setupChartZones(form.zones, cutoff)[0].originAt, level.origin_at)
  assert.deepEqual(setupChartZones(form.zones, earlier), [])
  assert.throws(() => setupEditRequest(form, 'edit', earlier), /later setup or trade/)
})

test('a critical designation survives copying, trade review and edits, and can be cleared independently', () => {
  const critical = structuredClone(source)
  critical.zones[0].critical = true
  const form = draft()
  form.zones = copySetupZones(critical, [], [0])
  assert.equal(setupEditRequest(form, 'edit', cutoff).zones[0].critical, true)
  form.zones[0].critical = false
  assert.equal('critical' in setupEditRequest(form, 'edit', cutoff).zones[0], false)
  const context = { entry_zones: critical.zones }
  const edits = { entryZonesEdited: true, entryZoneCorrections: zoneDrafts(critical.zones) }
  assert.equal(zoneInputs(edits.entryZoneCorrections, Date.parse(cutoff), 'entry')[0].critical, true)
  edits.entryZoneCorrections[0].critical = false
  edits.entryZoneCorrections[1].critical = true
  const updated = tradeZoneEdits(context, edits, cutoff, Date.parse(cutoff)).entry_zone_corrections
  assert.equal('critical' in updated[0], false)
  assert.equal(updated[1].critical, true)
  assert.equal(critical.zones[0].critical, true)
})

test('reuse shows only other setups with zones at or before the current cutoff', () => {
  const items = [source, { ...source, id: 'editing' }, { ...source, id: 'future', cutoff_at: cutoff },
    { ...source, id: 'empty', zones: [] }, { ...source, id: 'bad', cutoff_at: 'invalid' }]
  assert.deepEqual(zoneSources(items, '2026-11-02T20:00:00Z', 'editing'), [source])
  assert.deepEqual(zoneSources(items, '', null), [])
})

test('selected levels append as independent editable copies without scores, patterns or history', () => {
  const form = draft()
  const enriched = structuredClone(source)
  Object.assign(enriched.zones[0], { id: 'Z9', history: { events: ['unknown'] }, patterns: {}, price_position: 'above' })
  const high = copySetupZones(source, [], [1])
  form.zones = copySetupZones(enriched, high, [0])
  assert.equal(form.zones.length, 2)
  assert.notEqual(form.zones[0].key, form.zones[1].key)
  assert.deepEqual(setupEditRequest(form, 'test', cutoff).zones, [source.zones[1], source.zones[0]])
  assert.equal('history' in form.zones[1], false)
  assert.equal(setupChartZones(form.zones, cutoff)[1].originAt, source.zones[0].origin_at)
  form.zones[1].label = 'My correction'
  form.zones[1].lower = '1.12400'
  const captured = setupRequest({ ...form, mode: 'live', includeQuote: false }, 'new', {
    id: 'preview', selection: { mode: 'live', as_of: null, include_quote: false }, snapshot: { cutoff_at: cutoff },
  })
  assert.equal(captured.title, 'Independent setup')
  assert.equal(captured.zones[1].lower, '1.12400')
  assert.equal(enriched.zones[0].lower, '1.12500')
  assert.equal(enriched.zones[0].label, 'Low')
  assert.equal(high.length, 1)
})

test('duplicate prices with the same type, timeframe and origin are skipped and names stay distinct', () => {
  const existing = [{ ...source.zones[1], label: 'Another name', lower: '1.13', upper: '1.130' },
    { ...source.zones[1], label: 'LOW', lower: '1.11', upper: '1.12' }]
  const options = zoneCopyOptions(source, existing)
  assert.equal(options[1].duplicate, true)
  assert.equal(options[0].label, 'Low (2)')
  const copied = copySetupZones(source, existing, [0, 1])
  assert.equal(copied.length, 3)
  assert.equal(copied[2].label, 'Low (2)')
  assert.deepEqual(copySetupZones(source, copied, [0, 1]), copied)
})

test('copying respects the eight-zone maximum without silently replacing other zones', () => {
  const existing = Array.from({ length: 7 }, (_, i) => ({ label: 'Band ' + i, lower: '1', upper: '2' }))
  assert.throws(() => copySetupZones(source, existing, [0, 1]), /eight/)
  assert.equal(existing.length, 7)
  assert.equal(copySetupZones(source, existing, [1]).length, 8)
})

test('moving a cutoff earlier prevents a copied zone from leaking into an earlier evaluation', () => {
  const form = draft()
  form.zones = copySetupZones(source, [], [1])
  assert.equal(setupChartZones(form.zones, '2026-11-02T19:59:59Z').length, 0)
  assert.equal(setupChartZones(form.zones, '2026-11-02T20:00:00Z').length, 1)
  assert.throws(() => setupEditRequest(form, 'test', '2026-11-02T19:59:59Z'), /later setup/)
  form.zones[0].observedAt = '2026-11-04T00:00:00Z'
  assert.throws(() => setupEditRequest(form, 'test', cutoff), /observation/)
})
