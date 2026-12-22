import { readFile } from 'node:fs/promises'
import path from 'node:path'

import {
  type ImageAdapter,
  stringToSvg as stringToSVG
} from '@realfavicongenerator/generate-favicon'
import { getNodeImageAdapter } from '@realfavicongenerator/image-adapter-node'

import { BRAND } from './config.ts'

const SIDE = 1024

export type Artwork = Awaited<ReturnType<typeof readArtwork>>

/** The K as it is drawn by hand, and for the smallest sizes. */
export async function readArtwork(root: string) {
  const read = (name: string) => readFile(path.join(root, 'assets/brand', name), 'utf8')
  const [mark, micro] = await Promise.all([read('mark.svg'), read('mark-micro.svg')])
  return { adapter: await getNodeImageAdapter(), mark, micro }
}

/** The parts of the K in one color; anything else keeps its own. */
function paint(source: string, adapter: ImageAdapter, color: string) {
  const svg = stringToSVG(source, adapter)
  for (const part of svg.find('[data-part]')) part.fill(color)
  return svg
}

export const recolor = (source: string, adapter: ImageAdapter, color: string): string =>
  paint(source, adapter, color).svg()

/** The K in paper on blue. The platform crops the icons without rounded corners. */
export function drawTile(
  source: string,
  adapter: ImageAdapter,
  { isRounded = false, scale = BRAND.markScale } = {}
): string {
  const tile = adapter.createSvg().size(SIDE, SIDE).viewbox(0, 0, SIDE, SIDE)
  const background = tile.rect(SIDE, SIDE).move(0, 0).fill(BRAND.blue)
  if (isRounded) background.radius(SIDE * BRAND.tileRadius)
  const side = SIDE * scale
  const margin = (SIDE * (1 - scale)) / 2
  tile.add(paint(source, adapter, BRAND.paper).size(side, side).move(margin, margin))
  return tile.svg()
}
