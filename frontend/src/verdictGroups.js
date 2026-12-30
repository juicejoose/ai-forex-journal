const sections = {
  structure: 'structure', structure_detail: 'structure', daily: 'higher', weekly: 'higher', volatility: 'volatility',
  news: 'releases', forming: 'forming', counterargument: 'challenge', blind_spots: 'challenge',
}
const trends = ['structure', 'daily', 'weekly']

// Match overall_assessment.basis for the three directional market readings.
// The remaining readings can qualify a verdict but cannot establish opposition.
function marketRole(id, value, side) {
  if (!trends.includes(id) || !['long', 'short'].includes(side) ||
      !['rising', 'falling'].includes(value)) return 'context'
  return (side === 'long') === (value === 'rising') ? 'supports' : 'conflicts'
}

export function verdictGroups(overall, side) {
  const groups = { supports: [], conflicts: [], context: [] }
  for (const fact of overall.cited) {
    const group = fact.role === 'supports' || fact.role === 'conflicts' ? fact.role : 'context'
    const label = fact.role === 'change' ? 'Since entry' : fact.role === 'missing' ? 'Missing data' : 'Saved fact'
    groups[group].push({ key: 'fact-' + fact.id, label, text: fact.text, fact, category: overall.classification?.facts.get(fact.id) })
  }
  for (const [label, value, id] of overall.readings) {
    const role = marketRole(id, value, side)
    const text = trends.includes(id) ? value.charAt(0).toUpperCase() + value.slice(1) : value
    groups[role].push({ key: id, label, text, section: sections[id], category: overall.classification?.contexts.get(id) })
  }
  return groups
}
