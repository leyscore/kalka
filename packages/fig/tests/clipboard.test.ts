import { beforeAll, describe, expect, test } from 'bun:test'

import { encode } from 'js-base64'

import {
  encodeFigmaClipboard,
  type FigmaClipboardAssetType,
  parseFigmaClipboard
} from '@kalka/fig/clipboard'
import { initCodec } from '@kalka/kiwi/fig/codec'

beforeAll(async () => {
  await initCodec()
})

const empty = (assetType?: FigmaClipboardAssetType) => encodeFigmaClipboard([], [], 123, assetType)

describe('Figma’s clipboard format', () => {
  test('keeps records, binary blobs and where they come from', async () => {
    const look = { name: 'Prepared rectangle', size: { x: 100, y: 80 } }
    const record = { guid: { sessionID: 0, localID: 10 }, type: 'RECTANGLE', ...look }
    const blob = Uint8Array.of(0, 1, 127, 255)
    const read = await parseFigmaClipboard(encodeFigmaClipboard([record], [blob], 123))
    expect(read?.meta).toEqual({ fileKey: 'kalka', pasteID: 123, dataType: 'scene' })
    expect(read?.nodes).toMatchObject([look])
    expect(read?.blobs).toEqual([blob])
  })

  test('marks a copy of properties as Figma does', async () => {
    const copies = [empty(), empty('STYLE_PROPERTIES')]
    const marks = await Promise.all(copies.map((html) => parseFigmaClipboard(html)))
    expect(marks.map((read) => read?.assetType)).toEqual(['UNKNOWN', 'STYLE_PROPERTIES'])
  })

  test.each([
    ['is not JSON', '{not json'],
    ['has a number for a file key', '{"fileKey":42,"pasteID":123,"dataType":"scene"}']
  ])('is ignored when its metadata %s', async (_name, meta) => {
    const [before, , after] = empty().split(/\(\/?figmeta\)/)
    const tampered = `${before}(figmeta)${encode(meta)}(/figmeta)${after}`
    expect(await parseFigmaClipboard(tampered)).toBeNull()
  })
})
