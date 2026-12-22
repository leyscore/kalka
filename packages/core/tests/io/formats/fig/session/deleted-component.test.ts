import { describe, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile, populateAllFigPages } from '@kalka/core/io/formats/fig'
import { SceneGraph } from '@kalka/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import { registerReaderRecovery } from '#core/kiwi/fig/session/document-state'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

/** A Card component holding a Button, each on the first page, with a card on both pages. */
async function savedCards(): Promise<ArrayBuffer> {
  const graph = new SceneGraph()
  const first = graph.getPages()[0]
  const button = graph.createNode('COMPONENT', first.id, { name: 'Button' })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const card = graph.createNode('COMPONENT', first.id, { name: 'Card' })
  graph.createNode('RECTANGLE', card.id, { name: 'Cover' })
  graph.createInstance(button.id, card.id)
  for (const page of [first, graph.addPage('Second'), graph.addPage('Third')])
    graph.createInstance(card.id, page.id, { name: `Card on ${page.name}` })
  return new Uint8Array(await exportFigFile(graph)).buffer
}

function outline(graph: SceneGraph): string[] {
  const line = (id: string): string => {
    const node = graph.getNode(id)
    return `${node?.type} ${node?.name}(${(node?.childIds ?? []).map(line).join(', ')})`
  }
  return graph.getPages().map((page) => page.childIds.map(line).join(', '))
}

const layers = '(RECTANGLE Cover(), INSTANCE Button(TEXT Label()))'

function remove(graph: SceneGraph, ...names: string[]): void {
  const nodes = Array.from(graph.getAllNodes())
  for (const node of nodes)
    if (node.type === 'COMPONENT' && names.includes(node.name)) graph.deleteNode(node.id)
}

describe('a component deleted before the other pages of its file are loaded', () => {
  for (const names of [['Card'], ['Button'], ['Card', 'Button']]) {
    const kept = ['Button', 'Card'].filter((name) => !names.includes(name))
    const definitions = {
      Button: 'COMPONENT Button(TEXT Label())',
      Card: `COMPONENT Card${layers}`
    }
    const expected = [
      [
        ...kept.map((name) => (name === 'Card' ? definitions.Card : definitions.Button)),
        `INSTANCE Card on Page 1${layers}`
      ].join(', '),
      `INSTANCE Card on Second${layers}`,
      `INSTANCE Card on Third${layers}`
    ]

    test(`leaves the instances on those pages whole (${names.join(' and ')})`, async () => {
      const graph = await parseFigFile(await savedCards(), { populate: 'first-page' })
      remove(graph, ...names)
      populateAllFigPages(graph)
      expect(outline(graph)).toEqual(expected)
    })

    test(`does not stop the document from being saved (${names.join(' and ')})`, async () => {
      const bytes = await savedCards()
      const reader = openReaderSession(bytes, 'first-page')
      // The app's document: a worker holds the session, and the pages it has not loaded yet.
      const graph = deserializeSceneGraph(serializeSceneGraph(reader.graph))
      registerReaderRecovery(graph, bytes, structuredClone(reader.checkpoint()))
      remove(graph, ...names)
      const saved = new Uint8Array(await exportFigFile(graph)).buffer
      expect(outline(await parseFigFile(saved, { populate: 'all' }))).toEqual(expected)
    })
  }

  test('leaves the instances whole when its page was deleted before it was opened', async () => {
    const source = new SceneGraph()
    const [first] = source.getPages()
    const library = source.addPage('Library')
    const card = source.createNode('COMPONENT', library.id, { name: 'Card' })
    source.createNode('RECTANGLE', card.id, { name: 'Cover' })
    source.createNode('RECTANGLE', library.id, { name: 'Beside' })
    source.createInstance(card.id, first.id)
    source.createInstance(card.id, source.addPage('Third').id)
    const bytes = new Uint8Array(await exportFigFile(source)).buffer
    const expected = ['INSTANCE Card(RECTANGLE Cover())', 'INSTANCE Card(RECTANGLE Cover())']

    const reader = openReaderSession(bytes, 'first-page')
    const graph = deserializeSceneGraph(serializeSceneGraph(reader.graph))
    registerReaderRecovery(graph, bytes, structuredClone(reader.checkpoint()))
    graph.deleteNode(library.id)
    const saved = new Uint8Array(await exportFigFile(graph)).buffer
    expect(outline(await parseFigFile(saved, { populate: 'all' }))).toEqual(expected)
  })
})
