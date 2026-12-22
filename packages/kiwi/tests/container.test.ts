import { expect, test } from 'bun:test'

import { deflateSync } from 'fflate'

import {
  buildFigKiwi,
  decompressFigKiwiData,
  decompressFigKiwiDataAsync,
  FIG_KIWI_DEFAULT_VERSION,
  parseFigKiwiChunks
} from '../src/fig/container'
import { parseFigKiwiContainer } from '../src/fig/parse'

const SCHEMA = Uint8Array.of(3, 1, 4)
const MESSAGE = new TextEncoder().encode('a message worth compressing, compressing, compressing')

test('a container gives back its schema as it is and its message decompressed', () => {
  const container = buildFigKiwi(SCHEMA, MESSAGE)

  expect(parseFigKiwiContainer(container)).toEqual({
    version: FIG_KIWI_DEFAULT_VERSION,
    schemaDeflated: SCHEMA,
    dataRaw: MESSAGE
  })
  expect(parseFigKiwiContainer(buildFigKiwi(SCHEMA, MESSAGE, 48))?.version).toBe(48)
})

test('a container inside a larger buffer reads the same', () => {
  const container = buildFigKiwi(SCHEMA, MESSAGE)
  const larger = new Uint8Array(container.length + 7)
  larger.set(container, 5)

  const opened = parseFigKiwiContainer(larger.subarray(5, 5 + container.length))

  expect(opened?.dataRaw).toEqual(MESSAGE)
})

test('chunks are copies, with any after the message, and padding is let be', () => {
  const container = buildFigKiwi(SCHEMA, MESSAGE)
  const longer = Uint8Array.of(...container, 2, 0, 0, 0, 8, 9, 0, 0)

  const chunks = parseFigKiwiChunks(longer)
  longer.fill(0)

  expect(chunks).toHaveLength(3)
  expect(chunks?.[0]).toEqual(SCHEMA)
  expect(chunks?.[2]).toEqual(Uint8Array.of(8, 9))
})

test('a message can be compressed with DEFLATE, as older files have it', async () => {
  const deflated = deflateSync(MESSAGE)

  expect(decompressFigKiwiData(deflated)).toEqual(MESSAGE)
  await expect(decompressFigKiwiDataAsync(deflated)).resolves.toEqual(MESSAGE)
  await expect(decompressFigKiwiDataAsync(Uint8Array.of(255, 255))).rejects.toThrow(
    'Failed to decompress fig-kiwi data'
  )
})

test('other data is no container, and one cut short is an error', () => {
  const container = buildFigKiwi(SCHEMA, MESSAGE)

  expect(parseFigKiwiChunks(new Uint8Array(0))).toBeNull()
  expect(parseFigKiwiChunks(new TextEncoder().encode('fig-other and more'))).toBeNull()
  expect(parseFigKiwiContainer(container.subarray(0, 19))).toBeNull()
  expect(() => parseFigKiwiContainer(container.subarray(0, -1))).toThrow('Corrupted .fig file')
})

test('a file read as a Node Buffer gives plain bytes, on their own', () => {
  const file = Buffer.from(buildFigKiwi(SCHEMA, MESSAGE))

  const opened = parseFigKiwiContainer(file)
  file.fill(0)

  expect(opened?.schemaDeflated).toEqual(SCHEMA)
  expect(opened?.dataRaw.constructor).toBe(Uint8Array)
})
