import { expect, test } from 'bun:test'

import { loadPageTransaction } from '#fig/document/load-transaction'
import type { AssemblyState } from '#fig/document/materialize'

import { SceneGraph } from '@kalka/scene-graph'

test('a page that fails to load leaves the document as it was, and tells nobody', () => {
  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  const [button, link] = ['Button', 'Link'].map((name) =>
    graph.createNode('COMPONENT', pageId, { name })
  )
  const placed = graph.createInstance(button.id, pageId)
  if (!placed) throw new Error('The component has no instance')

  const nothing = new Set<string>()
  const needed = {
    contentIds: new Set(['placed']),
    ancestorIds: nothing,
    missingIds: nothing,
    missingComponentIds: nothing,
    missingSlotContentIds: nothing,
    externalPreferredKeys: nothing
  }
  const state: AssemblyState = {
    graph,
    nextImportedId: 10,
    recordIds: new Set(),
    sources: new Map([['placed', placed.id]]),
    components: new Map(),
    componentIds: new Map(),
    savedSizeNodes: new Set()
  }
  const layersBefore = structuredClone([...graph.nodeEntries()])
  const told: string[] = []
  graph.onNodeEvents({ updated: (id) => void told.push(id) })

  const load = () => {
    graph.updateNode(placed.id, { name: 'Half loaded', componentId: link.id })
    graph.createNode('INSTANCE', pageId, { componentId: link.id })
    state.nextImportedId += 1
    state.sources.set('half', placed.id)
    state.componentIds.set('half', link.id)
    state.savedSizeNodes.add(placed.id)
    throw new Error('The rest of the page is broken')
  }
  expect(() => loadPageTransaction(state, needed, load)).toThrow('The rest of the page is broken')

  expect([...graph.nodeEntries()]).toEqual(layersBefore)
  // Whoever holds the layer still holds the one in the document.
  expect(graph.getNode(placed.id)).toBe(placed)
  expect(graph.getInstances(button.id)).toEqual([placed])
  expect(graph.getInstances(link.id)).toEqual([])
  expect(state).toMatchObject({
    nextImportedId: 10,
    sources: new Map([['placed', placed.id]]),
    componentIds: new Map(),
    savedSizeNodes: new Set()
  })
  expect(told).toEqual([])
})
