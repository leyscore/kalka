import { describe, expect, test } from 'bun:test'

import { browseSections, iconPrefix } from '@/app/editor/icon-picker/sections'

const placed = ['lucide:house', 'tabler:star']
const recent = ['tabler:bell', 'lucide:house', 'lucide:sun']

describe('the icon picker before a query', () => {
  test('names the set of an icon', () => {
    expect(iconPrefix('lucide:house')).toBe('lucide')
  })

  test('starts with the icons of the file and the recent ones, each once', () => {
    expect(browseSections({ set: null, placed, recent, all: [] })).toEqual([
      { kind: 'placed', names: placed },
      { kind: 'recent', names: ['tabler:bell', 'lucide:sun'] }
    ])
  })

  test('keeps to the chosen set and lists the rest of it last', () => {
    const all = ['lucide:bell', 'lucide:house', 'lucide:sun']
    expect(browseSections({ set: 'lucide', placed, recent, all })).toEqual([
      { kind: 'placed', names: ['lucide:house'] },
      { kind: 'recent', names: ['lucide:sun'] },
      { kind: 'set', names: ['lucide:bell'] }
    ])
  })

  test('leaves out a section with nothing in it', () => {
    const all = ['mdi:home']
    expect(browseSections({ set: 'mdi', placed, recent, all })).toEqual([
      { kind: 'set', names: all }
    ])
  })
})
