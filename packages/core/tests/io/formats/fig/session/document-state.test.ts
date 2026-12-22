import { afterEach, expect, test } from 'bun:test'

import { bufferOf, draw } from '#core-tests/helpers/fig/file'
import { inertPopulationWorker, manualPopulation } from '#core-tests/helpers/fig/population-worker'
import { add } from '#core-tests/helpers/sketch'

import { createEditor } from '@kalka/core/editor'
import type { SceneGraph } from '@kalka/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import {
  registerFigPopulationWorker,
  releaseFigPopulationWorker
} from '#core/kiwi/fig/population/client'
import { applyFigPopulationDelta } from '#core/kiwi/fig/population/delta'
import {
  recoverReaderPage,
  registerReaderRecovery,
  updateReaderRecovery
} from '#core/kiwi/fig/session/document-state'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

const opened: SceneGraph[] = []
afterEach(() => opened.splice(0).forEach(releaseFigPopulationWorker))

/** A file of a shape on each page, open at its first page here, and in the reader of a worker. */
async function openWithReader() {
  const file = await draw((graph) => {
    add(graph, 'RECTANGLE', 'One')
    add(graph, 'RECTANGLE', 'Two', {}, graph.addPage('Second'))
    add(graph, 'RECTANGLE', 'Three', {}, graph.addPage('Third'))
  })
  const reader = openReaderSession(bufferOf(file), 'first-page')
  const graph = deserializeSceneGraph(serializeSceneGraph(reader.graph))
  registerReaderRecovery(graph, bufferOf(file), structuredClone(reader.checkpoint()))
  opened.push(graph)
  const pageIds = graph.getPages().map(({ id }) => id)
  const layersOn = (index: number) => graph.getChildren(pageIds[index])
  return { reader, graph, pageIds, layersOn }
}

test('a page whose answer came too late is not taken for a loaded one', async () => {
  const { reader, graph, pageIds, layersOn } = await openWithReader()
  const { client, answer } = manualPopulation(graph)
  try {
    const loading = client.populate(pageIds[1])
    graph.updateNode(graph.rootId, { name: 'Edited meanwhile' })
    answer(reader.populate(pageIds[1]))

    expect(await loading).toBeNull()
    expect(layersOn(1)).toEqual([])
    expect(recoverReaderPage(graph, pageIds[1])).toBe(true)
    expect(layersOn(1).map(({ name }) => name)).toEqual(['Two'])
    expect(graph.getNode(graph.rootId)?.name).toBe('Edited meanwhile')
  } finally {
    client.terminate()
  }
})

test('without its worker, an edited document reads the pages left by itself', async () => {
  const { reader, graph, pageIds, layersOn } = await openWithReader()
  const { delta, checkpoint } = structuredClone(reader.populate(pageIds[1]))
  if (!checkpoint) throw new Error('No checkpoint')
  applyFigPopulationDelta(graph, delta)
  updateReaderRecovery(graph, checkpoint)
  registerFigPopulationWorker(graph, inertPopulationWorker())
  const editor = createEditor({ graph })
  const [[one], [two]] = [layersOn(0), layersOn(1)]
  graph.updateNode(one.id, { name: 'Edited' })

  await editor.preparePage(pageIds[2])

  expect(editor.graph).toBe(graph)
  expect(graph.getNode(one.id)).toBe(one)
  expect(layersOn(1)).toEqual([two])
  expect([0, 1, 2].map((index) => layersOn(index)[0].name)).toEqual(['Edited', 'Two', 'Three'])

  releaseFigPopulationWorker(graph)
  expect(() => recoverReaderPage(graph, pageIds[2])).toThrow('No reader recovery state')
})
