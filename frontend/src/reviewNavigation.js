// Each assessment owns its guide, timeline and record. Evidence links can still
// name a section in another tab. Overall keeps the original shortcut IDs.
export function reviewSectionId(type, id) {
  return type !== 'overall' && ['decision', 'guide', 'timeline', 'record'].includes(id)
    ? type + '-' + id : id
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
