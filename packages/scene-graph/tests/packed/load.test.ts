import { expect, test } from 'bun:test'

import { breakpointsOf, packLayers, SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** A document, and the same one still without its frame: what another thread adds to it. */
function build() {
  const source = new SceneGraph()
  const page = source.getPages()[0].id
  const graph = new SceneGraph()
  graph.replaceNodes(new Map([...source.nodeEntries()].map(([id, node]) => [id, { ...node }])))
  graph.enableNodePacking()

  const component = source.createNode('COMPONENT', page, { name: 'Button' })
  const label = source.createNode('TEXT', component.id, { name: 'Label', text: 'Go', x: 4 })
  const instance = source.createInstance(component.id, page)
  if (!instance) throw new Error('Expected an instance')
  source.updateNode(instance.childIds[0], { text: 'Stop' })
  const nodes = [...source.getAllNodes()].filter((node) => !graph.hasNode(node.id))
  return { source, graph, page, component, label, nodes }
}

test('layers packed on another thread are the same once loaded', () => {
  const { source, graph, page, nodes } = build()
  const packed = structuredClone(packLayers(nodes))
  expect(packed.parentIds).toEqual([page])
  graph.loadPackedNodes(packed)
  expect([...graph.nodeIds()]).toEqual([...source.nodeIds()])
  for (const node of nodes) expect(graph.getNode(node.id)).toEqual(node)
})

test('loaded layers are told of together, or one by one to who asks for no more', () => {
  const { graph, page, nodes } = build()
  const ids = nodes.map((node) => node.id)
  const events: unknown[] = []
  const created: string[] = []
  const observed: string[] = []
  graph.onNodeEvents({
    created: () => events.push('created'),
    loaded: (loadedIds, parentIds) => events.push([loadedIds, parentIds])
  })
  graph.onNodeEvents({ created: (node) => created.push(node.id) })
  graph.observeNodeChanges({
    created: (node: SceneNode) => observed.push(node.id),
    before: () => undefined
  })
  graph.loadPackedNodes(packLayers(nodes))
  expect(events).toEqual([[ids, [page]]])
  expect(created).toEqual(ids)
  expect(observed).toEqual(ids)
})

test('a graph that has one of the layers, or does not pack, takes in none', () => {
  const { graph, page, nodes } = build()
  const packed = packLayers(nodes)
  expect(() => new SceneGraph().loadPackedNodes(packed)).toThrow()

  graph.createNodeWithId(nodes[1].id, 'FRAME', page)
  const before = [...graph.nodeIds()]
  expect(() => graph.loadPackedNodes(packed)).toThrow()
  expect([...graph.nodeIds()]).toEqual(before)
})

test('some fields of many layers read the same, packed or not', () => {
  const { source, graph, label, nodes } = build()
  graph.loadPackedNodes(packLayers(nodes))
  const ids = ['missing', ...nodes.map((node) => node.id)]
  const fields = ['type', 'name', 'text', 'x', 'visible', 'fills', 'childIds'] as const
  const read = (from: SceneGraph) =>
    from
      .readNodeFields(ids, fields)
      .map((node) => [node.id, ...fields.map((field) => node[field])])
  expect(read(graph)).toEqual(read(source))
  expect(read(graph)).toHaveLength(nodes.length)
  // An object in use is what is read, not what was packed.
  graph.updateNode(label.id, { name: 'Renamed' })
  expect(graph.readNodeFields([label.id], ['name'])[0].name).toBe('Renamed')
})

test('a loaded breakpoint is found from the artboard it follows', () => {
  const { source, graph, page, component } = build()
  expect(breakpointsOf(graph, component.id)).toEqual([])
  source.createNode('FRAME', page, { name: 'Phone', responsiveSource: component.id })
  const nodes = [...source.getAllNodes()].filter((node) => !graph.hasNode(node.id))
  graph.loadPackedNodes(packLayers(nodes))
  graph.setNodeFieldsRaw(page, { childIds: [...(source.getNode(page)?.childIds ?? [])] })
  expect(breakpointsOf(graph, component.id).map(({ root }) => root.name)).toEqual(['Phone'])
})
