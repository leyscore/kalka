import { expect, test } from 'bun:test'

import { captureGraphCheckpoint } from '#scene-graph/checkpoint'

import { SceneGraph } from '@kalka/scene-graph'

function packAll(graph: SceneGraph): void {
  for (let round = 0; round < 4; round++) while (graph.packIdleNodes(1000));
}

async function collect(): Promise<void> {
  // Whatever this turn read stays alive until it ends.
  await Bun.sleep(1)
  Bun.gc(true)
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

test('finding nodes by type or by field gives the same nodes, packed or not', async () => {
  const { graph, page, frame, text } = build()
  const hidden = graph.createNode('RECTANGLE', frame, { visible: false }).id
  const plain = graph.createNode('RECTANGLE', page).id
  const component = graph.createNode('COMPONENT', page, { htmlClasses: ['card'] }).id
  // Set and then put back: no longer different from a new node's.
  graph.updateNode(plain, { htmlClasses: ['card'] })
  graph.updateNode(plain, { htmlClasses: [] })
  const find = () => ({
    texts: graph.nodesOfType('TEXT').map((node) => node.id),
    mixed: graph.nodesOfType('COMPONENT', 'RECTANGLE').map((node) => node.id),
    none: [...graph.nodesOfType(), ...graph.nodesOfType('STAR'), ...graph.nodesNamed('Star')],
    among: graph.idsOfType([component, 'gone', text, plain], 'TEXT', 'RECTANGLE'),
    named: graph.nodesNamed('Rect').map((node) => node.id),
    hidden: graph.nodesSetting('visible').map((node) => node.id),
    holding: graph.nodeIdsHolding('htmlClasses', 'card'),
    either: graph.nodesSetting('visible', 'htmlClasses').map((node) => node.id)
  })
  const expected = {
    texts: [text],
    mixed: [hidden, plain, component],
    none: [],
    among: [text, plain],
    named: [hidden, plain],
    hidden: [hidden],
    holding: [component],
    either: [hidden, component]
  }
  expect(find()).toEqual(expected)
  await writePacked(graph, () => undefined)
  expect(find()).toEqual(expected)
  // One of them is an object again, and still found in its place.
  graph.updateNode(plain, { visible: false })
  expect(graph.nodesSetting('visible').map((node) => node.id)).toEqual([hidden, plain])
  expect(graph.nodesOfType('RECTANGLE').map((node) => node.id)).toEqual([hidden, plain])
  expect(graph.idsOfType([text, plain], 'RECTANGLE')).toEqual([plain])
  // None is packed, and one is an object.
  graph.updateNode(plain, { name: 'Alone', htmlClasses: ['alone'] })
  expect(graph.nodesNamed('Alone').map((node) => node.id)).toEqual([plain])
  expect(graph.nodeIdsHolding('htmlClasses', 'alone')).toEqual([plain])
})

test('the ids inside a layer come in the order of the tree, packed or not', async () => {
  const { graph, page, frame, text } = build()
  const badge = graph.createNode('FRAME', frame, { name: 'Badge' }).id
  const count = graph.createNode('TEXT', badge, { name: 'Count', text: '3' }).id
  const footer = graph.createNode('FRAME', page, { name: 'Footer' }).id
  const inOrder = [frame, text, badge, count, footer]
  expect(graph.idsInside(page)).toEqual(inOrder)

  packAll(graph)
  await collect()
  expect(graph.idsInside(page)).toEqual(inOrder)
  expect(graph.idsInside(badge)).toEqual([count])
  expect(graph.idsInside(count)).toEqual([])
  expect(graph.idsInside('gone')).toEqual([])
  expect(graph.countDescendants(page)).toBe(inOrder.length)
  expect(graph.countDescendants(badge)).toBe(1)
})
