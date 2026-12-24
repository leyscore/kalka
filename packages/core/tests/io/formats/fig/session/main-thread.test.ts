import { afterEach, describe, expect, test } from 'bun:test'

import { bufferOf, draw } from '#core-tests/helpers/fig/file'
import {
  expectSaveLoadedOnlyInternalPages,
  snapshotNodes
} from '#core-tests/helpers/fig/save-contract'
import { add } from '#core-tests/helpers/sketch'

import { exportFigFile } from '@kalka/core/io'
import { parseFigFile, populateAllFigPages, populateFigPage } from '@kalka/core/io/formats/fig'
import { SceneGraph } from '@kalka/scene-graph'

import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'
import { hasReaderSession } from '#core/kiwi/fig/session/document-state'

const opened: SceneGraph[] = []
afterEach(() => opened.splice(0).forEach(releaseFigPopulationWorker))

/** A text on each of two pages, and a page Figma keeps to itself. */
const texts = ({ danglingDefault = false } = {}) =>
  draw((graph) => {
    add(graph, 'TEXT', 'Title', { text: 'Hello' })
    add(graph, 'TEXT', 'Appendix', { text: 'More' }, graph.addPage('Annex'))
    const hidden = graph.addPage('Hidden')
    graph.updateNode(hidden.id, { internalOnly: true })
    add(graph, 'RECTANGLE', 'Resource', { width: 37 }, hidden)
    if (!danglingDefault) return
    const swap = { id: '10:1', name: 'Icon', type: 'INSTANCE_SWAP' as const }
    add(
      graph,
      'COMPONENT',
      'Orphan',
      { componentPropertyDefinitions: [{ ...swap, defaultValue: '999:999' }] },
      hidden
    )
  })

type Options = Parameters<typeof parseFigFile>[1]

async function open(file: Uint8Array, options: Options = { populate: 'first-page' }) {
  const graph = await parseFigFile(bufferOf(file), options)
  opened.push(graph)
  const [first, second] = graph.getPages()
  const hidden = graph.getPages(true).find(({ internalOnly }) => internalOnly)
  if (!hidden) throw new Error('The hidden page is gone')
  const shown = () => [first, second].map(({ id }) => graph.getChildren(id).map(({ text }) => text))
  const resources = () => graph.getChildren(hidden.id).map(({ name, width }) => [name, width])
  return { graph, first, second, hidden, shown, resources }
}

describe('opening a file', () => {
  test.each([
    ['all' as const, [['Hello'], ['More']]],
    ['first-page' as const, [['Hello'], []]],
    ['none' as const, [[], []]]
  ])('reads %s of its pages, and the others when asked', async (populate, atFirst) => {
    const listed: string[][] = []
    const { graph, first, second, hidden, shown } = await open(await texts(), {
      populate,
      onPages: (pages) => listed.push(pages.map(({ name }) => name))
    })
    expect(shown()).toEqual(atFirst)
    expect(graph.getPages()).toEqual([first, second])
    expect(graph.getPages(true)).toHaveLength(3)
    expect(hidden.name).toBe('Hidden')
    expect(listed).toEqual([expect.arrayContaining(['Annex'])])
    expect(graph.figSchemaDeflated).not.toBeNull()
    expect(hasReaderSession(graph)).toBe(true)

    expect(populateAllFigPages(graph)).toBe(populate !== 'all')
    const [title] = graph.getChildren(first.id)
    graph.updateNode(title.id, { text: 'Edited' })

    // Nothing is left to read, so the edited layer stays.
    expect(populateFigPage(graph, first.id)).toBe(false)
    expect(populateAllFigPages(graph)).toBe(false)
    expect(populateFigPage(graph, 'nowhere')).toBe(false)
    expect(graph.getNode(title.id)).toBe(title)
    expect(shown()).toEqual([['Edited'], ['More']])

    releaseFigPopulationWorker(graph)
    expect(hasReaderSession(graph)).toBe(false)
  })

  test('is refused when it was given up beforehand', async () => {
    await expect(open(await texts(), { signal: AbortSignal.abort() })).rejects.toThrow()
  })

  test('a new document has no pages to read', () => {
    const graph = new SceneGraph()
    expect(populateFigPage(graph, graph.getPages()[0].id)).toBe(false)
    expect(populateAllFigPages(graph)).toBe(false)
  })
})

describe('saving an edited file whose pages are not all read', () => {
  test('writes them all, and reads none into the document', async () => {
    const { graph, first, second, shown, resources } = await open(await texts())
    graph.updateNode(graph.getChildren(first.id)[0].id, { text: 'Edited' })
    const before = snapshotNodes(graph)

    const saved = await exportFigFile(graph)

    expectSaveLoadedOnlyInternalPages(graph, before)
    expect(shown()).toEqual([['Edited'], []])
    // The hidden page goes from one archive to the other without being read.
    expect(resources()).toEqual([])
    const after = snapshotNodes(graph)
    await exportFigFile(graph)
    expect(graph.copyNodeMap()).toEqual(after)

    const again = await open(saved, { populate: 'all' })
    expect(again.shown()).toEqual([['Edited'], ['More']])
    expect(populateFigPage(again.graph, again.hidden.id)).toBe(true)
    expect(again.resources()).toEqual([['Resource', 37]])
    expect(populateFigPage(graph, second.id)).toBe(true)
  })

  test('keeps the hidden page through several saves', async () => {
    const { graph, first, second } = await open(await texts())
    populateAllFigPages(graph)
    graph.updateNode(first.id, { name: 'Cover' })
    await exportFigFile(graph)
    graph.updateNode(graph.getChildren(second.id)[0].id, { text: 'Edited' })

    const again = await open(await exportFigFile(graph), { populate: 'all' })

    expect(again.shown()).toEqual([['Hello'], ['Edited']])
    populateFigPage(again.graph, again.hidden.id)
    expect(again.resources()).toEqual([['Resource', 37]])
  })

  // Figma keeps such a default too.
  test('takes a property whose default is a component that was deleted', async () => {
    const { graph, first } = await open(await texts({ danglingDefault: true }))
    graph.updateNode(first.id, { name: 'Cover' })
    const before = snapshotNodes(graph)

    expect((await exportFigFile(graph)).byteLength).toBeGreaterThan(0)

    expectSaveLoadedOnlyInternalPages(graph, before)
  })
})
