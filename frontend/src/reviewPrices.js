// Only the selected snapshot can supply levels. In particular, a setup's
// reference price is never a fill or a substitute for a planned entry.
export function reviewPrices(snapshot) {
  const { trade, entry, reference_price: price, initial_levels: levels } = snapshot
  const rows = []
  if (Number.isFinite(price?.value)) rows.push(['Reference price', price.value.toFixed(5)])
  if (trade) {
    rows.push(['Trade entry', trade.entry_price], ['Estimated pips at review', snapshot.unrealized?.pips])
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
