import { describe, expect, test } from 'bun:test'

import {
  cleanGroupPath,
  groupTree,
  inGroup,
  nameInGroup,
  splitTokenName
} from '@/app/editor/tokens/groups'

describe('group paths', () => {
  test.each([
    ['Primary', { path: '', label: 'Primary' }],
    ['Brand/Primary', { path: 'Brand', label: 'Primary' }],
    ['Theme/Brand/Primary', { path: 'Theme/Brand', label: 'Primary' }]
  ])('%s splits at its last slash', (name, parts) => {
    expect(splitTokenName(name)).toEqual(parts)
  })

  test('a token keeps its own name in another group, or out of any', () => {
    expect(nameInGroup('Brand/Primary', 'Theme/Brand')).toBe('Theme/Brand/Primary')
    expect(nameInGroup('Brand/Primary', '')).toBe('Primary')
  })

  test('a typed path loses the spaces and empty parts around its slashes', () => {
    expect(cleanGroupPath(' Brand / /Dark theme/ ')).toBe('Brand/Dark theme')
    expect(cleanGroupPath(' / ')).toBe('')
  })

  test('a group holds itself and what is inside it, not one that starts alike', () => {
    expect(inGroup('Space', 'Space')).toBe(true)
    expect(inGroup('Space/Inline', 'Space')).toBe(true)
    expect(inGroup('Spacer', 'Space')).toBe(false)
  })
})

test('the tree lists each parent once, counting all that is inside it', () => {
  const group = (path: string, count: number) => ({ path, rows: Array.from({ length: count }) })

  expect(
    groupTree([group('', 1), group('Text', 2), group('Space/Inline', 3), group('Space/Block', 1)])
  ).toEqual([
    { path: 'Text', label: 'Text', depth: 0, count: 2 },
    { path: 'Space', label: 'Space', depth: 0, count: 4 },
    { path: 'Space/Inline', label: 'Inline', depth: 1, count: 3 },
    { path: 'Space/Block', label: 'Block', depth: 1, count: 1 }
  ])
})
