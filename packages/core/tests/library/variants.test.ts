import { describe, expect, test } from 'bun:test'

import {
  createLibraryRevision,
  discoverPublishableLibraryChanges,
  ensureLibraryAssetKeys,
  libraryAssetKeyForComponent,
  materializeLibraryAsset,
  planOutdatedLibraryInstances,
  validateLibraryRevision
} from '@kalka/core/library'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** A set with a small and a large button, whose variants have keys when `variantKeys` is on. */
function buttonSet(graph: SceneGraph, width: number, variantKeys = false) {
  const [page] = graph.getPages()
  const set = graph.createNode('COMPONENT_SET', page.id, { name: 'Button', componentKey: 'button' })
  const [small, large] = ['Small', 'Large'].map((size, index) =>
    graph.createNode('COMPONENT', set.id, {
      name: `Size=${size}`,
      componentKey: variantKeys ? `button-${size.toLowerCase()}` : null,
      componentPropertyValues: { Size: size },
      y: index * 100,
      width: width * (index + 1)
    })
  )
  return { set, small, large }
}

function cardUsing(graph: SceneGraph, component: SceneNode): SceneNode {
  const [page] = graph.getPages()
  const card = graph.createNode('COMPONENT', page.id, { name: 'Card', componentKey: 'card' })
  graph.createInstance(component.id, card.id)
  return card
}

const hashOf = (revision: { manifest: { assets: { key: string; contentHash: string }[] } }) =>
  Object.fromEntries(revision.manifest.assets.map((asset) => [asset.key, asset.contentHash]))

describe('publishing components that use others without a key', () => {
  test('a variant without a key can be used, whether its set is published or not', async () => {
    const graph = new SceneGraph()
    const { large } = buttonSet(graph, 80)
    const card = cardUsing(graph, large)
    const all = await createLibraryRevision({ libraryId: 'kit', name: 'Kit', graph })
    const alone = await createLibraryRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph,
      assetNodeIds: [card.id]
    })
    await validateLibraryRevision(all)
    await validateLibraryRevision(alone)
    expect(hashOf(all).card).toBe(hashOf(alone).card)
  })

  test('changing the variant changes what uses it', async () => {
    const graph = new SceneGraph()
    const { large } = buttonSet(graph, 80)
    cardUsing(graph, large)
    const before = await createLibraryRevision({ libraryId: 'kit', name: 'Kit', graph })
    graph.updateNode(large.id, { opacity: 0.5 })
    const { changes } = await discoverPublishableLibraryChanges(before, graph)
    expect(changes.map((change) => change.asset.key).sort()).toEqual(['button', 'card'])
  })

  test('a component published later does not make the one that uses it look modified', async () => {
    const graph = new SceneGraph()
    const [page] = graph.getPages()
    const icon = graph.createNode('COMPONENT', page.id, { name: 'Icon' })
    const card = cardUsing(graph, icon)
    const assigned = ensureLibraryAssetKeys(graph, [card.id])
    expect(assigned.map((assignment) => assignment.nodeId)).toEqual([card.id])
    const first = await createLibraryRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph,
      assetNodeIds: [card.id]
    })
    ensureLibraryAssetKeys(graph)
    const { changes } = await discoverPublishableLibraryChanges(first, graph)
    expect(changes.map((change) => `${change.kind}:${change.asset.key}`)).toEqual(['added:icon'])
  })
})

describe('updating instances of variants', () => {
  for (const variantKeys of [false, true]) {
    test(`plans the same variant when variants have ${variantKeys ? 'keys' : 'no key'}`, async () => {
      const publish = (width: number, previousRevisionId?: string) => {
        const graph = new SceneGraph()
        buttonSet(graph, width, variantKeys)
        return createLibraryRevision({ libraryId: 'kit', name: 'Kit', graph, previousRevisionId })
      }
      const first = await publish(80)
      const latest = await publish(120, first.manifest.revisionId)
      const consumer = new SceneGraph()
      const { componentSetId } = materializeLibraryAsset(consumer, first, 'button')
      const large = consumer.getChildren(componentSetId ?? '')[1]
      const instance = consumer.createInstance(large.id, consumer.getPages()[0].id)
      expect(libraryAssetKeyForComponent(consumer, large.id)).toBe('button')
      const next = materializeLibraryAsset(consumer, latest, 'button')
      const target = consumer.getChildren(next.componentSetId ?? '')[1]

      expect(
        planOutdatedLibraryInstances(consumer, latest, { assetKeys: new Set(['button']) })
      ).toEqual([
        {
          instanceId: instance?.id ?? 'not made',
          from: large.id,
          to: target.id,
          fallback: false
        }
      ])
    })
  }
})
