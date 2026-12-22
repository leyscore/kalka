import { expect, spyOn, test } from 'bun:test'

import { loadPageTransaction } from '#fig/document/load-transaction'
import type { AssemblyState } from '#fig/document/materialize'

import { SceneGraph } from '@kalka/scene-graph'

const nothing = new Set<string>()
const nothingNeeded = {
  contentIds: nothing,
  ancestorIds: nothing,
  missingIds: nothing,
  missingComponentIds: nothing,
  missingSlotContentIds: nothing,
  externalPreferredKeys: nothing
}

/** A document some layers of a file are already in, by the ids of their records. */
const opened = (graph: SceneGraph, sources = new Map<string, string>()): AssemblyState => ({
  graph,
  nextImportedId: 10,
  recordIds: new Set(),
  sources,
  components: new Map(),
  componentIds: new Map(),
  savedSizeNodes: new Set()
})

test('a page that fails to load leaves the document as it was, and tells nobody', () => {
  const graph = new SceneGraph()
  const [{ id: pageId }] = graph.getPages()
  const [button, link] = ['Button', 'Link'].map((name) =>
    graph.createNode('COMPONENT', pageId, { name })
  )
  const placed = graph.createInstance(button.id, pageId)
  if (!placed) throw new Error('The component has no instance')

  const needed = { ...nothingNeeded, contentIds: new Set(['placed']) }
  const state = opened(graph, new Map([['placed', placed.id]]))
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

test('a page that fails to load gives back the pages it was not known to touch', () => {
  const graph = new SceneGraph()
  const other = graph.addPage('Other')
  const kept = graph.createNode('FRAME', other.id)
  const load = () => {
    graph.createNode('FRAME', other.id)
    graph.updateNode(other.id, { name: 'Half loaded' })
    graph.createNode('FRAME', graph.addPage('New').id)
    throw new Error('Broken')
  }

  expect(() => loadPageTransaction(opened(graph), nothingNeeded, load)).toThrow('Broken')

  expect(graph.getNode(other.id)).toMatchObject({ name: 'Other', childIds: [kept.id] })
  expect(graph.getPages().some(({ name }) => name === 'New')).toBe(false)
})

test('the other pages are not copied for a page that loads', () => {
  const graph = new SceneGraph()
  for (let number = 1; number <= 20; number++) graph.addPage(`Page ${number}`)
  const clone = spyOn(globalThis, 'structuredClone')
  try {
    loadPageTransaction(opened(graph), nothingNeeded, () => undefined)
    expect(clone.mock.calls.length).toBeLessThan(3)
  } finally {
    clone.mockRestore()
  }
})
