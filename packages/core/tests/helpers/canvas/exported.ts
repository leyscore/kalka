import { Drawing, type Stage } from '#core-tests/helpers/canvas/stage'

import type { SceneNode } from '@kalka/scene-graph'

import { renderNodesToImage } from '#core/io/formats/raster/render'

/** Exports layers of a stage as a picture and reads it back, with its size. */
export function exported(
  { ck, renderer, graph, pageId }: Stage,
  layers: SceneNode[],
  options: { trimTransparent?: boolean } = {}
) {
  const ids = layers.map(({ id }) => id)
  const png = renderNodesToImage(ck, renderer, graph, pageId, ids, {
    scale: 1,
    format: 'PNG',
    ...options
  })
  const image = png && ck.MakeImageFromEncoded(png)
  if (!image) throw new Error('Nothing was exported')
  try {
    const size = { width: image.width(), height: image.height() }
    const bytes = image.readPixels(0, 0, {
      ...size,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB
    })
    if (!(bytes instanceof Uint8Array)) throw new Error('The picture cannot be read back')
    return { ...size, drawing: new Drawing(bytes.slice(), size.width) }
  } finally {
    image.delete()
  }
}

/** A closed outline through these points, as a .fig file stores glyphs and vector fills. */
export function outline(points: [x: number, y: number][]): Uint8Array {
  const MOVE = 1
  const LINE = 2
  const bytes = new DataView(new ArrayBuffer(points.length * 9 + 1))
  for (const [index, [x, y]] of points.entries()) {
    bytes.setUint8(index * 9, index === 0 ? MOVE : LINE)
    bytes.setFloat32(index * 9 + 1, x, true)
    bytes.setFloat32(index * 9 + 5, y, true)
  }
  return new Uint8Array(bytes.buffer)
}

/** The outline of a box. */
export const box = (left: number, top: number, right: number, bottom: number) =>
  outline([
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom]
  ])
