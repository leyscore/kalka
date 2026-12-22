import { expect, test } from 'bun:test'

import { childIdsTopFirst, type SceneNode } from '@kalka/scene-graph'
import { layerCSS } from '@kalka/scene-graph/css-model'

import { at, box, frame, stage } from '../helpers/stage'

const ROW = { layoutMode: 'HORIZONTAL', itemSpacing: -20 } as const

type Stacking = [
  title: string,
  fields: Partial<SceneNode>,
  top: string,
  zIndexes: (string | undefined)[]
]

// The negative gap of the row lays the end of the first card and the start of the second together.
test.each<Stacking>([
  ['the last card of a row', ROW, 'Second', [undefined, undefined]],
  [
    'the first card of a row that asks for it',
    { ...ROW, itemReverseZIndex: true },
    'First',
    ['2', '1']
  ],
  [
    'the last card without auto layout',
    { itemReverseZIndex: true },
    'Second',
    [undefined, undefined]
  ]
])('%s is on top, where it is drawn, hit and styled', (_, fields, top, zIndexes) => {
  const { graph, page, layer } = stage(
    frame(
      'Row',
      { ...at(0, 0, 100, 50), ...fields },
      box('First', at(0, 0, 60, 50)),
      box('Second', at(40, 0, 60, 50))
    )
  )
  const [row, first, second] = ['Row', 'First', 'Second'].map(layer)
  expect(childIdsTopFirst(row).map((id) => graph.getNode(id)?.name)[0]).toBe(top)
  expect(childIdsTopFirst(row)).toHaveLength(2)
  expect(graph.hitTest({ x: 50, y: 25 }, page)?.name).toBe(top)
  expect([first, second].map((card): string | undefined => layerCSS(card, row)['z-index'])).toEqual(
    zIndexes
  )
})
