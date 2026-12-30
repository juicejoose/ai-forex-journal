// Resolve saved locations and shortcuts from before the review pages were combined.
function currentSection(id) {
  if (id === 'record') return 'overview'
  if (id === 'strategy-record') return 'strategy'
  if (id === 'market-record') return 'market'
  if (id === 'verdict') return 'overview'
  if (id === 'citations') return 'market'
  if (id === 'weighting' || id === 'overrides') return 'scoring'
  if (id === 'facts') return 'strategy-inputs'
  return id?.replace(/^(strategy-|market-)?decision$/, '$1tree')
    .replace(/^(strategy-|market-)?guide$/, '$1inputs')
}

export function reviewSectionId(type, id) {
  id = currentSection(id)
  return type !== 'overall' && ['tree', 'timeline', 'inputs'].includes(id)
    ? type + '-' + id : id
}

// Keep the original page IDs for links from the cards. A page shared by
// multiple assessments gets a separate location in each additional tab.
export function reviewDataGroups(type, trade, pages, weighting) {
  const history = trade ? 'changes' : 'range'
  const scored = Number.isFinite(weighting?.score) && !weighting.limitation
  const menus = {
    overall: [
      [scored ? 'Score inputs' : 'Strategy & market data', ['factors', 'structure', 'reactions', 'higher']],
      ['Supporting context', ['forming', 'volatility', 'calendar', 'releases', history, 'zones', 'context', 'challenge']],
    ],
    strategy: [
      ['Strategy data', ['factors', history, 'reactions', 'zones', 'context', 'calendar']],
    ],
    market: [
      ['Market data', ['structure', 'higher', 'volatility', 'releases']],
      ['Strategy cross-check', ['factors', history, 'reactions', 'zones', 'context']],
    ],
  }
  return menus[type].map(([name, keys]) => ({
    type, name,
    items: keys.filter(key => pages[key]).map(key => {
      const page = pages[key]
      const id = (page.owner ?? 'strategy') === type ? key : type + '-' + key
      return { ...page, id, sourceId: key }
    }),
  })).filter(group => group.items.length)
}

export function reviewTarget(groups, type, id) {
  const local = groups.flatMap(group => group.items).find(page => page.sourceId === id)
  return local?.id ?? reviewSectionId(type, id)
}

// Resolve a shortcut across the whole review before narrowing the section menu.
export function reviewNavigation(sections, selected, remembered = {}) {
  selected = currentSection(selected)
  const available = sections
    .map(group => ({ ...group, items: group.items.filter(Boolean) }))
    .filter(group => group.items.length > 0)
  const owner = available.find(group => group.items.some(item => item.id === selected)) ?? available[0]
  const active = owner.items.find(item => item.id === selected) ?? owner.items[0]
  const groups = available.filter(group => group.type === owner.type)
  const tabs = [...new Set(available.map(group => group.type))].map(type => {
    const items = available.filter(group => group.type === type).flatMap(group => group.items)
    const previous = remembered[type]
    const last = previous && { ...previous, id: currentSection(previous.id) }
    const target = items.some(item => item.id === last?.id) ? last : { id: items[0].id }
    return { type, target }
  })
  return { groups, active, type: owner.type, tabs }
}

export function reviewTabIndex(key, index, length, horizontal = false) {
  if (index < 0 || length === 0) return null
  switch (key) {
    case horizontal ? 'ArrowLeft' : 'ArrowUp': return (index + length - 1) % length
    case horizontal ? 'ArrowRight' : 'ArrowDown': return (index + 1) % length
    case 'Home': return 0
    case 'End': return length - 1
    default: return null
  }
}
