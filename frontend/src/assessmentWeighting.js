// Display the server's saved math, never recompute a verdict from live scores.
export const componentNames = {
  latest: 'Latest H4', earlier_trade: 'Earlier in trade', earlier_custom: 'Earlier in custom range',
  before_custom: 'Before custom range', structure: 'Swing direction', persistence: 'Persistence',
  zones: 'Latest zone reaction', daily: 'Daily direction', weekly: 'Weekly direction',
}

export const signedPoints = n => Number.isFinite(n) ? (n > 0 ? '+' : '') + n : '—'

export const overrideNames = {
  opposing_choch: 'Opposing change of character', two_closes: 'Two opposing closes',
  three_closes: 'Sustained opposition', critical_zone: 'Critical zone broken',
}

export function overrideChecks({ side, overrides: { recent, critical_zones: zones } }) {
  const long = side === 'long'
  return [
    ['opposing_choch', 'An opposing CHoCH in the last two closes and an opposing latest net.', recent.length < 1],
    ['two_closes', 'Both latest H4 nets oppose the ' + side + ' by at least 2 points each.', recent.length < 2],
    ['three_closes', 'All three latest nets oppose the ' + side + ' by 3 points or more on average.', recent.length < 3],
    ['critical_zone', long ? 'A close below critical support stays active until a close above its upper edge.'
      : 'A close above critical resistance stays active until a close below its lower edge.', zones.every(z => z.status === 'pending')],
  ]
}

const eventNames = { retest_held: 'Held retest', rejection: 'Rejection', breakout: 'Breakout',
  opposed: 'Equally strong opposing matches', no_match: 'No rule match' }

export function componentReading(part, maximum) {
  if (part.candle_count === 0) return 'Empty period · weight redistributed'
  if (part.points === null) return 'Unavailable'
  if (part.candle_count) {
    const count = part.candle_count
    return count + ' H4 · ' + (count === 1 ? 'net ' : 'avg net ') +
      (part.net_score > 0 ? '+' : '') + part.net_score.toFixed(2) + '/' + maximum
  }
  if (part.key === 'zones') return eventNames[part.event]
  if (part.key === 'persistence') {
    if (!part.strength) return 'Mixed swings'
    const age = part.confirmed_bars_ago
    return part.strength + ' · ' + (age === 0 ? 'just confirmed' : age + (age === 1 ? ' close ago' : ' closes ago'))
  }
  return part.direction
}

function consistentVerdict(value, review, through) {
  const official = review.result?.overall_assessment?.verdict
  const rules = value.overrides
  if (!rules) return !review.prompt_version?.endsWith('_overrides') && value.verdict === official
  if (rules.version !== 1 || !Array.isArray(rules.triggers) || !Array.isArray(rules.recent) || rules.recent.length > 3 ||
      (rules.opposing_choch_at && !(Date.parse(rules.opposing_choch_at) <= through)) ||
      !Array.isArray(rules.critical_zones) || rules.final_verdict !== official ||
      rules.triggers.includes('critical_zone') !== rules.critical_zones.some(z => z?.status === 'broken') ||
      !rules.triggers.every(id => Object.hasOwn(overrideNames, id)) ||
      !rules.recent.every(c => Number.isFinite(c?.net_score) && Date.parse(c.close_time) <= through) ||
      !rules.critical_zones.every(z => z?.id && (!z.broken_at || Date.parse(z.broken_at) <= through) &&
        (!z.reclaimed_at || Date.parse(z.reclaimed_at) <= through))) return false
  const step = value.verdict === 'strongly_supported' ? 'supported' : value.verdict === 'supported' ? 'mixed' : null
  const capped = rules.triggers.some(id => ['three_closes', 'critical_zone'].includes(id))
  const severity = capped ? 'cap' : rules.triggers.length ? 'step' : 'none'
  return rules.one_step === step && rules.severity === severity &&
    official === (step && rules.triggers.length ? capped ? 'mixed' : step : value.verdict)
}

export function savedWeighting(review, snapshot) {
  const value = (snapshot.trade ? snapshot : review.score_context)?.weighting
  if (!value) return null
  const side = (snapshot.trade ?? snapshot.entry)?.direction
  const through = Date.parse(value.through)
  if (value.version !== 1 || value.side !== side || !['long', 'short'].includes(side) ||
      through !== Date.parse(snapshot.data_through) || !(through <= Date.parse(snapshot.cutoff_at)) ||
      !consistentVerdict(value, review, through) ||
      !Array.isArray(value.components) || ![4, 5].includes(value.max_points)) return null
  if (value.limitation) {
    return value.verdict === 'insufficient_evidence' && value.score === null && value.coverage === 0 &&
      !value.components.length ? value : null
  }
  const keys = Object.keys(componentNames).filter(key => snapshot.trade
    ? !['earlier_custom', 'before_custom'].includes(key) : key !== 'earlier_trade')
  const sum = field => value.components.reduce((total, c) => total + (c.points === null ? 0 : c[field]), 0)
  if (!Number.isFinite(value.score) || Math.abs(value.score) > 100 || value.verdict === 'insufficient_evidence' ||
      !Number.isFinite(value.coverage) || value.coverage < 0 || value.coverage > 100 ||
      value.components.length !== keys.length || !value.components.every((c, i) => {
        if (c?.key !== keys[i] || !Number.isFinite(c.weight) || c.weight < 0 ||
            (c.points !== null && (!Number.isFinite(c.points) || Math.abs(c.points) > c.weight))) return false
        if (!['latest', 'earlier_trade', 'earlier_custom', 'before_custom'].includes(c.key)) return true
        if (!Number.isInteger(c.candle_count) || c.candle_count < 0) return false
        if (c.key === 'latest' && (c.candle_count !== 1 || Date.parse(c.end) !== through || c.points === null)) return false
        if (!c.candle_count) return c.weight === 0 && c.points === null
        return Date.parse(c.start) < Date.parse(c.end) && Date.parse(c.end) <= through &&
          (c.points === null || Number.isFinite(c.net_score))
      }) || Math.abs(sum('points') - value.score) > 0.001 || Math.abs(sum('weight') - value.coverage) > 0.001) return null
  return value
}
