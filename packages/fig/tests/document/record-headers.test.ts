import { describe, expect, test } from 'bun:test'

import { figArchiveOf, readFixtureArrayBuffer } from '#fig-tests/helpers/fig-fixtures'
import { guid } from '#fig-tests/helpers/guid'
import { parseFigBuffer } from '#fig/archive'
import { materializeDocument, materializeFigArchive } from '#fig/document/materialize'
import {
  createArchiveDocumentReader,
  createDocumentReader,
  RECORD_HEADER_FIELDS
} from '#fig/document/read'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { deduplicateNodeChangePluginData } from '@kalka/kiwi/fig/parse'
import { decodeWhole } from '@kalka/kiwi/schema-runtime'
import { setIdSession, type SceneGraph } from '@kalka/scene-graph'

// Opening an archive decodes of each record what places it in the tree, and the rest of it only
// once something is read from it. Nobody should be able to tell.

const openGold = () => readFixtureArrayBuffer('gold-preview.fig')

describe('records read as headers', () => {
  test('have nothing but the fields of a header, and all the others once decoded', () => {
    const { nodeChanges: headers } = parseFigBuffer(openGold(), {
      headers: {
        NodeChange: RECORD_HEADER_FIELDS
      }
    })
    const decoded = new Set(headers.flatMap(Object.keys))
    for (const field of RECORD_HEADER_FIELDS) decoded.delete(field)
    expect(decoded).toEqual(new Set())

    const records = headers.map((header) => decodeWhole(header) as NodeChange)
    deduplicateNodeChangePluginData(records)
    expect(records).toEqual(parseFigBuffer(openGold()).nodeChanges)
  })

  // Two documents of a few thousand layers, which the lock that tests put on layers slows down.
  test('make the same document as records decoded at once', () => {
    const options = { derivedBounds: true, onUnresolvedProperty: () => undefined }
    // No file has ids of this session, so those are the ones given while opening.
    const session = 7_777
    const before = setIdSession(session)
    try {
      const { nodeChanges, blobs, images } = parseFigBuffer(openGold())
      const atOnce = materializeDocument(nodeChanges, blobs, {
        ...options,
        images: new Map(images)
      })
      const fromHeaders = materializeFigArchive(openGold(), options)
      expect(printed(fromHeaders.graph, session)).toBe(printed(atOnce.graph, session))
    } finally {
      setIdSession(before)
    }
  }, 20_000)

  // This must not go round until the stack is full.
  test('are refused when two layers are each in the other, as records decoded at once are', async () => {
    const [document, page, a, b] = [1, 2, 3, 4].map((id) => guid(id))
    const inside = (parent: NodeChange['guid']) => ({
      phase: 'CREATED' as const,
      parentIndex: { guid: parent ?? document, position: '!' }
    })
    const records: NodeChange[] = [
      { guid: document, type: 'DOCUMENT', phase: 'CREATED' },
      { guid: page, type: 'CANVAS', ...inside(document) },
      { guid: a, type: 'FRAME', ...inside(b) },
      { guid: b, type: 'FRAME', ...inside(a) }
    ]
    const { reader } = createArchiveDocumentReader(await figArchiveOf(records))
    for (const read of [() => createDocumentReader(records), () => reader.sourceRecords])
      expect(read).toThrow('Cyclic component-property ancestry')
  })
})

/** The layers of a document as text, where an id given in `session` is the rank it comes at. */
function printed(graph: SceneGraph, session: number): string {
  const ranks = new Map<string, number>()
  const rankOf = (id: string) => {
    const rank = ranks.get(id) ?? ranks.size
    ranks.set(id, rank)
    return `new layer ${rank}`
  }
  const text = JSON.stringify([...graph.getAllNodes()], (_key, value: unknown) =>
    value instanceof Map || value instanceof Set || ArrayBuffer.isView(value)
      ? Array.from(value as Iterable<unknown>)
      : value
  )
  return text.replaceAll(new RegExp(String.raw`\b${session}:\d+`, 'g'), rankOf)
}
