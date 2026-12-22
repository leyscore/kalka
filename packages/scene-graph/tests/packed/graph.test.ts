import { expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'
import { captureGraphCheckpoint } from '#scene-graph/checkpoint'

function packAll(graph: SceneGraph): void {
  for (let round = 0; round < 4; round++) while (graph.packIdleNodes(1000));
}

async function collect(): Promise<void> {
  for (let round = 0; round < 3; round++) {
    await Bun.sleep(1)
    Bun.gc(true)
  }
}

function build() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', page, { name: 'Card' }).id
  const text = graph.createNode('TEXT', frame, { name: 'Title', text: 'Hello' }).id
  graph.enableNodePacking()
  return { graph, page, frame, text }
}

/** Runs `write` on layers whose objects are gone, then lets go of what it wrote. */
async function writePacked(graph: SceneGraph, write: () => void): Promise<void> {
  packAll(graph)
  await collect()
  write()
  packAll(graph)
  await collect()
}

test('every way to write a layer lasts once its object is gone', async () => {
  const { graph, page, frame, text } = build()
  expect(graph.packsIdleNodes).toBe(true)

  await writePacked(graph, () => graph.updateNode(text, { text: 'Edited' }))
  expect(graph.getNode(text)?.text).toBe('Edited')

  await writePacked(graph, () => graph.setNodeFieldsRaw(text, { fontSize: 31 }))
  expect(graph.getNode(text)?.fontSize).toBe(31)

  await writePacked(graph, () => graph.updateNodePreview(frame, { x: 77 }))
  expect(graph.getNode(frame)?.x).toBe(77)

  let added = ''
  await writePacked(graph, () => {
    added = graph.createNode('RECTANGLE', frame).id
  })
  expect(graph.getNode(frame)?.childIds).toEqual([text, added])

  await writePacked(graph, () => graph.reorderChild(added, frame, 0))
  expect(graph.getNode(frame)?.childIds).toEqual([added, text])

  await writePacked(graph, () => graph.reparentNode(added, page))
  expect(graph.getNode(added)?.parentId).toBe(page)
  expect(graph.getNode(frame)?.childIds).toEqual([text])
  expect(graph.getNode(page)?.childIds).toEqual([frame, added])

  await writePacked(graph, () => graph.deleteNode(frame))
  expect([...graph.nodeIds()].sort()).toEqual([graph.rootId, page, added].sort())
})

test('a checkpoint restores a packed document', async () => {
  const { graph, text } = build()
  packAll(graph)
  await collect()
  const checkpoint = captureGraphCheckpoint(graph)
  graph.updateNode(text, { text: 'Wrong' })
  checkpoint.restore()
  expect(graph.packsIdleNodes).toBe(true)
  packAll(graph)
  expect(graph.getNode(text)?.text).toBe('Hello')
})
