import { expect, mock, test } from 'bun:test'

import type { FigLayers } from '@kalka/engine'
import type { PlainLayerGroup } from '@kalka/fig'

import { startPageConversion } from '#core/kiwi/fig/session/conversion/page'

const group = (id: string): PlainLayerGroup => ({
  ids: [id, `${id}-inside`],
  places: [],
  roots: new Map([[0, id]])
})
const LAYERS: FigLayers = {
  batch: { keys: [], blobs: [], layers: new Uint8Array() },
  failed: []
}
const SOURCE = { schema: new Uint8Array(), message: new Uint8Array(), blobs: [] }

/** A page's conversion, and what settles each of its groups. */
function start(ids: string[]) {
  const settle = new Map<string, { resolve(): void; reject(): void }>()
  const dispose = mock()
  const conversion = startPageConversion(
    { graphPageId: 'page', groups: ids.map(group), source: SOURCE },
    2,
    () => ({
      convert: (_page, { ids: [id] }) =>
        new Promise((resolve, reject) => {
          settle.set(id, {
            resolve: () => resolve(LAYERS),
            reject: () => reject(new Error('A worker stopped'))
          })
        }),
      dispose
    })
  )
  if (!conversion) throw new Error('Expected a conversion')
  const taken = (limit: number) => conversion.take(limit).map((entry) => entry.group.ids[0])
  return { conversion, settle, dispose, taken }
}

test('a few groups are not worth other workers', () => {
  const createConverter = mock()
  const groups = [group('a'), group('b')]
  const page = { graphPageId: 'page', groups, source: SOURCE }
  expect(startPageConversion(page, 2, createConverter)).toBeUndefined()
  expect(createConverter).not.toHaveBeenCalled()
})

test('groups come in the order of the page, up to a limit, and once', async () => {
  const { conversion, settle, dispose, taken } = start(['a', 'b', 'c'])
  settle.get('c')?.resolve()
  await conversion.ready(false)
  settle.get('b')?.resolve()
  await Bun.sleep(0)
  expect(taken(1)).toEqual(['b'])
  expect([...conversion.waiting]).toEqual(['a', 'c'])
  settle.get('a')?.resolve()
  const progress = mock()
  await conversion.ready(true, progress)
  expect(progress).toHaveBeenCalledTimes(1)
  expect(taken(Infinity)).toEqual(['a', 'c'])
  expect(taken(Infinity)).toEqual([])
  expect(conversion.waiting.size).toBe(0)
  expect(dispose).toHaveBeenCalledTimes(1)
})

test('a group no worker converted no longer waits, and none is left to wait for', async () => {
  const { conversion, settle, dispose, taken } = start(['a', 'b', 'c'])
  for (const { reject } of settle.values()) reject()
  await conversion.ready(false)
  expect(conversion.waiting.size).toBe(0)
  expect(taken(Infinity)).toEqual([])
  expect(dispose).toHaveBeenCalledTimes(1)
})
