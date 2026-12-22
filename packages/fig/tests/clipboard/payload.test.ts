import { beforeAll, expect, test } from 'bun:test'

import { guid } from '#fig-tests/helpers/guid'
import { encodeFigmaClipboard, figmaNodesBounds, parseFigmaClipboard } from '#fig/clipboard/index'
import { encode } from 'js-base64'

import { initCodec, type NodeChange } from '@kalka/kiwi/fig/codec'

beforeAll(initCodec)

test('layers and the bytes they point at are read back as they were copied', async () => {
  const layer: NodeChange = {
    guid: guid(10),
    type: 'RECTANGLE',
    name: 'Card',
    size: { x: 100, y: 80 }
  }
  const outline = Uint8Array.of(0, 1, 127, 255)

  const copied = await parseFigmaClipboard(encodeFigmaClipboard([layer], [outline], 123))
  expect(copied).toMatchObject({
    nodes: [layer],
    meta: { fileKey: 'kalka', pasteID: 123, dataType: 'scene' },
    assetType: 'UNKNOWN'
  })
  expect(copied?.blobs).toEqual([outline])
})

test('copied properties say so, as they do in Figma', async () => {
  const properties = encodeFigmaClipboard([], [], 1, 'STYLE_PROPERTIES')
  expect(await parseFigmaClipboard(properties)).toMatchObject({ assetType: 'STYLE_PROPERTIES' })
})

test.each(['{not json', '{"fileKey":42,"pasteID":1,"dataType":"scene"}', '{"fileKey":"a"}'])(
  'a payload that describes itself as %s is not pasted',
  async (description) => {
    const html = encodeFigmaClipboard([], [], 1).replace(
      /(?<=\(figmeta\)).*(?=\(\/figmeta\))/,
      encode(description)
    )
    expect(html).toContain(encode(description))
    expect(await parseFigmaClipboard(html)).toBeNull()
  }
)

/** Records on the page of a document: each a type, its parent, and its x, y, width and height. */
function onPage(...layers: [type: string, parent: number, box?: number[]][]): NodeChange[] {
  const records = layers.map(([type, parent, [x, y, width, height] = [] as number[]], index) => ({
    guid: guid(index + 2),
    parentIndex: { guid: guid(parent), position: '!' },
    type,
    ...(width && {
      size: { x: width, y: height },
      transform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y }
    })
  }))
  const page = { guid: guid(1), parentIndex: { guid: guid(0), position: '!' }, type: 'CANVAS' }
  return [{ guid: guid(0), type: 'DOCUMENT' }, page, ...records] as NodeChange[]
}

test('what is pasted covers its top layers, whatever is inside them', () => {
  const layers = onPage(
    ['FRAME', 1, [500, 300, 200, 100]],
    ['RECTANGLE', 1, [800, 400, 50, 50]],
    ['TEXT', 2, [-900, -900, 5000, 5000]]
  )
  expect(figmaNodesBounds(layers)).toEqual({ x: 500, y: 300, w: 350, h: 150 })
})

test('variables copied with a layer take no room', () => {
  const layers = onPage(['VARIABLE_SET', 1], ['FRAME', 1, [18_000, 45_000, 300, 200]])
  expect(figmaNodesBounds(layers)).toEqual({ x: 18_000, y: 45_000, w: 300, h: 200 })
})

test('nothing to draw covers nothing', () => {
  expect(figmaNodesBounds([])).toBeNull()
  expect(figmaNodesBounds(onPage())).toBeNull()
})
