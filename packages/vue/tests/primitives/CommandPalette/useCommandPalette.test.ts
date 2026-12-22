import { describe, expect, test } from 'bun:test'

import { useCommandPalette, type CommandPaletteItem } from '@kalka/vue'

/** A palette over one group of commands, driven by the labels it shows. */
function openPalette(items: CommandPaletteItem[], resultLimit?: number) {
  const palette = useCommandPalette({ groups: [{ id: 'commands', items }], resultLimit })
  const shown = () => palette.filteredGroups.value.flatMap((group) => group.items)
  return {
    labels: () => shown().map(({ label }) => label),
    type(query: string) {
      palette.searchTerm.value = query
    },
    /** Picks a shown command and tells whether the palette may close. */
    pick(label: string) {
      const item = shown().find((candidate) => candidate.label === label)
      if (!item) throw new Error(`The palette does not show ${label}`)
      return palette.select(item)
    },
    isNested: palette.isNested
  }
}

test('a search-only command shows once a search finds it', () => {
  const palette = openPalette([
    { id: 'checkout', label: 'Checkout' },
    { id: 'archive', label: 'Settings archive', searchOnly: true }
  ])
  expect(palette.labels()).toEqual(['Checkout'])
  palette.type('archive')
  expect(palette.labels()).toEqual(['Settings archive'])
})

describe('a command with steps', () => {
  const screens = (count: number, onSelect?: () => void): CommandPaletteItem => ({
    id: 'go-to',
    label: 'Go to page',
    children: Array.from({ length: count }, (_, at) => ({
      id: `screen-${at}`,
      label: `Screen ${at}`,
      onSelect
    }))
  })

  test('opens them instead of running, then runs the one picked', () => {
    let runs = 0
    const palette = openPalette([screens(2, () => runs++)])
    expect(palette.pick('Go to page')).toBe(false)
    expect(palette.isNested.value).toBe(true)
    expect(runs).toBe(0)
    expect(palette.pick('Screen 1')).toBe(true)
    expect(runs).toBe(1)
  })

  test('lists them all, and limits only what a search finds', () => {
    const palette = openPalette([screens(20)], 12)
    palette.pick('Go to page')
    expect(palette.labels()).toHaveLength(20)
    palette.type('Screen')
    expect(palette.labels()).toHaveLength(12)
  })
})
