import { beforeAll, describe, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { documentOf, idOf, instanceOf, layer } from '#fig-tests/helpers/records'
import { figComponentUsePages, patchFigRecords } from '#fig/record-patch/index'
import { patchFigMessage } from '#fig/record-patch/message'
import { deflateSync } from 'fflate'

import {
  getCompiledSchema,
  getSchemaBytes,
  initCodec,
  type NodeChange
} from '@kalka/kiwi/fig/codec'

type Patch = Parameters<typeof patchFigRecords>[1]

/** A record in another, at a place that is its number unless said otherwise. */
const under = (parent: number, localID: number, fields: NodeChange = {}): NodeChange => ({
  guid: guid(localID),
  parentIndex: { guid: guid(parent), position: String(localID) },
  type: 'FRAME',
  ...fields
})
const at = (parent: number, position: string) => ({
  parentIndex: { guid: guid(parent), position }
})

// Page 1 has frame 2, with 3 and 4 in it, and frame 5.
const SAVED: NodeChange[] = [
  { guid: guid(0), type: 'DOCUMENT' },
  under(0, 1, { type: 'CANVAS' }),
  under(1, 2),
  under(2, 3, { name: 'Saved', opacity: 0.5, editInfo: { userId: 'a' } }),
  under(2, 4),
  under(1, 5)
]

/** The records after a patch, and their numbers in the order they are written in. */
function patched(patch: Partial<Patch>, saved = SAVED) {
  const records = patchFigRecords(saved, {
    records: [],
    removed: [],
    replaceVariables: false,
    ...patch
  })
  const find = (localID: number) => records.find((record) => record.guid?.localID === localID)
  return {
    order: records.map((record) => record.guid?.localID),
    find,
    positionOf: (localID: number) => find(localID)?.parentIndex?.position ?? ''
  }
}

describe('a patched document', () => {
  test('has a new record in place of the one with its GUID, and the others as they were', () => {
    const written = under(2, 3, { name: 'Written' })
    const { order, find } = patched({ records: [written] })
    expect(order).toEqual([0, 1, 2, 3, 4, 5])
    expect(find(3)).toBe(written)
    for (const saved of SAVED.filter((record) => record !== SAVED[3]))
      expect(find(saved.guid?.localID ?? -1)).toBe(saved)
  })

  test('has only the edited fields changed when only these are given', () => {
    const fields = [{ guid: guid(3), set: { name: 'Edited' }, unset: ['opacity'] }]
    const { order, find } = patched({ fields })
    expect(order).toEqual([0, 1, 2, 3, 4, 5])
    expect(find(3)).toEqual(under(2, 3, { name: 'Edited', editInfo: { userId: 'a' } }))
  })

  // 2 is removed with what is in it, which is no longer the case of 4.
  test.each<[string, Partial<Patch>]>([
    ['its whole record', { records: [under(1, 4)] }],
    [
      'its fields',
      {
        fields: [
          { guid: guid(4), set: at(1, '9'), unset: [] },
          { guid: guid(3), set: { name: 'Still inside' }, unset: [] }
        ]
      }
    ]
  ])('keeps a layer moved out of a removed one, as said by %s', (_by, patch) => {
    expect(patched({ ...patch, removed: [guid(2)] }).order).toEqual([0, 1, 4, 5])
  })

  test('has a new layer before those that were moved into it', () => {
    expect(patched({ records: [under(9, 5), under(1, 9)] }).order).toEqual([0, 1, 2, 3, 4, 9, 5])
  })
})

describe('variables, which are all replaced at once', () => {
  const set = under(1, 6, { type: 'VARIABLE_SET' })
  const variable = (localID: number, fields: NodeChange = {}) =>
    under(6, localID, { type: 'VARIABLE', ...fields })

  test('keep their places if they are still there, and new ones come after', () => {
    const { order, positionOf } = patched(
      { records: [variable(7, { name: 'Kept' }), variable(9)], replaceVariables: true },
      [...SAVED, set, variable(7), variable(8)]
    )
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 7, 9])
    expect(positionOf(7)).toBe('7')
    expect(positionOf(9) > '7').toBe(true)
  })

  test('are after those of the file even when written with places before them', () => {
    const { positionOf } = patched(
      {
        records: [set, variable(7, at(6, '!')), variable(9, at(6, '"'))],
        replaceVariables: true
      },
      [...SAVED, set, variable(7, at(6, 'x'))]
    )
    expect(positionOf(7)).toBe('x')
    expect(positionOf(9) > 'x').toBe(true)
  })
})

test('a component is used by the pages that have it within another', () => {
  const icon = layer('SYMBOL')
  const button = layer('SYMBOL', {}, [instanceOf(icon)])
  const library = layer('CANVAS', {}, [icon, button])
  const using = layer('CANVAS', {}, [instanceOf(button)])
  const other = layer('CANVAS', {}, [layer('FRAME')])
  const pages = figComponentUsePages(documentOf([library, using, other]), [idOf(icon)])
  expect(new Set(pages)).toEqual(new Set([idOf(library), idOf(using)]))
  expect(pages).toHaveLength(2)
})

describe('a patch made on the bytes of a file', () => {
  beforeAll(() => initCodec())

  test('gives what the patch of its records gives', () => {
    const patch: Patch & { blobs: Uint8Array[] } = {
      records: [under(2, 4, { name: 'Written' }), under(2, 9, { name: 'Added' })],
      fields: [{ guid: guid(2), set: { name: 'Edited' }, unset: ['opacity'] }],
      blobs: [Uint8Array.of(3)],
      removed: [guid(3)],
      replaceVariables: false
    }
    const saved = SAVED.map((record) => ({ name: 'Saved', opacity: 0.5, ...record }))
    const messageOf = (nodeChanges: NodeChange[], ...blobs: number[]) => ({
      type: 'NODE_CHANGES',
      sessionID: 0,
      ackID: 0,
      nodeChanges,
      blobs: blobs.map((byte) => ({ bytes: Uint8Array.of(byte) }))
    })
    const codec = getCompiledSchema()
    const bytes = patchFigMessage(
      deflateSync(getSchemaBytes()),
      codec.encodeMessage(messageOf(saved, 1)),
      patch
    )
    const expected = codec.encodeMessage(messageOf(patchFigRecords(saved, patch), 1, 3))
    const result = codec.decodeMessage(bytes) as ReturnType<typeof messageOf>
    expect<unknown>(result).toEqual(codec.decodeMessage(expected))
    expect(result.nodeChanges.map(({ name, opacity }) => [name, opacity])).toEqual([
      ['Saved', 0.5],
      ['Saved', 0.5],
      ['Edited', undefined],
      ['Written', undefined],
      ['Saved', 0.5],
      ['Added', undefined]
    ])
  })
})
