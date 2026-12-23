import 'fake-indexeddb/auto'
import { describe, expect, test } from 'bun:test'

import { isFigPagePending, populateAllFigPages, populateFigPage } from '@kalka/core/io/formats/fig'
import { diffDocument } from '@kalka/scene-graph/diff'

import {
  readCheckpointGraph,
  readCheckpointToCompare
} from '@/app/document/versions/checkpoints/read'
import { captureCheckpoint, restoreCheckpoint } from '@/app/document/versions/checkpoints/use'

import { documentsPerTest } from '#tests/helpers/editor/stores'
import { layersByPage, openSiteOnFirstPage, SITE_LAYERS } from '#tests/helpers/fig/site'

const openDocument = documentsPerTest()

/** The site with its first screen renamed, and a version of it kept then. */
async function openSite() {
  const store = openDocument(await openSiteOnFirstPage())
  const { graph } = store
  const [home, pricing, about] = graph.getPages()
  graph.updateNode(home.childIds[0], { name: 'Hero' })
  return { store, graph, home, pricing, about, version: await captureCheckpoint(store, 'auto') }
}

describe('a version of a .fig with pages nobody opened', () => {
  test('is kept without loading them, and loads them when they are looked at', async () => {
    const { graph, pricing, about, version } = await openSite()
    expect([pricing, about].every(({ id }) => isFigPagePending(graph, id))).toBe(true)

    const kept = await readCheckpointGraph(version)
    expect(isFigPagePending(kept, about.id)).toBe(true)
    populateAllFigPages(kept)
    expect(layersByPage(kept)).toEqual({
      ...SITE_LAYERS,
      Home: ['Hero', ...SITE_LAYERS.Home.slice(1)]
    })
  })

  test('puts back a page opened and changed since', async () => {
    const { store, graph, pricing, about, version } = await openSite()
    populateFigPage(graph, pricing.id)
    graph.updateNode(graph.getChildren(pricing.id)[0].id, { name: 'Plans' })

    await restoreCheckpoint(store, version, 'Before restoring')
    expect(layersByPage(graph).Pricing).toEqual(SITE_LAYERS.Pricing)
    expect(isFigPagePending(graph, about.id)).toBe(true)
  })

  test('differs from the document by what was edited, not by what was opened', async () => {
    const { store, graph, pricing, version } = await openSite()
    populateFigPage(graph, pricing.id)
    const title = graph.getChildren(pricing.id)[0]
    graph.updateNode(title.id, { name: 'Plans' })

    const { layers } = diffDocument(await readCheckpointToCompare(store, version), graph)
    expect(layers.map(({ id }) => id)).toEqual([title.id])
  })
})
