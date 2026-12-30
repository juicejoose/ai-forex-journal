import assert from 'node:assert/strict'
import test from 'node:test'
import { coachAttempt, loadCoachPage, resolvedCoachAttempt, selectCoachReview } from '../src/coachHistory.js'

const trade = 'trade'
const body = { zones: null, observations: 'Watching support' }
const row = (id, status = 'completed') => ({
  id, trade_id: trade, request_id: 'request-' + id, status,
})
const detail = item => ({
  ...item, snapshot: { schema_version: 1, trade_id: trade, catalog: { facts: [] } },
  result: { assessment: 'mixed' },
})
const signal = new AbortController().signal

test('a failed history detail leaves the visible page intact and the same offset can be retried', async () => {
  const latest = row('latest')
  const older = row('older')
  const previous = { items: [latest], total: 11, offset: 0, review: detail(latest) }
  let shown = previous
  let unavailable = true
  async function olderPage() {
    shown = await loadCoachPage(async path => {
      if (path.endsWith('?limit=10&offset=10')) return { items: [older], total: 11, offset: 10 }
      assert.equal(path, '/trades/trade/coach-reviews/older')
      if (unavailable) throw new Error('Detail request failed')
      return detail(older)
    }, trade, 10, signal)
  }
  await assert.rejects(olderPage(), /Detail request failed/)
  assert.equal(shown, previous)
  unavailable = false
  await olderPage()
  assert.deepEqual(shown, { items: [older], total: 11, offset: 10, review: detail(older) })
})

test('pagination and direct selection reject mismatched or invalid review details', async () => {
  const selected = { ...row('selected'), created_at: '2026-11-10T14:00:00Z' }
  const page = { items: [selected], total: 1, offset: 0 }
  for (const invalid of [detail(row('different')), { ...detail(selected), trade_id: 'other' },
    { ...detail(selected), request_id: 'different' }, { ...detail(selected), created_at: '2026-11-01T14:00:00Z' },
    { ...detail(selected), snapshot: null }]) {
    const api = async path => path.includes('?') ? page : invalid
    await assert.rejects(loadCoachPage(api, trade, 0, signal), /validated/)
    await assert.rejects(selectCoachReview(api, trade, page, selected.id), /validated/)
  }
})

test('only a valid page can replace the current review or show empty history', async () => {
  const empty = { items: [], total: 0, offset: 0 }
  assert.deepEqual(await loadCoachPage(async () => empty, trade, 0, signal), { ...empty, review: null })
  for (const invalid of [null, { ...empty, total: 1 }, { ...empty, offset: 10 },
    { items: [row('a'), row('a')], total: 2 }, { items: [{ ...row('b'), trade_id: 'other' }], total: 1 }]) {
    await assert.rejects(loadCoachPage(async () => invalid, trade, 0, signal), /list could not be validated/)
  }
  const abort = new AbortController()
  let calls = 0
  await assert.rejects(loadCoachPage(async () => {
    calls++
    abort.abort()
    return { items: [row('a')], total: 1 }
  }, trade, 0, abort.signal), { name: 'AbortError' })
  assert.equal(calls, 1)
})

test('a matching review recovered from history allows a deliberate new request with unchanged inputs', async () => {
  const attempt = coachAttempt(null, body)
  const match = { ...row('saved', 'pending'), request_id: attempt.id }
  const items = [row('unrelated'), match]
  const completed = detail({ ...match, status: 'completed' })
  const page = await loadCoachPage(async path => {
    if (path.includes('?')) return { items, total: 2 }
    assert.equal(path, '/trades/trade/coach-reviews/saved')
    return completed
  }, trade, 0, signal, attempt.id)
  assert.equal(page.review, completed)
  assert.equal(page.items[1].status, 'completed')
  assert.equal(items[1].status, 'pending')
  assert.equal(resolvedCoachAttempt(attempt, page.review), true)
  assert.notEqual(coachAttempt(null, body).id, attempt.id)
})

test('a lost reply keeps its retry key until that exact request completes or fails', () => {
  const attempt = coachAttempt(null, body)
  const matching = { ...row('selected'), request_id: attempt.id }
  for (const review of [null, row('other'), { ...matching, status: 'pending' },
    { ...matching, status: 'capturing' }]) {
    assert.equal(resolvedCoachAttempt(attempt, review), false)
  }
  assert.equal(coachAttempt(attempt, { ...body }).id, attempt.id)
  assert.notEqual(coachAttempt(attempt, { ...body, observations: 'Different' }).id, attempt.id)
  assert.equal(resolvedCoachAttempt(attempt, { ...matching, status: 'failed' }), true)
})
