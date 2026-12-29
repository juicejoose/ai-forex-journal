// Older coach reviews could include a pip estimate from a close or quote before entry.
export function priceBeforeEntry({ trade, reference_price: price, unrealized }) {
  return Boolean(trade && (unrealized?.unavailable_reason === 'reference_before_entry' ||
    Date.parse(price?.time) < Date.parse(trade.entry_at)))
}

// Keep the citation and its dated reference. Leave the original request intact for the archive.
export function priceFactForDisplay(fact, trade) {
  const { reference, unrealized } = fact.evidence ?? {}
  if (unrealized?.pips == null || !priceBeforeEntry({ trade, reference_price: reference, unrealized })) return fact
  return { ...fact, text: 'Pips unavailable. The original estimate used a price from before entry.',
    evidence: { ...fact.evidence, unrealized: { ...unrealized, pips: null, outcome: null } } }
}

// Only the selected snapshot can supply levels. In particular, a setup's
// reference price is never a fill or a substitute for a planned entry.
export function reviewPrices(snapshot) {
  const { trade, entry, reference_price: price, initial_levels: levels } = snapshot
  const rows = []
  const beforeEntry = priceBeforeEntry(snapshot)
  if (Number.isFinite(price?.value)) rows.push([beforeEntry ? 'Pre-entry reference' : 'Reference price', price.value.toFixed(5)])
  if (trade) {
    rows.push(['Trade entry', trade.entry_price], ['Estimated pips at review', beforeEntry ? 'Unavailable' : snapshot.unrealized?.pips])
    for (const [label, key] of [['Initial stop', 'initial_stop_loss'], ['Initial target', 'initial_take_profit']]) {
      // Explicitly absent levels are different from fields missing in old reviews.
      const value = Object.hasOwn(trade, key) ? trade[key] : levels?.[key]?.price
      if (value !== undefined) rows.push([label, value || 'Not recorded'])
    }
  } else {
    const plan = Object.hasOwn(snapshot, 'trade_plan') ? snapshot.trade_plan : entry?.trade_plan
    if (plan) {
      rows.push(['Planned entry', plan.entry_price], ['Stop loss', plan.stop_loss], ['Take profit', plan.take_profit])
      if (plan.reward_to_risk_display != null) rows.push(['Reward / risk', plan.reward_to_risk_display + ' to 1'])
    }
  }
  return rows.filter(([, value]) => value != null && value !== '')
}
