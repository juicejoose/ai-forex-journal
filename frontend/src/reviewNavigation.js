// Both controls must offer the same sections, including on older saved reviews.
export function reviewNavigation(sections, selected) {
  const groups = sections
    .map(group => ({ ...group, items: group.items.filter(Boolean) }))
    .filter(group => group.items.length > 0)
  const items = groups.flatMap(group => group.items)
  const active = items.find(item => item.id === selected) ?? items[0]
  return { groups, active }
}

export function reviewTabIndex(key, index, length) {
  if (index < 0 || length === 0) return null
  switch (key) {
    case 'ArrowUp': return (index + length - 1) % length
    case 'ArrowDown': return (index + 1) % length
    case 'Home': return 0
    case 'End': return length - 1
    default: return null
  }
}
