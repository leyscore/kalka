import { afterEach, describe, expect, test } from 'bun:test'

import { setEngineEnabled } from '@kalka/engine'

import { figmaSchema } from '../src/fig'
import {
  createNodeChange,
  nodeChangesMessage,
  getSchemaBytes,
  type NodeChange
} from '../src/fig/codec'
import { decodeCompactedHeaders, mayHoldAssetReferences } from '../src/fig/compact-headers'
import { compileSchema, decodeWhole, type HeaderFields } from '../src/schema-runtime'

const HEADERS: HeaderFields = { NodeChange: ['guid', 'parentIndex', 'type', 'name'] }

function record(localID: number, name: string): NodeChange {
  return createNodeChange({
    sessionID: 1,
    localID,
    parentSessionID: 0,
    parentLocalID: 1,
    type: 'RECTANGLE',
    name,
    x: localID,
    y: 0,
    width: 10,
    height: 10,
    fill: { r: 1, g: 0, b: 0, a: 1 }
  })
}

/** A rectangle whose fill is bound to a library variable, named by its asset key only. */
function boundToLibrary(localID: number): NodeChange {
  const node = record(localID, 'Bound')
  const [paint] = node.fillPaints ?? []
  node.fillPaints = [
    { ...paint, colorVar: { value: { alias: { assetRef: { key: 'library', version: '1' } } } } }
  ]
  return node
}

function encoded(nodeChanges: NodeChange[]): Uint8Array {
  const encode = compileSchema(figmaSchema).encodeMessage as (message: object) => Uint8Array
  return encode(nodeChangesMessage(nodeChanges, { sessionID: 1 }))
}

function decodeBoth(message: Uint8Array) {
  const codec = compileSchema(figmaSchema, HEADERS)
  const decodeMessage = codec.decodeMessage as (bytes: Uint8Array) => { nodeChanges: object[] }
  const compacted = decodeCompactedHeaders(figmaSchema, getSchemaBytes(), message, HEADERS, codec)
  return {
    compacted: compacted?.message,
    records: compacted?.records,
    plain: decodeMessage(message)
  }
}

afterEach(() => setEngineEnabled(true))

describe('headers from the engine', () => {
  test('match the headers decoded in JavaScript, and read whole the same', () => {
    const message = encoded([record(2, 'First'), boundToLibrary(3), record(4, 'Third')])

    const { compacted, plain } = decodeBoth(message)

    expect(compacted?.nodeChanges).toEqual(plain.nodeChanges as NodeChange[])
    expect(compacted?.type).toBe('NODE_CHANGES')
    expect(compacted?.nodeChanges?.map((header) => decodeWhole(header))).toEqual(
      plain.nodeChanges.map((header) => decodeWhole(header))
    )
  })

  test('say which records may name a library asset', () => {
    const message = encoded([record(2, 'First'), boundToLibrary(3)])

    const headers = decodeBoth(message).compacted?.nodeChanges ?? []

    expect(headers.map(mayHoldAssetReferences)).toEqual([false, true])
  })

  test('say where each record is, and which are layers on their own', () => {
    const styled = {
      ...record(4, 'Styled'),
      styleIdForFill: { guid: { sessionID: 1, localID: 9 } }
    }
    const message = encoded([record(2, 'First'), boundToLibrary(3), styled])

    const { records, plain } = decodeBoth(message)

    expect([0, 1, 2].map((index) => records?.standsAlone(index))).toEqual([true, false, false])
    const starts = [0, 1, 2].map((index) => records?.start(index) ?? 0)
    expect(starts).toEqual(starts.toSorted((left, right) => left - right))
    expect(records?.message).toBe(message)
    expect(plain.nodeChanges).toHaveLength(3)
  })

  test('leave the decoding to JavaScript without the engine or for other headers', () => {
    const message = encoded([record(2, 'First')])
    const codec = compileSchema(figmaSchema, { ...HEADERS, Paint: ['type'] })

    expect(
      decodeCompactedHeaders(
        figmaSchema,
        getSchemaBytes(),
        message,
        { ...HEADERS, Paint: ['type'] },
        codec
      )
    ).toBeUndefined()
    setEngineEnabled(false)
    expect(decodeBoth(message).compacted).toBeUndefined()
    expect(mayHoldAssetReferences(decodeBoth(message).plain.nodeChanges[0])).toBe(true)
  })

  test('leave a message the engine cannot read to JavaScript', () => {
    const message = encoded([record(2, 'First')])

    expect(decodeBoth(message.subarray(0, -4)).compacted).toBeUndefined()
  })
})
