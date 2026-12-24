import { encodedImageDataURL, imageDataURL } from '@kalka/dom-css/export'
import type { SceneGraph } from '@kalka/scene-graph'
import { imageDimensions } from '@kalka/scene-graph/images'

/** The longest side of a photo in a thumbnail, itself some 181 pixels wide. */
const SMALL_PHOTO_SIDE = 384

/** Each photo as thumbnails carry it, for as long as its bytes are there; null for one left whole. */
const smallPhotos = new WeakMap<Uint8Array, Promise<Uint8Array | null>>()

async function reduce(bytes: Uint8Array): Promise<Uint8Array | null> {
  const size = imageDimensions(bytes)
  const longest = size ? Math.max(size.width, size.height) : 0
  if (longest <= SMALL_PHOTO_SIDE || typeof createImageBitmap !== 'function') return null
  const photo = await createImageBitmap(new Blob([bytes.slice()])).catch(() => null)
  if (!photo) return null
  const scale = SMALL_PHOTO_SIDE / longest
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(photo.width * scale))
  canvas.height = Math.max(1, Math.round(photo.height * scale))
  const context = canvas.getContext('2d')
  if (context) context.imageSmoothingQuality = 'high'
  context?.drawImage(photo, 0, 0, canvas.width, canvas.height)
  photo.close()
  const blob = await new Promise<Blob | null>((done) => {
    canvas.toBlob(done, 'image/webp', 0.9)
  })
  return blob && new Uint8Array(await blob.arrayBuffer())
}

function smallPhoto(bytes: Uint8Array): Promise<Uint8Array | null> {
  let small = smallPhotos.get(bytes)
  if (!small) smallPhotos.set(bytes, (small = reduce(bytes).catch(() => null)))
  return small
}

/** The bytes of every picture the layers of an artboard paint. */
function paintedPhotos(graph: SceneGraph, artboardId: string): Set<Uint8Array> {
  const photos = new Set<Uint8Array>()
  const stack = [artboardId]
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    const node = graph.getNode(id)
    if (!node) continue
    for (const paint of [...node.fills, ...node.strokes]) {
      const bytes = paint.imageHash ? graph.images.get(paint.imageHash) : undefined
      if (bytes) photos.add(bytes)
    }
    stack.push(...node.childIds)
  }
  return photos
}

/**
 * An artboard's picture with its photos taken down to a thumbnail's size. The browser decodes
 * the photos of each picture whole and keeps them for a while, though the next picture decodes
 * its own: the thumbnails of a large document of photos held hundreds of megabytes of them.
 */
export async function withSmallPhotos(
  svg: string,
  graph: SceneGraph,
  artboardId: string
): Promise<string> {
  let reduced = svg
  for (const bytes of paintedPhotos(graph, artboardId)) {
    const small = await smallPhoto(bytes)
    if (!small) continue
    reduced = reduced
      .replaceAll(imageDataURL(bytes), () => imageDataURL(small))
      .replaceAll(encodedImageDataURL(bytes), () => encodedImageDataURL(small))
  }
  return reduced
}
