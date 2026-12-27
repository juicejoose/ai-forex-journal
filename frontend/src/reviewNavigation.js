// Each assessment owns its guide, timeline and record. Evidence links can still
// name a section in another tab. Overall keeps the original shortcut IDs.
export function reviewSectionId(type, id) {
  return type !== 'overall' && ['decision', 'guide', 'timeline', 'inputs', 'record'].includes(id)
    ? type + '-' + id : id
}

// Keep the original page IDs for links from the cards. A page shared by
// multiple assessments gets a separate location in each additional tab.
export function reviewDataGroups(type, trade, pages) {
  const history = trade ? 'changes' : 'range'
  const details = trade ? 'Trade data' : 'Setup data'
  const menus = {
    overall: [
      ['Score inputs', ['factors', 'structure', 'reactions', 'higher']],
      [details, [history, 'zones', 'context']],
      ['Supporting context', ['forming', 'volatility', 'calendar', 'releases', 'challenge']],
    ],
    strategy: [
      [details, ['factors', history, 'reactions', 'zones', 'context', 'calendar', 'facts']],
    ],
    market: [
      ['Market data', ['structure', 'higher', 'volatility', 'releases']],
      [details, ['factors', history, 'reactions', 'zones', 'context']],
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
  const available = sections
    .map(group => ({ ...group, items: group.items.filter(Boolean) }))
    .filter(group => group.items.length > 0)
  const owner = available.find(group => group.items.some(item => item.id === selected)) ?? available[0]
  const active = owner.items.find(item => item.id === selected) ?? owner.items[0]
  const groups = available.filter(group => group.type === owner.type)
  const tabs = [...new Set(available.map(group => group.type))].map(type => {
    const items = available.filter(group => group.type === type).flatMap(group => group.items)
    const last = remembered[type]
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
