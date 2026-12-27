import { useState } from 'react'

// Each assessment (and each set of search results) starts with its own open sections.
export function useInputSections(sections, expandExtra = false) {
  const [open, setOpen] = useState(() => sections.filter(s => !s.extra || expandExtra).map(s => s.role))
  function details(label) {
    return {
      open: open.includes(label),
      onToggle(event) {
        if (event.target !== event.currentTarget) return
        const expanded = event.currentTarget.open
        setOpen(previous => {
          if (previous.includes(label) === expanded) return previous
          return expanded ? [...previous, label] : previous.filter(name => name !== label)
        })
      },
    }
  }
  return {
    details,
    toggleAll: () => setOpen(open.length ? [] : sections.map(s => s.role)),
    toggleLabel: open.length ? 'Collapse all' : 'Expand all',
  }
}
