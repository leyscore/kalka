import { expect, test } from 'bun:test'

import { bufferOf, draw } from '#core-tests/helpers/fig/file'
import { add, box } from '#core-tests/helpers/sketch'

import { parseFigFile } from '@kalka/core/io'
import { computeAllLayouts } from '@kalka/core/layout'

import { archiveChanges } from '#core/kiwi/fig/session/archive-changes'

import { named } from '../roundtrip/reopen'

const LAYERS = ['First', 'Second', 'Third']

/** Opens a row whose layers are all at its start in the file, and lays it out as the app does. */
async function openRow() {
  const file = await draw((graph) => {
    const row = add(graph, 'FRAME', 'Row', {
      ...box(0, 0, 300, 40),
      layoutMode: 'HORIZONTAL',
      itemSpacing: 10
    })
    for (const name of LAYERS) add(graph, 'RECTANGLE', name, box(0, 0, 50, 20), row)
  })
  const graph = await parseFigFile(bufferOf(file))
  const pageId = graph.getPages()[0].id
  graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph, pageId))
  const changed = () => {
    const touched = new Set(archiveChanges(graph)?.touched)
    return LAYERS.filter((name) => touched.has(named(graph, name).id))
  }
  return { graph, pageId, changed }
}

test('laying a page out as it opens is no change to its file', async () => {
  const { graph } = await openRow()
  expect(named(graph, 'Second').x).toBe(60)
  expect([...(archiveChanges(graph)?.touched ?? [])]).toEqual([])
})

test('laying it out after an edit changes the layers that move', async () => {
  const { graph, pageId, changed } = await openRow()
  graph.updateNode(named(graph, 'First').id, { width: 80 })
  computeAllLayouts(graph, pageId)
  expect(changed()).toEqual(LAYERS)
})
