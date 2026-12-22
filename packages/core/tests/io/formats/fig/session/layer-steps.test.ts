import { expect, test } from 'bun:test'

import { exportFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import { SceneGraph } from '@kalka/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import { createPopulationWorkerClient } from '#core/kiwi/fig/population/client'
import { applyFigPopulationDelta } from '#core/kiwi/fig/population/delta'
import type { FigSessionPopulateRequest, FigSessionResponse } from '#core/kiwi/fig/session/protocol'
import { LAYER_STEP_NODES, openReaderSession } from '#core/kiwi/fig/session/reader'

/** Opening the large document takes a few seconds on a slow machine. */
const LARGE_DOCUMENT_MS = 30_000

/** A first page of frames whose layers add up to about three steps after the first, and a second page. */
async function largeDocument(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  graph.interVersion = '3.19'
  const page = graph.getPages()[0]
  const perFrame = 100
  const frames = Math.ceil((LAYER_STEP_NODES * 5) / perFrame)
  for (let index = 0; index < frames; index++) {
    const frame = graph.createNode('FRAME', page.id, { name: `Frame ${index}`, x: index * 200 })
    for (let child = 0; child < perFrame; child++)
      graph.createNode('RECTANGLE', frame.id, { name: `Box ${child}` })
  }
  graph.createNode('TEXT', graph.addPage('Second').id, { text: 'Second' })
  return exportFigFile(graph)
}

function shape(graph: SceneGraph): unknown {
  return [...graph.nodeEntries()]
    .map(([id, node]) => [id, node.type, node.name, node.parentId, node.childIds])
    .toSorted((left, right) => String(left[0]).localeCompare(String(right[0])))
}

test(
  'a large first page opens with its first artboards and then loads the rest in steps',
  async () => {
    const bytes = await largeDocument()
    const whole = openReaderSession(bytes.slice().buffer, 'first-page')
    const opened = openReaderSession(bytes.slice().buffer, 'first-layers')
    // The main thread receives the graph as it opened, then each step's delta.
    const received = deserializeSceneGraph(serializeSceneGraph(opened.graph))
    const pageId = received.getPages()[0].id
    const firstFrames = received.getChildren(pageId).length

    expect(firstFrames).toBeGreaterThan(0)
    expect(firstFrames).toBeLessThan(whole.graph.getChildren(pageId).length)
    let steps = 0
    for (;;) {
      const result = opened.populate(pageId, undefined, true)
      // Posting the result copies it, as the delta shares lists with the worker's graph.
      applyFigPopulationDelta(received, structuredClone(result.delta))
      steps++
      if (result.pageComplete) break
      expect(steps).toBeLessThan(10)
    }

    expect(steps).toBeGreaterThan(1)
    expect(shape(received)).toEqual(shape(whole.graph))
    // A later full load of the page has nothing left to add.
    expect(opened.populate(pageId).populated).toBe(false)
  },
  LARGE_DOCUMENT_MS
)

test(
  'a step loaded ahead of its request reaches the main thread with the next delta',
  async () => {
    const bytes = await largeDocument()
    const whole = openReaderSession(bytes.slice().buffer, 'first-page')
    const opened = openReaderSession(bytes.slice().buffer, 'first-layers')
    const received = deserializeSceneGraph(serializeSceneGraph(opened.graph))
    const pageId = received.getPages()[0].id

    // The next step is read ahead, then the page is asked for whole: that delta carries both.
    opened.prepareNextStep(pageId)
    const loadedAhead = opened.graph.nodeCount
    expect(loadedAhead).toBeGreaterThan(received.nodeCount)
    const result = opened.populate(pageId)
    applyFigPopulationDelta(received, structuredClone(result.delta))

    expect(result.populated).toBe(true)
    expect(result.pageComplete).toBe(true)
    expect(shape(received)).toEqual(shape(whole.graph))
  },
  LARGE_DOCUMENT_MS
)

test(
  'a step asked for after it was read ahead adds no more than that step',
  async () => {
    const bytes = await largeDocument()
    const opened = openReaderSession(bytes.slice().buffer, 'first-layers')
    const pageId = opened.graph.getPages()[0].id
    opened.prepareNextStep(pageId)
    const loadedAhead = opened.graph.nodeCount
    const result = opened.populate(pageId, undefined, true)

    expect(opened.graph.nodeCount).toBe(loadedAhead)
    expect(result.delta.created.length).toBeGreaterThan(0)
  },
  LARGE_DOCUMENT_MS
)

test('the worker client says whether a step left the page whole', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  let request: FigSessionPopulateRequest | undefined
  const port = {
    onmessage: null as ((event: MessageEvent<FigSessionResponse>) => void) | null,
    start: () => undefined,
    close: () => undefined,
    postMessage(message: FigSessionPopulateRequest) {
      request = message
    }
  }
  const worker = {
    terminate: () => undefined,
    postMessage: () => undefined,
    onerror: null,
    onmessage: null
  }
  const client = createPopulationWorkerClient(graph, worker, port)
  const answer = (pageComplete: boolean) => {
    if (!request) throw new Error('Missing request')
    port.onmessage?.(
      new MessageEvent<FigSessionResponse>('message', {
        data: {
          type: 'population-result',
          requestId: request.requestId,
          baseRevision: request.baseRevision,
          populated: true,
          pageComplete,
          delta: { created: [], updated: [], deleted: [], instanceIndex: [], populatedRootIds: [] }
        }
      })
    )
  }
  try {
    const first = client.populateStep(page.id)
    expect(request?.step).toBe(true)
    answer(false)
    expect(await first).toEqual({ populated: true, complete: false })
    const last = client.populateStep(page.id)
    answer(true)
    expect(await last).toEqual({ populated: true, complete: true })
  } finally {
    client.terminate()
  }
})
