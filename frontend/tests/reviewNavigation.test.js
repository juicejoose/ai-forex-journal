import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewDataGroups, reviewNavigation, reviewSectionId, reviewTabIndex, reviewTarget } from '../src/reviewNavigation.js'

const overview = { id: 'overview', label: 'Overview' }
const premise = { id: 'premise', label: 'Your trade premise' }
const inputs = { id: 'strategy-inputs', label: 'Assessment inputs' }

const assessments = [
  { type: 'overall', name: 'Review', items: [overview] },
  { type: 'strategy', name: 'Trade evidence', items: [{ id: 'strategy' }, premise, null, { id: 'zones' }] },
  { type: 'market', name: 'Review', items: [{ id: 'market' }, { id: 'challenge' }] },
  { type: 'overall', name: 'Supporting context', items: [{ id: 'forming' }] },
  { type: 'overall', name: 'About this review', items: [{ id: 'tree' }, { id: 'timeline' }, { id: 'inputs' }] },
]

test('each assessment gets its own menu, including direct links from the trade card', () => {
  for (const [id, owner, menu] of [
    ['overview', 'overall', ['overview', 'forming', 'tree', 'timeline', 'inputs']],
    ['premise', 'strategy', ['strategy', 'premise', 'zones']],
    ['forming', 'overall', ['overview', 'forming', 'tree', 'timeline', 'inputs']],
    ['market', 'market', ['market', 'challenge']],
  ]) {
    const { tabs, active, type, groups } = reviewNavigation(assessments, id)
    assert.equal(type, owner)
    assert.equal(active.id, id)
    assert.deepEqual(groups.flatMap(group => group.items.map(item => item.id)), menu)
    assert.deepEqual(tabs.map(tab => tab.type), ['overall', 'strategy', 'market'])
    assert.deepEqual(tabs.map(tab => tab.target.id), ['overview', 'strategy', 'market'])
  }
})

test('former record locations resolve to the correct overview without leaving a record page in any tab', () => {
  const saved = { overall: { id: 'record' }, strategy: { id: 'strategy-record' }, market: { id: 'market-record' } }
  for (const [type, { id }] of Object.entries(saved)) {
    const state = reviewNavigation(assessments, id, saved)
    assert.equal(state.type, type)
    assert.equal(state.active.id, type === 'overall' ? 'overview' : type)
    assert.deepEqual(state.tabs.map(tab => tab.target.id), ['overview', 'strategy', 'market'])
    assert.ok(!state.groups.some(group => group.items.some(page => page.id.endsWith('record'))))
  }
})

test('old verdict and citation shortcuts return to their own assessment overviews', () => {
  const saved = { overall: { id: 'verdict' }, market: { id: 'citations' } }
  const { groups, active, tabs } = reviewNavigation(assessments, 'verdict', saved)
  assert.equal(active, overview)
  assert.equal(reviewTarget(groups, 'overall', 'verdict'), 'overview')
  assert.deepEqual(tabs.map(tab => tab.target.id), ['overview', 'strategy', 'market'])
  const market = reviewNavigation(assessments, 'citations')
  assert.equal(market.type, 'market')
  assert.equal(market.active.id, 'market')
  assert.equal(reviewTarget(market.groups, 'market', 'citations'), 'market')
  assert.equal(reviewNavigation(assessments.filter(group => group.type !== 'market'), 'citations').active, overview)
})

test('saved data follows the assessment that uses it and keeps unique shortcuts', () => {
  const pages = {
    factors: {}, changes: {}, range: {}, zones: {}, reactions: {}, context: {}, calendar: {}, facts: {},
    structure: { owner: 'market' }, higher: { owner: 'market' }, volatility: { owner: 'market' },
    releases: { owner: 'market' }, forming: { owner: 'overall' }, challenge: { owner: 'market' },
  }
  for (const trade of [false, true]) {
    const sections = ['overall', 'strategy', 'market'].flatMap(type => reviewDataGroups(type, trade, pages, { score: 23 }))
    const ids = sections.flatMap(group => group.items.map(page => page.id))
    assert.equal(new Set(ids).size, ids.length)
    const groups = type => sections.filter(group => group.type === type)
    const topics = type => groups(type).flatMap(group => group.items.map(item => item.sourceId))
    const history = trade ? 'changes' : 'range'
    assert.deepEqual(groups('overall').map(group => group.name), ['Score inputs', 'Supporting context'])
    assert.deepEqual(groups('strategy').map(group => group.name), ['Strategy data'])
    assert.deepEqual(groups('market').map(group => group.name), ['Market data', 'Strategy cross-check'])
    assert.deepEqual(groups('overall')[1].items.map(item => item.sourceId),
      ['forming', 'volatility', 'calendar', 'releases', history, 'zones', 'context', 'challenge'])
    assert.deepEqual(groups('overall')[0].items.map(item => item.sourceId), ['factors', 'structure', 'reactions', 'higher'])
    assert.deepEqual(topics('strategy'), ['factors', history, 'reactions', 'zones', 'context', 'calendar'])
    assert.deepEqual(topics('market'), ['structure', 'higher', 'volatility', 'releases', 'factors', history, 'reactions', 'zones', 'context'])
    assert.ok(topics('overall').includes('forming') && topics('overall').includes('calendar'))
    for (const type of ['overall', 'strategy', 'market']) {
      for (const key of [history, 'zones', 'factors', 'reactions']) {
        const target = reviewTarget(groups(type), type, key)
        assert.equal(reviewNavigation(sections, target).type, type)
      }
    }
    assert.equal(reviewTarget(groups('overall'), 'overall', 'structure'), 'overall-structure')
    assert.equal(reviewTarget(groups('market'), 'market', 'structure'), 'structure')
    assert.equal(reviewTarget(groups('strategy'), 'strategy', 'timeline'), 'strategy-timeline')
  }
})

test('Overall names its inputs for the saved method and treats a score of zero as measured', () => {
  const pages = { factors: {}, structure: { owner: 'market' }, context: {} }
  for (const trade of [false, true]) {
    const groups = value => reviewDataGroups('overall', trade, pages, value)
    const ready = groups({ score: 0 })
    assert.equal(ready[0].name, 'Score inputs')
    for (const value of [undefined, null, { score: null }, { score: null, limitation: 'no_new_close' }]) {
      const unscored = groups(value)
      assert.equal(unscored[0].name, 'Strategy & market data')
      assert.deepEqual(unscored[0].items, ready[0].items)
      assert.deepEqual(unscored[1], ready[1])
    }
  }
})

test('reviews with partial evidence omit unavailable items and empty submenus', () => {
  assert.deepEqual(reviewDataGroups('market', false, { forming: {}, calendar: {} }), [])
  const groups = reviewDataGroups('overall', true, { structure: null, changes: {}, zones: false })
  assert.deepEqual(groups.map(g => g.name), ['Supporting context'])
  assert.deepEqual(groups[0].items.map(page => page.id), ['overall-changes'])
})

test('About shortcuts stay within each tab and preserve separate saved candle windows', () => {
  const pages = ['tree', 'timeline', 'inputs']
  const types = ['overall', 'strategy', 'market']
  const groups = types.map(type => ({ type, name: 'About this review',
    items: pages.map(id => ({ id: reviewSectionId(type, id) })) }))
  const remembered = { strategy: { id: 'strategy-timeline', subsection: 'zone-Z2' },
    market: { id: 'market-timeline', subsection: 'structure' } }
  for (const type of types) {
    for (const page of pages) {
      const id = reviewSectionId(type, page)
      const state = reviewNavigation(groups, id, remembered)
      assert.equal(state.type, type)
      assert.equal(state.active.id, id)
      assert.equal(state.groups.length, 1)
      assert.deepEqual(state.tabs.map(t => t.target), [{ id: 'tree' }, remembered.strategy, remembered.market])
    }
    const tree = reviewSectionId(type, 'tree')
    const previous = type === 'overall' ? 'decision' : type + '-decision'
    assert.equal(reviewTarget(groups.filter(g => g.type === type), type, 'decision'), tree)
    assert.equal(reviewNavigation(groups, previous).active.id, tree)
    assert.equal(reviewSectionId(type, 'challenge'), 'challenge')
  }
})

test('an unavailable outcome shortcut or remembered section falls back to the overview', () => {
  const { type, active, tabs } = reviewNavigation(assessments, 'outcome', { overall: { id: 'outcome' } })
  assert.equal(type, 'overall')
  assert.equal(active.id, 'overview')
  assert.deepEqual(tabs[0].target, { id: 'overview' })
})

test('former evidence and guide links resolve to Assessment inputs in the correct tab', () => {
  const types = ['overall', 'strategy', 'market']
  const groups = types.map(type => ({ type, name: 'About this review',
    items: [{ id: reviewSectionId(type, 'inputs') }, { id: reviewSectionId(type, 'tree') }] }))
  for (const type of types) {
    const prefix = type === 'overall' ? '' : type + '-'
    const state = reviewNavigation(groups, prefix + 'guide')
    assert.equal(state.type, type)
    assert.equal(state.active.id, prefix + 'inputs')
    assert.equal(reviewTarget(state.groups, type, 'guide'), state.active.id)
  }
  assert.equal(reviewNavigation(groups, 'facts').active.id, 'strategy-inputs')
  assert.equal(reviewNavigation([groups[1]], 'facts').active.id, 'strategy-inputs')
  const saved = { id: 'market-inputs', subsection: 'scoring' }
  assert.deepEqual(reviewNavigation(groups, 'tree', { market: saved }).tabs[2].target, saved)
})

test('the two earlier scoring locations lead to the same Overall breakdown and restore in the correct tab', () => {
  const scoring = { id: 'scoring', label: 'Scoring breakdown' }
  const sections = [
    { type: 'overall', name: 'Review', items: [overview, scoring] },
    { type: 'strategy', name: 'Review', items: [{ id: 'strategy' }] },
    { type: 'market', name: 'Review', items: [{ id: 'market' }] },
  ]
  for (const previous of ['weighting', 'overrides']) {
    const state = reviewNavigation(sections, previous)
    assert.equal(state.type, 'overall')
    assert.equal(state.active, scoring)
    assert.equal(reviewTarget(state.groups, 'overall', previous), 'scoring')
    for (const id of ['strategy', 'market']) {
      const other = reviewNavigation(sections, id, { overall: { id: previous } })
      assert.deepEqual(other.tabs[0].target, { id: 'scoring' })
      assert.ok(!other.groups.some(group => group.items.includes(scoring)))
    }
    assert.equal(reviewNavigation(assessments, previous).active, overview)
  }
})

test('returning to a tab restores only a section owned by that tab, including a chart shortcut', () => {
  const saved = { overall: { id: 'timeline', subsection: 'structure' },
    strategy: { id: 'zones' }, market: { id: 'challenge' } }
  const { tabs } = reviewNavigation(assessments, 'premise', saved)
  assert.deepEqual(tabs.map(tab => tab.target), [saved.overall, saved.strategy, saved.market])
  const stale = reviewNavigation(assessments, 'tree', { strategy: saved.market, market: { id: 'missing' } })
  assert.deepEqual(stale.tabs.map(tab => tab.target.id), ['overview', 'strategy', 'market'])
})

test('an earlier setup keeps its available details and skips empty tabs', () => {
  const { tabs, active, groups } = reviewNavigation([
    { type: 'strategy', name: 'Review', items: [overview] },
    { type: 'strategy', name: 'Setup evidence', items: [{ id: 'range' }, false] },
    { type: 'market', name: 'Review', items: [false, null] },
    { type: 'strategy', name: 'About this review', items: [inputs] },
  ], 'range')
  assert.equal(active.id, 'range')
  assert.deepEqual(tabs, [{ type: 'strategy', target: { id: 'overview' } }])
  assert.deepEqual(groups.map(group => group.name), ['Review', 'Setup evidence', 'About this review'])
})

test('a trade premise shortcut selects the requested panel and hides missing sections', () => {
  const { groups, active } = reviewNavigation([
    { name: 'Review', items: [overview, null] },
    { name: 'Trade evidence', items: [premise, false] },
    { name: 'Review', items: [false, undefined] },
    { name: 'About this review', items: [inputs] },
  ], 'premise')
  assert.equal(active, premise)
  assert.deepEqual(groups.map(group => group.items), [[overview], [premise], [inputs]])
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
