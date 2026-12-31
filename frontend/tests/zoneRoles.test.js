import assert from 'node:assert/strict'
import test from 'node:test'
import { capturedZoneMatch, tradeZoneReading } from '../src/reviewZoneComparison.js'
import { roleEventLabel, roleHistoryRows, roleLabel, roleNote, savedRole } from '../src/zoneRoles.js'

const breakEvent = { id: 'Z1-R1', state: 'potential', kind: 'break', role: 'resistance', bars_since_break: 0 }
const held = { id: 'Z1-R2', state: 'confirmed', kind: 'late_retest', role: 'resistance', bars_since_break: 8 }
const history = { version: 'zone_roles_v1', status: 'covered', original_role: 'support',
  state: held.state, role: held.role, events: [breakEvent, held] }

test('the card displays the saved role independently of its original zone label', () => {
  const zone = { kind: 'support', role_history: history }
  assert.equal(roleLabel(savedRole(zone)), 'Confirmed resistance')
  assert.equal(roleLabel({ state: 'original', role: 'support' }), 'Original support')
  assert.equal(roleLabel(breakEvent), 'Potential resistance')
  assert.equal(roleLabel({ state: 'reclaimed', role: 'support' }), 'Reclaimed support')
  assert.equal(roleLabel({ state: 'unknown', role: null }), 'Role unknown')
  assert.equal(zone.kind, 'support')
})

test('older snapshots, missing origins and mismatched roles never borrow a current status', () => {
  assert.equal(savedRole({ kind: 'support' }), null)
  for (const patch of [{ version: 'unknown' }, { status: 'not_requested' }, { status: 'no_completed_candles' },
    { original_role: 'resistance' }]) {
    assert.equal(savedRole({ kind: 'support', role_history: { ...history, ...patch } }), null)
  }
  const partial = { ...history, role: null, state: 'unknown', status: 'partial_history' }
  assert.equal(roleLabel(savedRole({ kind: 'support', role_history: partial })), 'Role unknown')
})

test('a pending switch stays potential after six H4 closes and distinguishes late holds and reclaims', () => {
  for (const [role, broken, heading] of [['support', 'Break above resistance', 'Support'],
    ['resistance', 'Break below support', 'Resistance']]) {
    assert.equal(roleEventLabel({ kind: 'break', role }), broken)
    assert.equal(roleEventLabel({ kind: 'held_retest', role }), 'Held retest')
    assert.equal(roleEventLabel({ kind: 'late_retest', role }), 'Late retest')
    assert.equal(roleEventLabel({ kind: 'reclaim', role }), heading + ' reclaimed')
    assert.equal(roleEventLabel({ kind: 'rejection', role }), heading + ' rejection')
  }
  assert.equal(roleEventLabel({ kind: 'gap', role: null }), 'Data gap')
  assert.match(roleNote({ ...breakEvent, bars_since_break: 5 }), /Watching/)
  assert.match(roleNote({ ...breakEvent, bars_since_break: 6 }), /later hold/)
  assert.match(roleNote({ ...breakEvent, bars_since_break: 21 }), /later hold/)
})

test('chart and AI views use their own newest-first histories without modifying the saved evidence', () => {
  const summary = { recent_events: [held], event_count: 2, at_boundary: breakEvent }
  assert.deepEqual(roleHistoryRows(history), { events: [held, breakEvent], total: 2 })
  assert.deepEqual(roleHistoryRows(summary), { events: [held], total: 2 })
  assert.equal(roleLabel(summary.at_boundary), 'Potential resistance')
  assert.equal(history.events[0], breakEvent)
})

test('an unscored role reaction cannot supply a directional match in either saved assessment', () => {
  const through = '2026-10-20T13:00:00Z'
  const window = { eligible_closes: 1, events: [] }
  const zone = { kind: 'support', role_history: history, history: { status: 'covered' },
    patterns: { windows: { in_range: window, since_entry: window } } }
  assert.equal(capturedZoneMatch(zone, through), null)
  assert.deepEqual(tradeZoneReading(zone, {
    trade: { entry_at: '2026-10-20T09:00:00Z' }, data_through: through, cutoff_at: through, covers_latest_close: true,
    catalog: { readout: { hold_closes: 1, price_action: { matches: [], status: 'no_match' } }, facts: [] },
  }), { message: 'No directional match' })
})
