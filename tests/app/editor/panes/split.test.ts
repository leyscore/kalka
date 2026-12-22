import { expect, test } from 'bun:test'

import {
  closePane,
  panesIn,
  resizeSplit,
  splitPane,
  type CanvasSplitNode
} from '@/app/editor/panes/split'

const pane = (paneId: string): CanvasSplitNode => ({ type: 'pane', paneId })

/** Left is `a`; right is `b` over `c`. */
const outer = splitPane(pane('a'), 'a', { splitId: 'outer', paneId: 'b', direction: 'horizontal' })
const three = splitPane(outer, 'b', { splitId: 'inner', paneId: 'c', direction: 'vertical' })

test('a split pane keeps its place, and shares it evenly with the new one', () => {
  expect(three).toEqual({
    type: 'split',
    id: 'outer',
    direction: 'horizontal',
    sizes: [50, 50],
    children: [
      pane('a'),
      {
        type: 'split',
        id: 'inner',
        direction: 'vertical',
        sizes: [50, 50],
        children: [pane('b'), pane('c')]
      }
    ]
  })
  expect(panesIn(three)).toEqual(['a', 'b', 'c'])
})

test('a pane left alone takes the whole place of its split', () => {
  expect(closePane(three, 'c')).toEqual(outer)
  expect(closePane(outer, 'a')).toEqual(pane('b'))
  expect(closePane(pane('a'), 'a')).toBeNull()
})

test('closing a pane leaves the splits around it as they were dragged', () => {
  const dragged = resizeSplit(three, 'outer', [80, 20])
  expect(closePane(dragged, 'c')).toEqual(resizeSplit(outer, 'outer', [80, 20]))
})

test('shares become percents, whatever they add up to', () => {
  expect(resizeSplit(three, 'inner', [1, 3])).toMatchObject({
    sizes: [50, 50],
    children: [pane('a'), { sizes: [25, 75] }]
  })
})

test.each([[[100]], [[0, 5]], [[-1, 3]], [[Number.NaN, 1]], [[1, 1, 2]]])(
  'ignores shares that make no sense: %j',
  (shares) => {
    expect(resizeSplit(outer, 'outer', shares)).toEqual(outer)
  }
)

test('nothing changes for a pane or a split that is not there', () => {
  const added = { splitId: 'new', paneId: 'new', direction: 'vertical' } as const
  expect(splitPane(three, 'gone', added)).toEqual(three)
  expect(closePane(three, 'gone')).toEqual(three)
  expect(resizeSplit(three, 'gone', [1, 1])).toEqual(three)
})
