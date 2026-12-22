import { describe, expect, test } from 'bun:test'

import { assetKeys, libraryDocument, publishKit } from '#core-tests/helpers/library'

import {
  deserializeLibraryRevision,
  diffLibraryManifests,
  ensureLibraryAssetKeys,
  extractLibrarySnapshot,
  isHiddenFromPublishing,
  MemoryLibraryCatalog,
  publishableLibraryRoots,
  publishingName,
  serializeLibraryRevision
} from '@kalka/core/library'
import type { SceneGraph } from '@kalka/scene-graph'

/** A Button that shows an Icon, which is published as well. */
const buttonWithIcon = () =>
  libraryDocument((doc) => {
    const icon = doc.component({ name: 'Icon' })
    doc.graph.createNode('ELLIPSE', icon.id, { name: 'Glyph' })
    doc.instance(icon.id, {}, doc.component({ name: 'Button' }).id)
  })

const componentNames = (graph: SceneGraph) =>
  graph
    .nodesOfType('COMPONENT')
    .map((node) => node.name)
    .sort()

/** The component that the instance inside a component shows. */
function shownInside(graph: SceneGraph, id: string) {
  const nested = graph.getChildren(id).find((node) => node.type === 'INSTANCE')
  return graph.getNode(nested?.componentId ?? '')
}

describe('what a revision holds', () => {
  test('a component comes with those it uses, linked to the copies', () => {
    const document = buttonWithIcon()
    const { graph } = document
    const snapshot = extractLibrarySnapshot(graph, [document.byKey('button').id])
    expect(snapshot.assetRoots.map((root) => root.name)).toEqual(['Button'])
    expect(componentNames(snapshot.graph)).toEqual(['Button', 'Icon'])
    const icon = shownInside(snapshot.graph, snapshot.assetRoots[0].id)
    expect(icon?.name).toBe('Icon')
    expect(icon?.id).not.toBe(document.byKey('icon').id)
  })

  test('its id follows from what it looks like, not from the ids of layers', async () => {
    const document = buttonWithIcon()
    const other = buttonWithIcon()
    // Ids run on, so the other document's differ from the first one's.
    expect(other.byKey('button').id).not.toBe(document.byKey('button').id)
    const revision = await publishKit(document)
    expect(assetKeys(revision)).toEqual(['button', 'icon'])
    expect((await publishKit(other)).manifest.revisionId).toBe(revision.manifest.revisionId)
    document.graph.updateNode(document.byKey('button').id, { opacity: 0.5 })
    expect((await publishKit(document)).manifest.revisionId).not.toBe(revision.manifest.revisionId)
  })

  test('two revisions are compared asset by asset, whatever the names', async () => {
    const document = buttonWithIcon()
    const { manifest: before } = await publishKit(document)
    document.graph.updateNode(document.byKey('button').id, { opacity: 0.5 })
    document.graph.updateNode(document.byKey('icon').id, { name: 'System icon' })
    const { manifest: after } = await publishKit(document)
    expect(diffLibraryManifests(before, after).map(({ kind, asset }) => [kind, asset.key])).toEqual(
      [
        ['renamed', 'icon'],
        ['modified', 'button']
      ]
    )
  })

  test('it reads the same after a catalog stored it', async () => {
    const revision = await publishKit(buttonWithIcon())
    const stored = structuredClone(serializeLibraryRevision(revision))
    const { manifest, graph } = deserializeLibraryRevision(stored)
    expect(manifest).toEqual(revision.manifest)
    const button = graph.nodesOfType('COMPONENT').find((node) => node.componentKey === 'button')
    expect(shownInside(graph, button?.id ?? '')?.componentKey).toBe('icon')
  })
})

describe('asset keys', () => {
  test('are made from the name once, and stay through a rename', () => {
    const document = buttonWithIcon()
    const { graph } = document
    const button = document.byKey('button')
    for (const { id } of [button, document.byKey('icon')])
      graph.updateNode(id, { componentKey: null })
    const keys = () => ensureLibraryAssetKeys(graph).map((item) => [item.assetKey, item.existing])
    expect(keys()).toEqual([
      ['icon', false],
      ['button', false]
    ])
    graph.updateNode(button.id, { name: 'Primary action' })
    expect(keys()).toEqual([
      ['icon', true],
      ['button', true]
    ])
  })

  test('a component whose name starts with . or _ is left out, unless another uses it', () => {
    const document = buttonWithIcon()
    const { graph } = document
    const published = () => publishableLibraryRoots(graph).map((root) => root.name)
    const hidden = publishingName('Icon', true)
    expect(hidden).toBe('.Icon')
    graph.updateNode(document.byKey('icon').id, { name: hidden })
    expect(published()).toEqual(['Button'])
    const snapshot = extractLibrarySnapshot(graph)
    expect(snapshot.assetRoots.map((root) => root.name)).toEqual(['Button'])
    expect(componentNames(snapshot.graph)).toEqual(['.Icon', 'Button'])

    graph.updateNode(document.byKey('button').id, { name: '_Button' })
    expect(published()).toEqual([])
    expect(isHiddenFromPublishing({ name: '_Button' })).toBe(true)
    expect(publishingName('_Button', false)).toBe('Button')
  })
})

test('the memory catalog lists the latest revision and refuses to publish over an unseen one', async () => {
  const catalog = new MemoryLibraryCatalog()
  const { graph } = buttonWithIcon()
  const publishedAt = '2026-01-01T00:00:00.000Z'
  const input = { libraryId: 'kit', name: 'Kit', graph }
  const { manifest } = await catalog.publishRevision({ ...input, publishedAt })
  const latestRevisionId = manifest.revisionId
  expect(await catalog.listLibraries()).toEqual([
    { libraryId: 'kit', name: 'Kit', latestRevisionId, publishedAt, assetCount: 2 }
  ])
  await expect(catalog.publishRevision({ ...input, previousRevisionId: 'stale' })).rejects.toThrow(
    'latest revision has changed'
  )
})
