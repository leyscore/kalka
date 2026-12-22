import { beforeAll, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { populateAllFigPages, populateFigPage } from '@kalka/core/io/formats/fig'
import { initCodec } from '@kalka/core/kiwi'
import { SceneGraph } from '@kalka/scene-graph'

let saved: Uint8Array

/** The file opened with only some of its two pages loaded. */
const open = (populate: 'none' | 'first-page') => parseFigFile(saved.slice().buffer, { populate })

const contents = (graph: SceneGraph) =>
  graph.getPages().map(({ id }) => graph.getChildren(id).map(({ name }) => name))

beforeAll(async () => {
  await initCodec()
  const graph = new SceneGraph()
  graph.createNode('RECTANGLE', graph.getPages()[0].id, { name: 'Cover' })
  graph.createNode('RECTANGLE', graph.addPage('Drafts').id, { name: 'Sketch' })
  saved = await exportFigFile(graph)
})

test('a page is loaded alone, and only the first time it is asked for', async () => {
  const graph = await open('none')
  const [, drafts] = graph.getPages()
  expect(contents(graph)).toEqual([[], []])

  expect(populateFigPage(graph, drafts.id)).toBeTrue()
  const size = graph.nodeCount
  expect(contents(graph)).toEqual([[], ['Sketch']])

  expect(populateFigPage(graph, drafts.id)).toBeFalse()
  expect(graph.nodeCount).toBe(size)
})

test('the pages left are loaded together, once', async () => {
  const graph = await open('none')

  expect(populateAllFigPages(graph)).toBeTrue()
  expect(contents(graph)).toEqual([['Cover'], ['Sketch']])
  expect(populateAllFigPages(graph)).toBeFalse()
})

test('loading a page is no change: the file is saved as it was until a layer is edited', async () => {
  const graph = await open('first-page')
  const [, drafts] = graph.getPages()
  expect(populateFigPage(graph, drafts.id)).toBeTrue()
  expect(await exportFigFile(graph)).toEqual(saved)

  graph.updateNode(drafts.childIds[0], { name: 'Final' })

  expect(await exportFigFile(graph)).not.toEqual(saved)
})
