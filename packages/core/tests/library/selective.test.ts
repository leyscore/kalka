import { describe, expect, test } from 'bun:test'

import {
  assetHash,
  assetKeys,
  libraryDocument,
  publishKit,
  type LibraryDocument
} from '#core-tests/helpers/library'

import {
  createSelectiveLibraryRevision,
  discoverPublishableLibraryChanges,
  type ComponentLibraryRevision
} from '@kalka/core/library'

/** A document with a component for each width given. */
const widths = (components: Record<string, number>) =>
  libraryDocument((doc) => {
    for (const [name, width] of Object.entries(components)) doc.component({ name, width })
  })

async function changesSince(previous: ComponentLibraryRevision, { graph }: LibraryDocument) {
  const { changes } = await discoverPublishableLibraryChanges(previous, graph)
  return changes.map(({ kind, asset }) => `${kind}:${asset.key}`).sort()
}

const publishOnly = (
  previous: ComponentLibraryRevision,
  { graph }: LibraryDocument,
  ...keys: string[]
) =>
  createSelectiveLibraryRevision({
    previous,
    sourceGraph: graph,
    selectedAssetKeys: new Set(keys),
    name: 'Kit',
    publishedAt: '2026-01-01T00:00:00.000Z'
  })

describe('publishing some of the changes', () => {
  test('publishes the picked ones and leaves the others to publish later', async () => {
    const previous = await publishKit(widths({ Button: 80, Card: 200, Menu: 90 }))
    const document = widths({ Button: 120, Card: 240, Tooltip: 160 })
    expect(await changesSince(previous, document)).toEqual([
      'added:tooltip',
      'modified:button',
      'modified:card',
      'removed:menu'
    ])

    const next = await publishOnly(previous, document, 'button')
    expect(assetKeys(next)).toEqual(['button', 'card', 'menu'])
    expect(assetHash(next, 'button')).not.toBe(assetHash(previous, 'button'))
    expect(assetHash(next, 'card')).toBe(assetHash(previous, 'card'))
    expect(await changesSince(next, document)).toEqual([
      'added:tooltip',
      'modified:card',
      'removed:menu'
    ])
  })

  test('adds and removes assets, and gives the same revision each time', async () => {
    const previous = await publishKit(widths({ Button: 80, Card: 200 }))
    const document = widths({ Button: 80, Tooltip: 160 })
    const [next, again] = [
      await publishOnly(previous, document, 'tooltip', 'card'),
      await publishOnly(previous, document, 'tooltip', 'card')
    ]
    expect(assetKeys(next)).toEqual(['button', 'tooltip'])
    expect(again.manifest).toMatchObject({ revisionId: next.manifest.revisionId })
  })

  test('an asset kept from before still shows the components it uses', async () => {
    const before = widths({ Button: 80, Card: 200 })
    before.instance(before.byKey('button').id, {}, before.byKey('card').id)
    const previous = await publishKit(before)
    const { graph, manifest } = await publishOnly(previous, widths({ Button: 120 }), 'button')
    const card = manifest.assets.find((asset) => asset.key === 'card')
    const [nested] = graph.getChildren(card?.sourceNodeId ?? '')
    expect(graph.getNode(nested.componentId ?? '')?.componentKey).toBe('button')
  })

  test('looking for changes changes nothing, and picking none publishes nothing', async () => {
    const previous = await publishKit(widths({ Button: 80 }))
    const document = widths({ Button: 120 })
    const layers = () => structuredClone([...document.graph.nodeEntries()])
    const before = layers()
    await changesSince(previous, document)
    expect(layers()).toEqual(before)
    await expect(publishOnly(previous, document, 'missing')).rejects.toThrow(
      'No library changes selected'
    )
  })
})
