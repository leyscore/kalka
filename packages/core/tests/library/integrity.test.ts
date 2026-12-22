import { describe, expect, test } from 'bun:test'

import {
  createLibraryRevision,
  deserializeLibraryRevision,
  isLibraryRevisionIntegrityError,
  materializeLibraryAsset,
  planOutdatedLibraryInstances,
  serializeLibraryRevision,
  validateLibraryRevision,
  type ComponentLibraryRevision
} from '@kalka/core/library'
import { SceneGraph } from '@kalka/scene-graph'

function publish(width: number, previousRevisionId?: string): Promise<ComponentLibraryRevision> {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  for (const key of ['button', 'card'])
    graph.createNode('COMPONENT', page.id, { name: key, componentKey: key, width })
  return createLibraryRevision({ libraryId: 'kit', name: 'Kit', graph, previousRevisionId })
}

const problemWith = (revision: ComponentLibraryRevision) =>
  validateLibraryRevision(revision).then(
    () => null,
    (error: unknown) => (isLibraryRevisionIntegrityError(error) ? error.message : error)
  )

describe('library revision integrity', () => {
  test('accepts a revision as published, and after a catalog stored it', async () => {
    const revision = await publish(80)
    expect(await problemWith(revision)).toBeNull()
    expect(
      await problemWith(deserializeLibraryRevision(serializeLibraryRevision(revision)))
    ).toBeNull()
  })

  test('refuses changed layers, a changed manifest and missing or repeated assets', async () => {
    const revision = await publish(80)
    const { manifest, graph } = revision
    const [button, card] = manifest.assets
    const withAssets = (assets: typeof manifest.assets) => ({
      graph,
      manifest: { ...manifest, assets }
    })
    expect(await problemWith(withAssets([{ ...button, name: 'Fake' }, card]))).toContain(
      'revision hash mismatch'
    )
    expect(await problemWith(withAssets([button, button]))).toContain('Duplicate')
    expect(await problemWith(withAssets([{ ...button, type: 'COMPONENT_SET' }]))).toContain(
      'type mismatch: button'
    )
    expect(await problemWith(withAssets([{ ...button, sourceNodeId: 'none' }]))).toContain(
      'source is missing'
    )
    graph.updateNode(card.sourceNodeId, { width: 81 })
    expect(await problemWith(revision)).toContain('content hash mismatch: card')
  })

  test('refuses images that would make the stored file too large', async () => {
    const revision = await publish(80)
    // Each byte takes several characters in the file, so this is under the image limit alone.
    revision.graph.images.set('photo', new Uint8Array(6 * 2 ** 20))
    expect(await problemWith(revision)).toContain('serialized revision byte limit')
  })
})

describe('stored library revisions', () => {
  test('share nothing with the revision, and keep only the bytes a view shows', async () => {
    const revision = await publish(80)
    const file = new Uint8Array([1, 2, 3, 4])
    revision.graph.images.set('dot', file.subarray(1, 3))
    const stored = serializeLibraryRevision(revision)
    file.fill(9)
    const [[, image]] = stored.graph.images
    expect([...image]).toEqual([2, 3])
    expect(image.buffer.byteLength).toBe(2)
  })

  test('a stored __proto__ key stays data', async () => {
    const stored = serializeLibraryRevision(await publish(80))
    const { nodes } = stored.graph
    const [[, layer]] = nodes
    const style: unknown = JSON.parse('{"__proto__":{"polluted":"yes"}}')
    Object.assign(layer, { style })
    const read = deserializeLibraryRevision(stored).graph.getNode(layer.id)?.style ?? {}
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype)
    expect(Reflect.get(read, 'polluted')).toBeUndefined()
  })
})

test('instances of one component are planned together, others are left where they are', async () => {
  const first = await publish(80)
  const latest = await publish(120, first.manifest.revisionId)
  const consumer = new SceneGraph()
  const [page] = consumer.getPages()
  const button = materializeLibraryAsset(consumer, first, 'button')
  const card = materializeLibraryAsset(consumer, first, 'card')
  const buttons = [1, 2, 3].map(() => {
    const instance = consumer.createInstance(button.componentId, page.id)
    return instance?.id ?? 'not made'
  })
  consumer.createInstance(card.componentId, page.id)
  const next = materializeLibraryAsset(consumer, latest, 'button')

  const plan = planOutdatedLibraryInstances(consumer, latest)
  expect(plan.map((move) => move.instanceId)).toEqual(buttons)
  expect(new Set(plan.map((move) => move.componentId))).toEqual(new Set([next.componentId]))
})
