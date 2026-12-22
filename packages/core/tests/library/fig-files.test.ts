import { beforeAll, describe, expect, test } from 'bun:test'

import { libraryDocument, publishKit } from '#core-tests/helpers/library'

import { exportFigFile, initCodec, parseFigFile } from '@kalka/core'
import {
  discoverPublishableLibraryChanges,
  readSourceLibraryPublication,
  writeSourceLibraryPublication
} from '@kalka/core/library'
import { SceneGraph } from '@kalka/scene-graph'

import { deserializeSceneGraph, serializeSceneGraph } from '#core/kiwi/fig/parse/transfer'

beforeAll(() => initCodec())

/** Saves a document as a .fig file and opens it again. */
async function reopen(graph: SceneGraph): Promise<SceneGraph> {
  const file = await exportFigFile(graph)
  return parseFigFile(new Uint8Array(file).buffer)
}

test('saving and opening a published document changes nothing, an edit after does', async () => {
  const document = libraryDocument((doc) => {
    const button = doc.component({ name: 'Button', width: 80, height: 32 })
    doc.text(button.id, 'Buy', { width: 60, height: 20 })
  })
  const revision = await publishKit(document)
  const reopened = await reopen(document.graph)
  const changes = async () => (await discoverPublishableLibraryChanges(revision, reopened)).changes
  expect(await changes()).toEqual([])

  const [button] = reopened.nodesOfType('COMPONENT')
  reopened.updateNode(button.id, { width: 144 })
  expect(await changes()).toMatchObject([{ kind: 'modified', asset: { key: 'button' } }])
})

describe('the library a document was published as', () => {
  const publication = {
    libraryId: 'kit',
    revisionId: 'revision-1',
    name: 'Kit',
    catalogSource: 'local'
  } as const

  test('is kept in the document and its file', async () => {
    const graph = new SceneGraph()
    expect(readSourceLibraryPublication(graph)).toBeNull()
    writeSourceLibraryPublication(graph, publication)
    expect(readSourceLibraryPublication(graph)).toEqual(publication)
    expect(readSourceLibraryPublication(await reopen(graph))).toEqual(publication)
  })

  test('is none when what the document says makes no sense', () => {
    const graph = new SceneGraph()
    for (const value of [
      '{}',
      '{not json',
      JSON.stringify({ ...publication, catalogSource: undefined, name: 1 }),
      JSON.stringify({ ...publication, catalogSource: 7 })
    ]) {
      const pluginData = [{ pluginId: 'kalka', key: 'sourceLibraryPublication', value }]
      graph.updateNode(graph.rootId, { pluginData })
      expect(readSourceLibraryPublication(graph)).toBeNull()
    }
  })
})

test('the libraries a document uses, and where its copies are from, go to and from workers', () => {
  const { graph, pageId } = libraryDocument(() => undefined)
  const binding = { libraryId: 'kit', revisionId: 'revision-1', enabled: true }
  graph.enabledLibraries.set('kit', binding)
  const librarySource = {
    identity: { libraryId: 'kit', assetKey: 'button', revisionId: 'revision-1' },
    sourceNodeId: 'source-button',
    readOnly: true
  } as const
  const { id } = graph.createNode('COMPONENT', pageId, { name: 'Button', librarySource })

  const received = deserializeSceneGraph(serializeSceneGraph(graph))
  expect([...received.enabledLibraries]).toEqual([['kit', binding]])
  expect(received.getNode(id)?.librarySource).toEqual(librarySource)
})
