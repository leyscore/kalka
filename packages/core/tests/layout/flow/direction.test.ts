import { expect, test } from 'bun:test'

import { layOut, type Box } from '#core-tests/helpers/laid-out'
import { stacked } from '#core-tests/helpers/sketch'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { createEditor } from '#core/editor'
import { computeAllLayouts } from '#core/layout'

const WORDS: Box[] = [
  [30, 10],
  [50, 10]
]

test('right to left starts after the right padding', () => {
  const set = { layoutDirection: 'RTL', paddingLeft: 5, paddingRight: 12, itemSpacing: 8 } as const
  expect(layOut([200, 40, set], WORDS).places.map(([x]) => x)).toEqual([158, 100])
})

/** A sheet, with a plain frame in it when `between`, around a row of two words. */
function sheet(sheetSet: Partial<SceneNode>, rowSet: Partial<SceneNode>, between = false) {
  const graph = new SceneGraph()
  const flow = {
    ...stacked('HORIZONTAL', 'FIXED', 'FIXED')
  } as const
  const size = { width: 200, height: 40 }
  const outer = graph.createNode('FRAME', graph.getPages()[0].id, { ...flow, ...size, ...sheetSet })
  const parent = between ? graph.createNode('FRAME', outer.id, size) : outer
  const row = graph.createNode('FRAME', parent.id, { ...flow, ...size, ...rowSet })
  const words = WORDS.map(([width, height]) =>
    graph.createNode('RECTANGLE', row.id, { width, height })
  )
  return { graph, outer, starts: () => words.map(({ x }) => x) }
}

test.each([
  ['AUTO', 'RTL', [170, 120]],
  ['RTL', 'LTR', [170, 120]],
  ['LTR', 'RTL', [0, 30]]
] as const)('a row set to %s in a sheet set to %s starts at %p', (own, around, starts) => {
  const page = sheet({ layoutDirection: around }, { layoutDirection: own })
  computeAllLayouts(page.graph, page.outer.id)
  expect(page.starts()).toEqual([...starts])
})

test('turning a sheet around turns the rows deep in it', () => {
  const page = sheet({ layoutDirection: 'LTR' }, { layoutDirection: 'AUTO' }, true)
  const editor = createEditor({ graph: page.graph })
  editor.updateNodeWithUndo(page.outer.id, { layoutDirection: 'RTL' }, 'Change direction')
  expect(page.starts()).toEqual([170, 120])
})
