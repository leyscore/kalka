import { expect, test } from 'bun:test'

import { bufferOf, draw } from '#core-tests/helpers/fig/file'
import { add } from '#core-tests/helpers/sketch'

import { FigmaAPI } from '@kalka/core'
import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import {
  applyFigPopulationDelta,
  buildFigPopulationDelta,
  installFigMutationJournal
} from '#core/kiwi/fig/population/delta'
import { populateFigPage } from '#core/kiwi/fig/session/document-state'

import { named } from '../roundtrip/reopen'

/** A component and two instances of it on a page of their own or not, one with its own text. */
const drawItems = (onOtherPage: boolean) =>
  draw((graph, page) => {
    const item = add(graph, 'COMPONENT', 'Item')
    add(graph, 'TEXT', 'Label', { text: 'Default' }, item)
    const target = onOtherPage ? graph.addPage('Screens') : page
    const [own] = ['Own', 'Following'].map((name) =>
      graph.createInstance(item.id, target.id, { name })
    )
    const [label] = graph.getChildren(own?.id ?? '')
    new FigmaAPI(graph).wrapNode(label.id).characters = 'Own text'
  })

const open = (file: Uint8Array) => parseFigFile(bufferOf(file), { populate: 'first-page' })

const texts = (graph: SceneGraph) =>
  ['Own', 'Following'].map((name) => graph.getChildren(named(graph, name).id)[0].text)

/** Edits the component while an editor is open, which passes it on to the instances. */
async function editComponent(graph: SceneGraph) {
  const [label] = graph.getChildren(named(graph, 'Item').id)
  graph.updateNode(label.id, { text: 'Changed' })
  // The editor does so once the edits of this turn are all made.
  await Promise.resolve()
}

test('text of its own stays in an instance when its component changes, and after saving', async () => {
  const graph = await open(await drawItems(false))
  const editor = createEditor({ graph })
  try {
    expect(texts(graph)).toEqual(['Own text', 'Default'])
    await editComponent(graph)
    expect(texts(graph)).toEqual(['Own text', 'Changed'])
  } finally {
    editor.dispose()
  }
  expect(texts(await open(await exportFigFile(graph)))).toEqual(['Own text', 'Changed'])
})

test('it stays as well in an instance on a page that was read later, by the worker', async () => {
  // The worker has a document of its own. The app has a copy, and is sent what each page adds.
  const inWorker = await open(await drawItems(true))
  const graph = deserializeSceneGraph(structuredClone(serializeSceneGraph(inWorker)))
  const pageId = graph.getPages()[1].id
  const editor = createEditor({ graph })
  const journal = installFigMutationJournal(inWorker)
  try {
    expect(populateFigPage(inWorker, pageId)).toBe(true)
    applyFigPopulationDelta(graph, buildFigPopulationDelta(inWorker, journal, [pageId]))
    expect(texts(graph)).toEqual(['Own text', 'Default'])
    await editComponent(graph)
    expect(texts(graph)).toEqual(['Own text', 'Changed'])
  } finally {
    journal.stop()
    editor.dispose()
  }
})
