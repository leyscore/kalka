import { describe, expect, test } from 'bun:test'

import {
  keepUnchangedKalkaFiles,
  readKalkaArchive,
  readKalkaFolder,
  writeKalkaArchive,
  writeKalkaFolder,
  type KalkaFile
} from '@kalka/core/io/formats/kalka'

import { layersByPage, openSiteOnFirstPage, SITE_LAYERS } from '#tests/helpers/fig/site'

const asMap = (files: readonly KalkaFile[]) =>
  new Map(files.map(({ path, content }) => [path, content]))

describe('a .fig saved as .kalka before all of its pages were opened', () => {
  test('keeps what the pages never opened hold, with the edits made on the others', async () => {
    const graph = await openSiteOnFirstPage()
    const [home, pricing] = graph.getPages()
    expect(layersByPage(graph).Pricing).toEqual([])
    graph.updateNode(home.childIds[0], { name: 'Hero' })
    const saved = readKalkaArchive(await writeKalkaArchive(graph))
    expect(layersByPage(saved)).toEqual({ ...SITE_LAYERS, Home: ['Hero', 'Home title'] })
    expect(graph.getNode(pricing.id)?.childIds).toEqual([])
  })

  test('leaves out a page deleted before it was opened', async () => {
    const graph = await openSiteOnFirstPage()
    graph.deleteNode(graph.getPages()[1].id)
    const saved = readKalkaArchive(await writeKalkaArchive(graph))
    expect(layersByPage(saved)).toEqual({ Home: SITE_LAYERS.Home, About: SITE_LAYERS.About })
  })

  test('replaces the empty pages an earlier save left in the folder', async () => {
    const graph = await openSiteOnFirstPage()
    const emptied = readKalkaArchive(await writeKalkaArchive(graph))
    for (const page of emptied.getPages().slice(1))
      for (const id of page.childIds) emptied.deleteNode(id)
    const before = asMap(await writeKalkaFolder(emptied))
    const written = keepUnchangedKalkaFiles(graph, await writeKalkaFolder(graph), before)
    expect(layersByPage(readKalkaFolder(asMap(written)))).toEqual(SITE_LAYERS)
  })
})
