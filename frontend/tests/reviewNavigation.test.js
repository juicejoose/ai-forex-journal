import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewNavigation, reviewTabIndex } from '../src/reviewNavigation.js'

const overview = { id: 'overview', label: 'Overview' }
const premise = { id: 'premise', label: 'Your trade premise' }
const record = { id: 'record', label: 'Assessment record' }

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
})
