import { beforeAll, describe, expect, test } from 'bun:test'

import { unzipSync } from 'fflate'

import { compressFigDataSync, FigmaAPI } from '@kalka/core'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import { SceneGraph } from '@kalka/scene-graph'

beforeAll(initCodec)

describe('the parts of a file', () => {
  const parts = {
    schemaDeflated: Uint8Array.of(0x78, 1, 3, 0),
    kiwiData: Uint8Array.of(10, 20, 30),
    thumbnailPNG: Uint8Array.of(0x89, 0x50),
    metaJSON: JSON.stringify({ app: 'test' }),
    images: [{ name: 'images/photo', data: Uint8Array.of(0xff, 0xd8) }],
    figKiwiVersion: 77
  }
  const here = () =>
    compressFigDataSync(
      parts.schemaDeflated,
      parts.kiwiData,
      parts.thumbnailPNG,
      parts.metaJSON,
      parts.images,
      parts.figKiwiVersion
    )
  const inWorker = () => {
    const url = new URL('../../../../../src/io/formats/fig/export-worker.ts', import.meta.url)
    const worker = new Worker(url, { type: 'module' })
    const { promise, resolve, reject } = Promise.withResolvers<Uint8Array>()
    worker.onmessage = ({ data }: MessageEvent<Uint8Array>) => resolve(data)
    worker.onerror = ({ message }) => reject(new Error(message))
    worker.postMessage(parts)
    return promise.finally(() => worker.terminate())
  }

  test.each([
    ['here', here],
    ['in a worker', inWorker]
  ])(
    'put together %s are all there, with the version of the file they came from',
    async (_where, make) => {
      const files = unzipSync(await make())

      expect(files['images/photo']).toEqual(parts.images[0].data)
      expect(files['thumbnail.png']).toEqual(parts.thumbnailPNG)
      expect(new TextDecoder().decode(files['meta.json'])).toBe(parts.metaJSON)
      const document = files['canvas.fig']
      expect(new DataView(document.buffer, document.byteOffset).getUint32(8, true)).toBe(77)
    }
  )
})

test('pictures are saved under their hash and reopen on the layers that show them', async () => {
  const graph = new SceneGraph()
  const api = new FigmaAPI(graph)
  const pictures = [Uint8Array.of(11, 22, 33), Uint8Array.of(44, 55)].map((bytes) => ({
    bytes,
    hash: api.createImage(bytes).hash
  }))
  for (const { hash } of pictures) {
    const fill = { type: 'IMAGE', imageHash: hash, imageScaleMode: 'FILL' } as const
    const color = { r: 0, g: 0, b: 0, a: 1 }
    graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      fills: [{ ...fill, color, opacity: 1, visible: true }]
    })
  }

  const file = await exportFigFile(graph)
  const files = unzipSync(file)
  const reopened = await parseFigFile(file.slice().buffer)

  const saved = Object.fromEntries(pictures.map(({ bytes, hash }) => [`images/${hash}`, bytes]))
  expect(
    Object.fromEntries(Object.entries(files).filter(([name]) => name.startsWith('images/')))
  ).toEqual(saved)
  expect(reopened.images).toEqual(new Map(pictures.map(({ bytes, hash }) => [hash, bytes])))
  const shown = reopened
    .getChildren(reopened.getPages()[0].id)
    .map(({ fills }) => fills[0].imageHash)
  expect(shown).toEqual(pictures.map(({ hash }) => hash))
})

test('a document without pictures has none in its file', async () => {
  const files = unzipSync(await exportFigFile(new SceneGraph()))

  expect(Object.keys(files).filter((name) => name.startsWith('images/'))).toEqual([])
})
