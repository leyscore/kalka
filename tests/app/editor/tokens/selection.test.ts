import { expect, test } from 'bun:test'

import { clickSelection } from '@/app/editor/tokens/selection'

const order = ['a', 'b', 'c', 'd']
const click = (id: string, keys: { toggle?: boolean; extend?: boolean } = {}) => ({
  id,
  toggle: false,
  extend: false,
  ...keys
})

test('a plain click is left to the list box', () => {
  expect(clickSelection(click('b'), ['a'], order, 'a')).toBeNull()
})

test('Cmd or Ctrl adds a row, and takes it out again', () => {
  expect(clickSelection(click('c', { toggle: true }), ['a'], order, 'a')).toEqual(['a', 'c'])
  expect(clickSelection(click('a', { toggle: true }), ['a', 'c'], order, 'c')).toEqual(['c'])
})

test('Shift takes every row from the last one clicked, up or down', () => {
  expect(clickSelection(click('d', { extend: true }), ['b'], order, 'b')).toEqual(['b', 'c', 'd'])
  expect(clickSelection(click('a', { extend: true }), ['c'], order, 'c')).toEqual(['a', 'b', 'c'])
})

test('Shift with nowhere to start from is a plain click, or nothing once that row is hidden', () => {
  expect(clickSelection(click('b', { extend: true }), [], order, null)).toBeNull()
  expect(clickSelection(click('b', { extend: true }), ['c'], order, 'hidden')).toEqual(['c'])
})
