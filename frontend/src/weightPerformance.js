import { overrideNames } from './assessmentWeighting.js'
import { statistics } from './performance.js'

// Weighting v1. Strategy periods are disjoint and empty periods can redistribute
// their allocations. Read each saved contribution exactly once, including shorts.
export const allocations = [
  ['strategy', 'Four factors', 55, ['latest', 'earlier_custom', 'before_custom', 'earlier_trade']],
  ['structure', 'H4 structure', 20, ['structure', 'persistence']],
  ['zones', 'Zone reactions', 15, ['zones']],
  ['higher', 'Daily & weekly', 10, ['daily', 'weekly']],
]

function sum(points) {
  // Compare in hundredths so, for example, 1.1 + 2.2 ties 3.3.
  const known = points.filter(Number.isFinite)
  return known.length ? known.reduce((total, n) => total + Math.round(n * 100), 0) / 100 : null
}

export function contributions(row) {
  const weights = row.weights
  if (weights?.version !== 1 || !Array.isArray(weights.components)) return null
  const groups = {}
  for (const [id, , , keys] of allocations) {
    const values = weights.components.filter(c => keys.includes(c.key) && c.weight > 0)
    groups[id] = sum(values.map(c => c.points))
  }
  groups.other = sum([groups.structure, groups.zones, groups.higher])
  return groups
}

function conflict({ strategy, other }) {
  if (strategy == null || other == null || strategy * other >= 0) return null
  if (strategy === -other) return 'tie'
  const larger = Math.abs(strategy) > Math.abs(other) ? 'strategy' : 'other'
  return larger + (strategy + other > 0 ? 'Positive' : 'Negative')
}

function result(key, title, matches) {
  return { key, title, matches, ...statistics(matches) }
}

const completed = items => items.filter(item => item.status === 'complete' && item.row.method === 'weighted')

export function weightAnalysis(items, direction = 'aligned', fullOnly = false) {
  const all = completed(items)
  const verified = all.map(item => ({ item, groups: contributions(item.row) })).filter(entry => entry.groups)
  const full = verified.filter(({ item }) => item.row.weights.coverage === 100)
  const sample = fullOnly ? full : verified
  const rows = allocations.map(([key, title, maximum]) => {
    const results = sample.filter(({ groups }) => {
      const n = groups[key]
      return Number.isFinite(n) && (direction === 'aligned' ? n > 0 : direction === 'opposed' ? n < 0 : n === 0)
    })
    const average = results.length ? sum(results.map(entry => entry.groups[key])) / results.length : null
    return { ...result(key, title, results.map(r => r.item)), average, maximum }
  })
  const conflicts = [
    ['strategyPositive', 'Four factors lead · positive net'],
    ['strategyNegative', 'Four factors lead · negative net'],
    ['otherPositive', 'Other inputs lead · positive net'],
    ['otherNegative', 'Other inputs lead · negative net'],
    ['tie', 'Equal and opposite'],
  ].map(([key, title]) => result(key, title, sample.filter(r => conflict(r.groups) === key).map(r => r.item)))
  const comparable = sample.filter(({ groups }) => groups.strategy != null && groups.other != null)
  return { rows, conflicts, n: sample.length, missing: all.length - verified.length, full: full.length,
    partial: verified.length - full.length, comparable: comparable.length,
    conflicting: conflicts.reduce((n, r) => n + r.n, 0) }
}

const transitions = [
  ['strongly_supported', 'strongly_supported', 'Stayed strongly supported'],
  ['strongly_supported', 'supported', 'Strongly supported → Supported'],
  ['strongly_supported', 'mixed', 'Strongly supported → Mixed'],
  ['supported', 'supported', 'Stayed supported'],
  ['supported', 'mixed', 'Supported → Mixed'],
]

export function overrideAnalysis(items, strongOnly = false, pairedOnly = false) {
  const qualifies = verdict => verdict === 'strongly_supported' || (!strongOnly && verdict === 'supported')
  const positive = completed(items).filter(({ row }) => qualifies(row.baseline))
  const evaluated = positive.filter(({ row }) => row.override?.version === 1)
  const paired = evaluated.filter(({ row }) => row.advisory != null)
  const sample = pairedOnly ? paired : evaluated
  const cohort = (key, title, predicate) => result(key, title, sample.filter(({ row }) => predicate(row)))
  // Crossing the threshold differs from lowering a label. A one-step downgrade
  // from Strongly supported still clears the regular Supported threshold.
  const impact = [
    result('before', 'Before overrides', sample),
    cohort('kept', 'Still qualify · Python', row => qualifies(row.verdict)),
    cohort('removed', 'Below threshold · Python', row => !qualifies(row.verdict)),
  ]
  if (pairedOnly) {
    impact.push(cohort('aiKept', 'Would qualify · AI', row => qualifies(row.advisory)),
      cohort('aiRemoved', 'Would fall below · AI', row => !qualifies(row.advisory)))
  }
  const changes = transitions.filter(([from]) => qualifies(from)).map(([from, to, title]) =>
    cohort(from + '/' + to, title, row => row.baseline === from && row.verdict === to))
  const triggers = Object.entries(overrideNames).map(([key, label]) =>
    cohort(key, label, row => row.override.triggers.includes(key)))
  const severity = [['none', 'No rule triggered'], ['step', 'One level lower'], ['cap', 'Capped at Mixed']]
    .map(([key, title]) => cohort(key, title, row => row.override.severity === key))
  return { impact, changes, triggers, severity, n: sample.length, eligible: evaluated.length, paired: paired.length,
    missing: positive.length - evaluated.length,
    lowered: sample.filter(({ row }) => row.baseline !== row.verdict).length,
    multiple: sample.filter(({ row }) => row.override.triggers.length > 1).length }
}
