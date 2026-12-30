import { validCoachReview } from './tradeCoach.js'

export const coachPageSize = 10

// Keep the list, page offset and selected evidence together, even when either GET fails.
export async function selectCoachReview(api, tradeId, page, reviewId, signal) {
  const item = page.items.find(row => row.id === reviewId)
  if (!item) throw new Error('The selected review is missing from this page. Reload history.')
  const review = await api(`/trades/${tradeId}/coach-reviews/${reviewId}`, { signal })
  if (!validCoachReview(review, tradeId) || review.id !== reviewId ||
      (item.created_at && item.created_at !== review.created_at) ||
      (item.request_id && item.request_id !== review.request_id)) {
    throw new Error('The saved review could not be validated. Reload history.')
  }
  // A pending review may have completed between loading the list and opening its detail.
  const items = page.items.map(row => row.id === reviewId ? { ...row, status: review.status } : row)
  return { ...page, items, review }
}

export async function loadCoachPage(api, tradeId, offset, signal, requestId) {
  const data = await api(`/trades/${tradeId}/coach-reviews?limit=${coachPageSize}&offset=${offset}`, { signal })
  signal.throwIfAborted()
  const { items, total } = data ?? {}
  if (!Array.isArray(items) || !Number.isInteger(total) || total < offset + items.length ||
      (data.offset != null && data.offset !== offset) || items.length > coachPageSize ||
      (!items.length && total !== 0) ||
      items.some(item => typeof item?.id !== 'string' || !item.id || item.trade_id !== tradeId) ||
      new Set(items.map(item => item.id)).size !== items.length) {
    throw new Error('The saved review list could not be validated. Reload history.')
  }
  const page = { items, total, offset, review: null }
  if (!items.length) return page
  const selected = items.find(item => requestId && item.request_id === requestId) ?? items[0]
  return selectCoachReview(api, tradeId, page, selected.id, signal)
}

// Reusing the same key after a lost reply prevents a second charge for the same submission.
export function coachAttempt(previous, body) {
  const signature = JSON.stringify(body)
  return previous?.signature === signature ? previous : { signature, id: crypto.randomUUID() }
}

export function resolvedCoachAttempt(attempt, review) {
  return Boolean(attempt && review?.request_id === attempt.id &&
    (review.status === 'completed' || review.status === 'failed'))
}
