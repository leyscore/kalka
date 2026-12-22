import 'fake-indexeddb/auto'
import { expect, test } from 'bun:test'

import { binaryStorage, readStoredBinary } from '@/app/storage/idb'

const BYTES = Uint8Array.of(9, 0, 255, 4)

test('bytes are kept as a Blob where the browser keeps those, whatever memory they are in', async () => {
  const store = await binaryStorage()
  const shared = new Uint8Array(new SharedArrayBuffer(8)).subarray(2, 6)
  shared.set(BYTES)
  for (const bytes of [BYTES, shared]) {
    const row = store(bytes)
    expect(row).toBeInstanceOf(Blob)
    expect(await readStoredBinary(row)).toEqual(BYTES)
  }
})

test.each([
  ['a Blob', new Blob([BYTES]), BYTES],
  ['bytes', BYTES, BYTES],
  ['a buffer, as early versions wrote', BYTES.slice().buffer, BYTES],
  ['no row', undefined, null]
])('%s can be read', async (_, row, bytes) => {
  expect(await readStoredBinary(row)).toEqual(bytes)
})
