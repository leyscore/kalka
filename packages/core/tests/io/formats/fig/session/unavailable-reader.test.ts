import { expect, test } from 'bun:test'

import { manualPopulation } from '#core-tests/helpers/fig/population-worker'

import { createEditor } from '@kalka/core/editor'

import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'

test('a page made here opens, empty, while the reader of the file does not answer', async () => {
  const { graph, preparePage } = createEditor()
  const pageId = graph.addPage('Made after the file').id
  manualPopulation(graph)
  graph.updateNode(graph.rootId, { name: 'Edited since' })

  const ready = await preparePage(pageId).finally(() => releaseFigPopulationWorker(graph))
  expect(ready).toMatchObject({ pageId })
  expect(graph.getNode(pageId)?.childIds).toEqual([])
})
