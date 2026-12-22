import { expect, spyOn, test } from 'bun:test'

import { loadPageTransaction } from '#fig/document/load-transaction'
import type { AssemblyState } from '#fig/document/materialize'

import { SceneGraph } from '@kalka/scene-graph'

const NOTHING_SELECTED = {
  contentIds: new Set<string>(),
  ancestorIds: new Set<string>(),
  missingIds: new Set<string>(),
  missingComponentIds: new Set<string>(),
  missingSlotContentIds: new Set<string>(),
  externalPreferredKeys: new Set<string>()
}

const assembling = (graph: SceneGraph): AssemblyState => ({
  graph,
  nextImportedId: 10,
  recordIds: new Set(),
  sources: new Map(),
  components: new Map(),
  componentIds: new Map(),
  savedSizeNodes: new Set()
})

test('failed page mutation restores changed existing instance indexes and object identity', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const a = graph.createNode('COMPONENT', page.id)
  const b = graph.createNode('COMPONENT', page.id)
  const instance = graph.createInstance(a.id, page.id)
  if (!instance) throw new Error('Missing instance')
  const state: AssemblyState = {
    graph,
    nextImportedId: 10,
    recordIds: new Set(),
    sources: new Map([['instance', instance.id]]),
    components: new Map(),
    componentIds: new Map(),
    savedSizeNodes: new Set()
  }
  let events = 0
  graph.onNodeEvents({
    updated: () => {
      events++
    }
  })
  expect(() =>
    loadPageTransaction(
      state,
      {
        contentIds: new Set(['instance']),
        ancestorIds: new Set(),
        missingIds: new Set(),
        missingComponentIds: new Set(),
        missingSlotContentIds: new Set(),
        externalPreferredKeys: new Set()
      },
      () => {
        state.nextImportedId++
        state.sources.set('partial', instance.id)
        state.componentIds.set('partial', b.id)
        state.savedSizeNodes.add(instance.id)
        graph.createNode('INSTANCE', page.id, { componentId: b.id })
        graph.updateNode(instance.id, { componentId: b.id, name: 'Partial' })
        throw new Error('Fail after update')
      }
    )
  ).toThrow('Fail after update')
  expect(graph.getNode(instance.id)).toBe(instance)
  expect(instance.componentId).toBe(a.id)
  expect(graph.instanceIndex.get(a.id)?.has(instance.id)).toBe(true)
  expect(graph.instanceIndex.get(b.id)?.has(instance.id) ?? false).toBe(false)
  expect(state.sources.has('partial')).toBe(false)
  expect(state.componentIds.has('partial')).toBe(false)
  expect(state.savedSizeNodes.has(instance.id)).toBe(false)
  expect(graph.getChildren(page.id)).toHaveLength(3)
  expect(events).toBe(0)
  expect(state.nextImportedId).toBe(10)
})

test('a failed load takes its layers back out of a page it did not name', () => {
  const graph = new SceneGraph()
  const page = graph.addPage('Other')
  const kept = graph.createNode('FRAME', page.id)
  expect(() =>
    loadPageTransaction(assembling(graph), NOTHING_SELECTED, () => {
      graph.createNode('FRAME', page.id)
      graph.updateNode(page.id, { name: 'Partial' })
      const added = graph.addPage('Added')
      graph.createNode('FRAME', added.id)
      throw new Error('Fail after update')
    })
  ).toThrow('Fail after update')
  expect(graph.getNode(page.id)?.childIds).toEqual([kept.id])
  expect(graph.getNode(page.id)?.name).toBe('Other')
  expect(graph.getPages().map((each) => each.name)).not.toContain('Added')
})

test('loading a page copies none of the pages it leaves alone', () => {
  const graph = new SceneGraph()
  for (let index = 0; index < 20; index++) graph.addPage(`Page ${index}`)
  const copy = spyOn(globalThis, 'structuredClone')
  loadPageTransaction(assembling(graph), NOTHING_SELECTED, () => undefined)
  const copies = copy.mock.calls.length
  copy.mockRestore()
  expect(copies).toBeLessThan(3)
})
