import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { FIXTURES } from '#fig-tests/helpers/paths'
import { extractFigThumbnailFromReader, pngSize, type FigThumbnailLimits } from '#fig/thumbnail'
import { zipSync } from 'fflate'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** The start of a PNG, all the reader looks at. */
function png(width: number, height: number, padding = 0): Uint8Array {
  const bytes = new Uint8Array(24 + padding).fill(1, 24)
  bytes.set(PNG)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

/** The picture found in `file`, and which bytes were asked for. */
async function read(file: Uint8Array, limits?: FigThumbnailLimits) {
  const asked: [number, number][] = []
  const picture = await extractFigThumbnailFromReader(
    {
      size: file.length,
      read(start, end) {
        asked.push([start, end])
        return Promise.resolve(file.slice(start, end))
      }
    },
    limits
  )
  return { picture, asked }
}

const gold = () => Bun.file(join(FIXTURES, 'gold-preview.fig')).bytes()

test('the picture of a real file is found without downloading the file', async () => {
  const file = await gold()
  const { picture, asked } = await read(file)

  expect(picture && pngSize(picture)).toBeTruthy()
  expect(asked.reduce((sum, [start, end]) => sum + end - start, 0)).toBeLessThan(file.length)
})

test.each([
  ['stored as it is', 0],
  ['compressed', 6]
] as const)('a picture %s comes out whole', async (_how, level) => {
  const thumbnail = png(40, 30, 64)
  const file = zipSync({ 'canvas.fig': Uint8Array.of(1), 'thumbnail.png': thumbnail }, { level })

  expect((await read(file)).picture).toEqual(thumbnail)
})

describe('there is no picture', () => {
  test.each([
    ['when the file has none', { 'canvas.fig': Uint8Array.of(1) }],
    ['when it is not a PNG', { 'thumbnail.png': new TextEncoder().encode('a drawing, not a PNG') }],
    ['when it is the single pixel of a file without a cover', { 'thumbnail.png': png(1, 1) }]
  ])('%s', async (_when, files) => {
    expect((await read(zipSync(files))).picture).toBeNull()
    expect((await read(zipSync(files, { level: 0 }))).picture).toBeNull()
  })

  test('when its compressed bytes are damaged', async () => {
    const name = 'thumbnail.png'
    const file = zipSync({ [name]: png(40, 30, 64) })
    // A ZIP starts with the header of its first file: 30 bytes, the name, then its bytes.
    const start = 30 + name.length
    const size = new DataView(file.buffer, file.byteOffset).getUint32(18, true)
    file.fill(0xff, start, start + size)

    expect((await read(file)).picture).toBeNull()
  })

  test('when it is larger than the caller accepts', async () => {
    expect((await read(await gold(), { maxOutputBytes: 32 })).picture).toBeNull()
  })
})
