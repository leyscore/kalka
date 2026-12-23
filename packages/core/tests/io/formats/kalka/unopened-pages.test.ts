import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import { exportFigFile, populateFigPage, readFigFile } from '#core/io/formats/fig'
import {
  keepUnchangedKalkaFiles,
  readKalkaArchive,
  readKalkaFolder,
  writeKalkaArchive,
  writeKalkaFolder,
  type KalkaFile
} from '#core/io/formats/kalka'

import { graphDifferences } from './compare'

const PAGES = ['Home', 'Pricing', 'About']

/** A `.fig` of three pages, each with a card and a title in it, as a file on disk. */
async function threePages(): Promise<File> {
  const graph = new SceneGraph()
  for (const [index, name] of PAGES.entries()) {
    const page = index === 0 ? graph.getPages()[0] : graph.addPage(name)
    graph.updateNode(page.id, { name })
    const card = graph.createNode('FRAME', page.id, {
      name: `${name} card`,
      width: 320,
      height: 200
    })
    graph.createNode('TEXT', card.id, { name: `${name} title`, text: `The ${name} page` })
  }
  return new File([Uint8Array.from(await exportFigFile(graph))], 'Site.fig')
}

/** The document as the app opens it: its first page only, the others still in the file. */
const openedOnFirstPage = async (file: File) => readFigFile(file, { populate: 'first-page' })

/** What each page holds, by name: the names of its layers, in order. */
function layersByPage(graph: SceneGraph): Record<string, string[]> {
  const inside = (id: string): string[] =>
    graph.getChildren(id).flatMap((node) => [node.name, ...inside(node.id)])
  return Object.fromEntries(graph.getPages().map((page) => [page.name, inside(page.id)]))
}

const WHOLE: Record<string, string[]> = Object.fromEntries(
  PAGES.map((name) => [name, [`${name} card`, `${name} title`]])
)

const asMap = (files: readonly KalkaFile[]) =>
  new Map(files.map(({ path, content }) => [path, content]))

describe('a .fig saved as .kalka before all of its pages were opened', () => {
  test('keeps what the pages never opened hold', async () => {
    const file = await threePages()
    const graph = await openedOnFirstPage(file)
    expect(layersByPage(graph)).toEqual({ ...WHOLE, Pricing: [], About: [] })

    const saved = readKalkaArchive(await writeKalkaArchive(graph))
    expect(layersByPage(saved)).toEqual(WHOLE)
    expect(graphDifferences(await readFigFile(file), saved)).toEqual([])
  })

  test('writes edits with them, and loads nothing into the document being worked on', async () => {
    const graph = await openedOnFirstPage(await threePages())
    const [home, pricing] = graph.getPages()
    graph.updateNode(home.childIds[0], { name: 'Hero' })
    const saved = readKalkaArchive(await writeKalkaArchive(graph))
    expect(layersByPage(saved)).toEqual({ ...WHOLE, Home: ['Hero', 'Home title'] })
    expect(graph.getNode(pricing.id)?.childIds).toEqual([])
  })

  test('leaves out a page deleted before it was opened', async () => {
    const graph = await openedOnFirstPage(await threePages())
    graph.deleteNode(graph.getPages()[1].id)
    const saved = readKalkaArchive(await writeKalkaArchive(graph))
    expect(Object.keys(layersByPage(saved))).toEqual(['Home', 'About'])
    expect(layersByPage(saved).About).toEqual(WHOLE.About)
  })

  test('keeps a page opened since, with its edits', async () => {
    const graph = await openedOnFirstPage(await threePages())
    const pricing = graph.getPages()[1]
    populateFigPage(graph, pricing.id)
    const [card] = graph.getChildren(pricing.id)
    graph.updateNode(card.id, { name: 'Plans' })
    const saved = readKalkaArchive(await writeKalkaArchive(graph))
    expect(layersByPage(saved)).toEqual({ ...WHOLE, Pricing: ['Plans', 'Pricing title'] })
  })

  test('replaces the empty pages an earlier save left in the folder', async () => {
    const graph = await openedOnFirstPage(await threePages())
    // As the folder was written before: from the layers in memory, with nothing on the others.
    const emptied = await readFigFile(await threePages())
    for (const page of emptied.getPages().slice(1))
      for (const id of page.childIds) emptied.deleteNode(id)
    const before = asMap(await writeKalkaFolder(emptied))
    const written = keepUnchangedKalkaFiles(graph, await writeKalkaFolder(graph), before)
    expect(layersByPage(readKalkaFolder(asMap(written)))).toEqual(WHOLE)
  })
})
