import { expect, test } from 'bun:test'

import { deflateSync } from 'fflate'

import { buildFigKiwi } from '../src/fig/container'
import { parseFigKiwiContainer } from '../src/fig/parse'

test('a file whose layers do not decompress is an error, never taken as it is', () => {
  const file = buildFigKiwi(deflateSync(Uint8Array.of(0)), Uint8Array.of(1, 2, 3))
  const damaged = file.fill(0x25, file.length - 8)

  expect(() => parseFigKiwiContainer(damaged)).toThrow()
})

test('a file cut before its layers holds no document', () => {
  const schema = Uint8Array.of(0x78, 1)
  const file = buildFigKiwi(schema, Uint8Array.of(1, 2, 3))
  // The name, the version, then each part after its length.
  const layers = 8 + 4 + 4 + schema.length

  expect(parseFigKiwiContainer(file.slice(0, layers))).toBeNull()
})
