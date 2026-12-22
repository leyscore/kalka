import { expect } from 'bun:test'

import { Drawing, withStage, type Stage } from '#core-tests/helpers/canvas/stage'
import { readFixtureBytes } from '#core-tests/helpers/fig/fixtures'
import type { CanvasKit } from 'canvaskit-wasm'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { renderNodesToImage } from '#core/io/formats/raster/render'

/** What an encoded picture shows, with its size. */
export function readPicture(ck: CanvasKit, encoded: Uint8Array) {
  const image = ck.MakeImageFromEncoded(encoded)
  if (!image) throw new Error('The picture cannot be read back')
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

/** Exports layers of a stage as a picture and reads it back, with its size. */
export function exported(
  { ck, renderer, graph, pageId }: Pick<Stage, 'ck' | 'renderer' | 'graph' | 'pageId'>,
  layers: SceneNode[],
  options: { scale?: number; trimTransparent?: boolean } = {}
) {
  const ids = layers.map(({ id }) => id)
  const png = renderNodesToImage(ck, renderer, graph, pageId, ids, {
    scale: 1,
    format: 'PNG',
    ...options
  })
  if (!png) throw new Error('Nothing was exported')
  return readPicture(ck, png)
}

/**
 * Expects a layer to look, pixel for pixel, as in the picture Figma exported of it, which is
 * one of the fixtures. Gives the size of both.
 */
export async function expectDrawnAsInFigma(
  graph: SceneGraph,
  layer: SceneNode,
  picture: string,
  scale = 1
): Promise<[width: number, height: number]> {
  return withStage(({ ck, renderer }) => {
    const stage = { ck, renderer, graph, pageId: graph.getPages()[0].id }
    const ours = exported(stage, [layer], { scale, trimTransparent: false })
    expect(ours).toEqual(readPicture(ck, readFixtureBytes(picture)))
    return [ours.width, ours.height]
  })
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
