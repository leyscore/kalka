import { expect, mock, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  figPopulationWorker,
  registerFigPopulationWorker,
  releaseFigPopulationWorker
} from '#core/kiwi/fig/population/client'
import { registerFigArchive, workerFigArchive } from '#core/kiwi/fig/session/archive'
import { createFigSessionWorker } from '#core/kiwi/fig/session/client'
import { keepOriginalFigArchive, originalFigArchive } from '#core/kiwi/fig/session/original-archive'

test.each([
  ['is used while the document is as it was', false],
  ['is dropped when the document changed while it was on its way', true]
])('the file the worker keeps %s', async (_what, edited) => {
  const graph = new SceneGraph()
  const bytes = Uint8Array.of(80, 75)
  const reply = Promise.withResolvers<Uint8Array>()
  keepOriginalFigArchive(graph, () => reply.promise)
  const asked = originalFigArchive(graph)

  if (edited) graph.updateNode(graph.rootId, { name: 'Renamed' })
  reply.resolve(bytes)

  expect(await asked).toBe(edited ? null : bytes)
  releaseFigPopulationWorker(graph)
})

test('a document too large to load pages through the worker still stops it when it closes', () => {
  const graph = new SceneGraph()
  // Creating that many layers takes seconds, and only their number counts here.
  Object.defineProperty(graph, 'nodeCount', { value: 200_001 })
  const sent: string[] = []
  const worker = { onerror: null, terminate: mock(), addEventListener: () => undefined }
  const port = {
    onmessage: null,
    postMessage: ({ type }: { type: string }) => void sent.push(type),
    start: () => undefined,
    close: mock(),
    addEventListener: () => undefined
  }
  const archive = workerFigArchive(port, worker, () => {
    throw new Error('The worker still has the file')
  })
  registerFigArchive(graph, archive)

  registerFigPopulationWorker(graph, { worker, port, stop: archive.dropWorker })
  expect(figPopulationWorker(graph)).toBeUndefined()
  expect(sent).toEqual(['retire'])
  expect(worker.terminate).not.toHaveBeenCalled()
  releaseFigPopulationWorker(graph)

  expect(sent).toEqual(['retire', 'dispose'])
  expect(worker.terminate).toHaveBeenCalledTimes(1)
  expect(port.close).toHaveBeenCalledTimes(1)
})

test.serial('where there are no workers, asking for one says so', () => {
  const { Worker } = globalThis
  Reflect.deleteProperty(globalThis, 'Worker')
  try {
    expect(createFigSessionWorker).toThrow('unavailable')
  } finally {
    globalThis.Worker = Worker
  }
})
