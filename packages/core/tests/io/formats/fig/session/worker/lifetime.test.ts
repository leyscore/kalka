import { expect, mock, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  registerFigPopulationWorker,
  registerOriginalArchiveRequest,
  releaseFigPopulationWorker,
  requestOriginalArchive
} from '#core/kiwi/fig/population/client'
import { createFigSessionWorker } from '#core/kiwi/fig/session/client'

test.each([
  ['is used while the document is as it was', false],
  ['is dropped when the document changed while it was on its way', true]
])('the file the worker keeps %s', async (_what, edited) => {
  const graph = new SceneGraph()
  const bytes = Uint8Array.of(80, 75)
  const reply = Promise.withResolvers<Uint8Array>()
  registerOriginalArchiveRequest(graph, () => reply.promise)
  const asked = requestOriginalArchive(graph)

  if (edited) graph.updateNode(graph.rootId, { name: 'Renamed' })
  reply.resolve(bytes)

  expect(await asked).toBe(edited ? null : bytes)
  releaseFigPopulationWorker(graph)
})

test('a document too large for the worker still stops it when it closes', () => {
  const graph = new SceneGraph()
  // Creating that many layers takes seconds, and only their number counts here.
  Object.defineProperty(graph, 'nodeCount', { value: 200_001 })
  const terminate = mock()
  const close = mock()
  const worker = { terminate } as Partial<Worker> as Worker
  const port = { postMessage: mock(), close } as Partial<MessagePort> as MessagePort

  registerFigPopulationWorker(graph, worker, port)
  expect(terminate).not.toHaveBeenCalled()
  releaseFigPopulationWorker(graph)

  expect(terminate).toHaveBeenCalledTimes(1)
  expect(close).toHaveBeenCalledTimes(1)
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
