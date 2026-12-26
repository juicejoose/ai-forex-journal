import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewNavigation, reviewSectionId, reviewTabIndex } from '../src/reviewNavigation.js'

const overview = { id: 'overview', label: 'Overview' }
const premise = { id: 'premise', label: 'Your trade premise' }
const record = { id: 'record', label: 'Assessment record' }

const assessments = [
  { type: 'overall', name: 'Review', items: [overview, { id: 'verdict' }] },
  { type: 'strategy', name: 'Trade evidence', items: [{ id: 'strategy' }, premise, null, { id: 'zones' }] },
  { type: 'market', name: 'Market perspective', items: [{ id: 'market' }, { id: 'forming' }, { id: 'citations' }] },
  { type: 'overall', name: 'About this review', items: [{ id: 'timeline' }, record] },
]

test('each assessment gets its own menu, including direct links from the trade card', () => {
  for (const [id, owner, menu] of [
    ['verdict', 'overall', ['overview', 'verdict', 'timeline', 'record']],
    ['premise', 'strategy', ['strategy', 'premise', 'zones']],
    ['forming', 'market', ['market', 'forming', 'citations']],
  ]) {
    const { tabs, active, type, groups } = reviewNavigation(assessments, id)
    assert.equal(type, owner)
    assert.equal(active.id, id)
    assert.deepEqual(groups.flatMap(group => group.items.map(item => item.id)), menu)
    assert.deepEqual(tabs.map(tab => tab.type), ['overall', 'strategy', 'market'])
    assert.deepEqual(tabs.map(tab => tab.target.id), ['overview', 'strategy', 'market'])
  }
})

test('About shortcuts stay within each tab and preserve separate saved candle windows', () => {
  const pages = ['decision', 'guide', 'timeline', 'record']
  const types = ['overall', 'strategy', 'market']
  const groups = types.map(type => ({ type, name: 'About this review',
    items: pages.map(id => ({ id: reviewSectionId(type, id) })) }))
  const remembered = { strategy: { id: 'strategy-timeline', timelineWindow: 'zone-Z2' },
    market: { id: 'market-timeline', timelineWindow: 'structure' } }
  for (const type of types) {
    for (const page of pages) {
      const id = reviewSectionId(type, page)
      const state = reviewNavigation(groups, id, remembered)
      assert.equal(state.type, type)
      assert.equal(state.active.id, id)
      assert.equal(state.groups.length, 1)
      assert.deepEqual(state.tabs.map(t => t.target), [{ id: 'decision' }, remembered.strategy, remembered.market])
    }
    assert.equal(reviewSectionId(type, 'challenge'), 'challenge')
  }
})

test('an unavailable outcome shortcut or remembered section falls back to the overview', () => {
  const { type, active, tabs } = reviewNavigation(assessments, 'outcome', { overall: { id: 'outcome' } })
  assert.equal(type, 'overall')
  assert.equal(active.id, 'overview')
  assert.deepEqual(tabs[0].target, { id: 'overview' })
})

test('returning to a tab restores only a section owned by that tab, including a chart shortcut', () => {
  const saved = { overall: { id: 'timeline', timelineWindow: 'structure' },
    strategy: { id: 'zones' }, market: { id: 'citations' } }
  const { tabs } = reviewNavigation(assessments, 'premise', saved)
  assert.deepEqual(tabs.map(tab => tab.target), [saved.overall, saved.strategy, saved.market])
  const stale = reviewNavigation(assessments, 'record', { strategy: saved.market, market: { id: 'missing' } })
  assert.deepEqual(stale.tabs.map(tab => tab.target.id), ['overview', 'strategy', 'market'])
})

test('an earlier setup keeps its available details and skips empty tabs', () => {
  const { tabs, active, groups } = reviewNavigation([
    { type: 'strategy', name: 'Review', items: [overview] },
    { type: 'strategy', name: 'Setup evidence', items: [{ id: 'range' }, false] },
    { type: 'market', name: 'Market perspective', items: [false, null] },
    { type: 'strategy', name: 'About this review', items: [record] },
  ], 'range')
  assert.equal(active.id, 'range')
  assert.deepEqual(tabs, [{ type: 'strategy', target: { id: 'overview' } }])
  assert.deepEqual(groups.map(group => group.name), ['Review', 'Setup evidence', 'About this review'])
})

test('a trade premise shortcut selects the requested panel and hides missing sections', () => {
  const { groups, active } = reviewNavigation([
    { name: 'Review', items: [overview, null] },
    { name: 'Trade evidence', items: [premise, false] },
    { name: 'Market perspective', items: [false, undefined] },
    { name: 'About this review', items: [record] },
  ], 'premise')
  assert.equal(active, premise)
  assert.deepEqual(groups.map(group => group.items), [[overview], [premise], [record]])
})

test('a saved review missing the selected section opens its own overview', () => {
  const { active } = reviewNavigation([{ name: 'Review', items: [overview, false] }], 'forming')
  assert.equal(active, overview)
})

test('vertical review tabs wrap and leave unrelated keys to the browser', () => {
  assert.equal(reviewTabIndex('ArrowDown', 0, 3), 1)
  assert.equal(reviewTabIndex('ArrowUp', 0, 3), 2)
  assert.equal(reviewTabIndex('ArrowDown', 2, 3), 0)
  assert.equal(reviewTabIndex('Home', 1, 3), 0)
  assert.equal(reviewTabIndex('End', 1, 3), 2)
  assert.equal(reviewTabIndex('Tab', 1, 3), null)
  assert.equal(reviewTabIndex('Escape', 1, 3), null)
  assert.equal(reviewTabIndex('ArrowLeft', 1, 3), null)
})

test('horizontal assessment tabs use left and right arrows, Home and End', () => {
  assert.equal(reviewTabIndex('ArrowRight', 2, 3, true), 0)
  assert.equal(reviewTabIndex('ArrowLeft', 0, 3, true), 2)
  assert.equal(reviewTabIndex('Home', 1, 3, true), 0)
  assert.equal(reviewTabIndex('End', 1, 3, true), 2)
  assert.equal(reviewTabIndex('ArrowDown', 1, 3, true), null)
  assert.equal(reviewTabIndex('Tab', 1, 3, true), null)
})
