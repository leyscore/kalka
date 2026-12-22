import { expect, test } from 'bun:test'

import { instanceOf, layer, openLayers } from '#fig-tests/helpers/records'

// Figma used to keep pictures among the blobs of a document. A paint then has both the name of the
// picture, which is its hash, and the index of the blob.

const IN_DOCUMENT = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 1, 2, 3)
const NAME = 'ab'.repeat(20)

function drawPicture() {
  const image = { hash: new Uint8Array(20).fill(0xab), dataBlob: 0 }
  const fillPaints = [{ type: 'IMAGE' as const, image, imageScaleMode: 'FILL' as const }]
  const photo = layer('SYMBOL', { fillPaints })
  return { photo, placed: instanceOf(photo) }
}

test('a picture among the blobs is one of the document, for instances too', () => {
  const { photo, placed } = drawPicture()
  const { graph, at } = openLayers([photo, placed], { blobs: [IN_DOCUMENT] })
  expect([...graph.images]).toEqual([[NAME, IN_DOCUMENT]])
  expect(at(placed).fills.map(({ imageHash }) => imageHash)).toEqual([NAME])
})

test('the one of the archive is preferred', () => {
  const inArchive = Uint8Array.of(9, 9, 9)
  const { graph } = openLayers([drawPicture().photo], {
    blobs: [IN_DOCUMENT],
    images: new Map([[NAME, inArchive]])
  })
  expect(graph.images.get(NAME)).toEqual(inArchive)
})
