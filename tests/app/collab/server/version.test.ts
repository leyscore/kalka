import { describe, expect, test } from 'bun:test'

import { isFigPagePending, populateAllFigPages, populateFigPage } from '@kalka/core/io/formats/fig'
import { readKalkaArchive, writeKalkaArchive } from '@kalka/core/io/formats/kalka'

import { replaceDocumentContent } from '@/app/collab/server/version'

import { layersByPage, openSiteOnFirstPage, SITE_LAYERS } from '#tests/helpers/fig/site'

describe('a version put back in a .fig whose other pages were never opened', () => {
  test('leaves those unchanged since to load from the file, once', async () => {
    const graph = await openSiteOnFirstPage()
    const version = readKalkaArchive(await writeKalkaArchive(graph))
    const [home, ...others] = graph.getPages()
    graph.updateNode(home.childIds[0], { name: 'Hero' })

    replaceDocumentContent(graph, version, new Set(others.map(({ id }) => id)))
    expect(others.every(({ id }) => isFigPagePending(graph, id))).toBe(true)
    populateAllFigPages(graph)
    expect(layersByPage(graph)).toEqual(SITE_LAYERS)
  })

  test('gives them what the version holds, when the file changed since', async () => {
    const graph = await openSiteOnFirstPage()
    const version = readKalkaArchive(await writeKalkaArchive(graph))
    const about = version.getPages()[2]
    version.updateNode(about.childIds[0], { name: 'Team' })

    replaceDocumentContent(graph, version)
    populateAllFigPages(graph)
    expect(layersByPage(graph)).toEqual({ ...SITE_LAYERS, About: ['Team', 'About title'] })
  })

  test('does not empty them when it was kept without what they hold', async () => {
    const graph = await openSiteOnFirstPage()
    const version = readKalkaArchive(await writeKalkaArchive(graph))
    for (const page of version.getPages().slice(1))
      for (const id of page.childIds) version.deleteNode(id)

    replaceDocumentContent(graph, version)
    expect(layersByPage(readKalkaArchive(await writeKalkaArchive(graph)))).toEqual(SITE_LAYERS)
  })

  test('puts back a page opened and changed since, in its place', async () => {
    const graph = await openSiteOnFirstPage()
    const version = readKalkaArchive(await writeKalkaArchive(graph))
    const pricing = graph.getPages()[1]
    populateFigPage(graph, pricing.id)
    graph.updateNode(graph.getChildren(pricing.id)[0].id, { name: 'Plans' })

    replaceDocumentContent(graph, version)
    expect(graph.getPages().map(({ name }) => name)).toEqual(['Home', 'Pricing', 'About'])
    expect(layersByPage(graph).Pricing).toEqual(SITE_LAYERS.Pricing)
  })
})
